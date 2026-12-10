/*
 * Jobs for your agent (PRD 152, part A). An automation's "Ask your agent"
 * step or a schedule leaves a job; the site's own agent claims it over MCP
 * (agent-tools/agent-job-tools.ts) the next time it checks in, does the
 * work with the tools it already has, each under its own Off / Approval /
 * On mode, and finishes it with a summary. The server runs no model.
 *
 * Claiming is one conditional update over `for update skip locked`, so two
 * agents never get the same job. A claim is a 30-minute lease on the
 * server's clock with a fresh token, kept as its SHA-256: once the lease
 * lapses another agent may claim the job, and that claim's token replaces
 * the old one; the next minute's tick puts it back to waiting, so the
 * queue shows it. A job claimed three times and never finished fails; one
 * nobody finishes within 14 days expires.
 *
 * Schedules come due on the hour in UTC, daily or weekly. Each minute's
 * tick moves a due schedule's `next_due_at` forward by compare-and-set and
 * leaves one job for the time that came due (unique per schedule and time),
 * so two servers ticking at once leave one job, and times missed while the
 * server was down make one. A schedule whose last job is still open skips
 * the time (a partial unique index). Finished jobs go after 90 days, with
 * the agent tool log's hourly upkeep (agent-tools/prune.ts).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type AgentJob,
  type AgentJobList,
  type AgentJobListQuery,
  type AgentJobSchedule,
  type AgentJobScheduleInput,
  type AgentJobScheduleList,
  type AgentJobScheduleUpdate,
  type AgentJobStatus,
  type AgentJobTemplateId,
  agentJobLimits,
  agentJobStatuses,
  agentJobTemplateSchedule,
  agentJobTemplates,
  nextAgentJobDue,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  inArray,
  lt,
  lte,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { agentJobs: jobs, agentJobSchedules: schedules, user: users } = schema;

type JobRow = typeof jobs.$inferSelect;
type ScheduleRow = typeof schedules.$inferSelect;

const minute = 60_000;
const day = 24 * 60 * minute;
const open = ["waiting", "claimed"] as const;
const finished = ["done", "failed", "cancelled", "expired"] as const;

export const agentJobCopy = {
  leftForStep: "Left a job for your agent.",
  tooMany: `Skipped: ${agentJobLimits.waiting} jobs are already waiting for your agent.`,
  claimedTooOften: `Claimed ${agentJobLimits.claims} times and never finished.`,
  released: "Its claim ended without a finish, so it's waiting again.",
  expired: `Nobody finished it within ${agentJobLimits.waitDays} days.`,
  cancelled: "Cancelled by an admin.",
  stillOpen:
    "Its last job is still waiting or claimed: finish or cancel it first.",
} as const;

const notFound = () =>
  new HTTPException(404, { message: "That job doesn't exist" });
const scheduleNotFound = () =>
  new HTTPException(404, { message: "That schedule doesn't exist" });

export const hashClaimToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const iso = (value: Date | null) => (value ? value.toISOString() : null);

/** A schedule's cadence, day and hour, read from its row. */
const timingOf = (row: ScheduleRow) => ({
  cadence: row.cadence === "weekly" ? ("weekly" as const) : ("daily" as const),
  weekday: row.weekday,
  hour: row.hour,
});

/** Finished jobs older than 90 days go (agent-tools/prune.ts, hourly). */
export async function pruneAgentJobs(db: Database, at: Date) {
  const gone = await db
    .delete(jobs)
    .where(
      and(
        inArray(jobs.status, [...finished]),
        lt(
          jobs.finishedAt,
          new Date(at.getTime() - agentJobLimits.keepDays * day),
        ),
      ),
    )
    .returning({ id: jobs.id });
  return gone.length;
}

/** What an automation step leaves: the job about one person. */
export type StepJobInput = {
  stepRowId: string;
  flowId: string;
  flowName: string;
  stepId: string;
  instructions: string;
  person: { email: string; name: string | null; userId: string | null };
  context: Record<string, string | number | null>;
};

/**
 * Leaves an automation step's job, once per step row; skipped while
 * `agentJobLimits.waiting` jobs wait. Called by the flow engine.
 */
export async function leaveStepJob(
  db: Database,
  input: StepJobInput,
  at: Date,
): Promise<{ left: true } | { skipped: string }> {
  const [already] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.stepRowId, input.stepRowId));
  if (already) return { left: true };
  const [waiting] = await db
    .select({ n: count() })
    .from(jobs)
    .where(eq(jobs.status, "waiting"));
  if ((waiting?.n ?? 0) >= agentJobLimits.waiting)
    return { skipped: agentJobCopy.tooMany };
  await db
    .insert(jobs)
    .values({
      id: randomUUID(),
      source: "automation",
      title: input.flowName,
      flowId: input.flowId,
      stepRowId: input.stepRowId,
      stepId: input.stepId,
      instructions: input.instructions,
      personEmail: input.person.email,
      personName: input.person.name,
      userId: input.person.userId,
      context: input.context,
      dueAt: at,
      createdAt: at,
    })
    .onConflictDoNothing();
  return { left: true };
}

export type ClaimedJob = {
  job: AgentJob & {
    context: Record<string, string | number | null>;
  };
  claimToken: string;
  leaseUntil: string;
};

export type AgentJobs = ReturnType<typeof createAgentJobs>;

export function createAgentJobs(db: Database, deps: { now?: () => Date } = {}) {
  const now = deps.now ?? (() => new Date());

  /** Rows with who claimed them, newest first as the run log shows them. */
  async function read(
    where: SQL | undefined,
    limit?: number,
    oldestFirst = false,
  ) {
    const query = db
      .select({
        job: jobs,
        claimer: { id: users.id, name: users.name, email: users.email },
      })
      .from(jobs)
      .leftJoin(users, eq(users.id, jobs.claimedBy))
      .where(where)
      .orderBy(
        ...(oldestFirst
          ? [asc(jobs.createdAt), asc(jobs.id)]
          : [desc(jobs.createdAt), desc(jobs.id)]),
      );
    const rows = limit ? await query.limit(limit) : await query;
    return rows.map(({ job, claimer }) =>
      shape(job, claimer?.id ? claimer : null),
    );
  }

  function shape(
    row: JobRow,
    claimer: { id: string; name: string; email: string } | null,
  ): AgentJob {
    return {
      id: row.id,
      status: row.status as AgentJobStatus,
      source: row.source === "schedule" ? "schedule" : "automation",
      title: row.title,
      scheduleId: row.scheduleId,
      flowId: row.flowId,
      stepId: row.stepId,
      instructions: row.instructions,
      person: row.personEmail
        ? { id: row.userId, name: row.personName, email: row.personEmail }
        : null,
      dueAt: row.dueAt.toISOString(),
      claims: row.claims,
      claimedBy: claimer,
      claimedAt: iso(row.claimedAt),
      leaseUntil: row.status === "claimed" ? iso(row.leaseUntil) : null,
      finishedAt: iso(row.finishedAt),
      summary: row.summary,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async function one(id: string) {
    const [job] = await read(eq(jobs.id, id));
    if (!job) throw notFound();
    return job;
  }

  async function scheduleRow(id: string) {
    const [row] = await db.select().from(schedules).where(eq(schedules.id, id));
    if (!row) throw scheduleNotFound();
    return row;
  }

  async function scheduleShown(row: ScheduleRow): Promise<AgentJobSchedule> {
    const [last] = await db
      .select({ id: jobs.id, status: jobs.status, createdAt: jobs.createdAt })
      .from(jobs)
      .where(eq(jobs.scheduleId, row.id))
      .orderBy(desc(jobs.createdAt))
      .limit(1);
    return {
      id: row.id,
      name: row.name,
      instructions: row.instructions,
      ...timingOf(row),
      enabled: row.enabled,
      nextDueAt: iso(row.nextDueAt),
      lastJob: last
        ? {
            id: last.id,
            status: last.status as AgentJobStatus,
            createdAt: last.createdAt.toISOString(),
          }
        : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Leaves a schedule's job for this time; false while its last is open. */
  async function leaveScheduled(row: ScheduleRow, dueAt: Date) {
    const [made] = await db
      .insert(jobs)
      .values({
        id: randomUUID(),
        source: "schedule",
        title: row.name,
        scheduleId: row.id,
        instructions: row.instructions,
        dueAt,
        createdAt: now(),
      })
      .onConflictDoNothing()
      .returning({ id: jobs.id });
    return made?.id ?? null;
  }

  /**
   * Jobs whose claims lapsed three times fail, a lapsed claim with claims
   * to spare goes back to waiting, and open jobs nobody finished in 14
   * days expire.
   */
  async function settleLapsed() {
    const at = now();
    const failed = await db
      .update(jobs)
      .set({
        status: "failed",
        finishedAt: at,
        summary: agentJobCopy.claimedTooOften,
        claimTokenHash: null,
        leaseUntil: null,
      })
      .where(
        and(
          eq(jobs.status, "claimed"),
          lte(jobs.leaseUntil, at),
          sql`${jobs.claims} >= ${agentJobLimits.claims}`,
        ),
      )
      .returning({ id: jobs.id });
    // Abandoned: waiting again, so the list, its count and Run now see it
    // as open, and the next claim starts afresh. The note is the run log's.
    const released = await db
      .update(jobs)
      .set({
        status: "waiting",
        summary: agentJobCopy.released,
        claimTokenHash: null,
        claimedBy: null,
        claimedAt: null,
        leaseUntil: null,
      })
      .where(
        and(
          eq(jobs.status, "claimed"),
          lte(jobs.leaseUntil, at),
          sql`${jobs.claims} < ${agentJobLimits.claims}`,
        ),
      )
      .returning({ id: jobs.id });
    const expired = await db
      .update(jobs)
      .set({
        status: "expired",
        finishedAt: at,
        summary: agentJobCopy.expired,
        claimTokenHash: null,
        leaseUntil: null,
      })
      .where(
        and(
          lt(
            jobs.createdAt,
            new Date(at.getTime() - agentJobLimits.waitDays * day),
          ),
          sql`(${jobs.status} = 'waiting' or (${jobs.status} = 'claimed' and ${jobs.leaseUntil} <= ${at.toISOString()}))`,
        ),
      )
      .returning({ id: jobs.id });
    return {
      failed: failed.length,
      released: released.length,
      expired: expired.length,
    };
  }

  /**
   * Adds a schedule. The checks and the insert hold the schedules' lock
   * (PRD 152's key), so two adds at once can't pass the cap between them,
   * nor both take a ready-made job's name (`onlyName`).
   */
  async function insertSchedule(
    input: AgentJobScheduleInput,
    adminId: string,
    onlyName?: string,
  ) {
    const row = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(152, 1)`);
      if (onlyName) {
        const [same] = await tx
          .select({ id: schedules.id })
          .from(schedules)
          .where(eq(schedules.name, onlyName))
          .limit(1);
        if (same)
          throw new HTTPException(409, {
            message: `There's a schedule called “${onlyName}” already: change that one instead`,
          });
      }
      const [taken] = await tx.select({ n: count() }).from(schedules);
      if ((taken?.n ?? 0) >= agentJobLimits.schedules)
        throw new HTTPException(409, {
          message: `There can be ${agentJobLimits.schedules} schedules at most: delete one first`,
        });
      const at = now();
      const [inserted] = await tx
        .insert(schedules)
        .values({
          id: randomUUID(),
          ...input,
          nextDueAt: input.enabled ? nextAgentJobDue(input, at) : null,
          createdBy: adminId,
          updatedBy: adminId,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      return inserted;
    });
    if (!row) throw scheduleNotFound();
    return scheduleShown(row);
  }

  return {
    leaveForStep: (input: StepJobInput) => leaveStepJob(db, input, now()),

    /**
     * The run log, newest first, a page at a time, with counts. The agent
     * reads open jobs oldest first (`oldestFirst`), the order they're
     * claimed in; `after` pages on in either order.
     */
    async list(
      query: AgentJobListQuery,
      options: { oldestFirst?: boolean } = {},
    ): Promise<AgentJobList> {
      const oldestFirst = options.oldestFirst === true;
      const cursor = query.after
        ? sql`(select created_at, id from agent_jobs where id = ${query.after})`
        : null;
      const filters = [
        query.status ? eq(jobs.status, query.status) : undefined,
        cursor
          ? oldestFirst
            ? sql`(${jobs.createdAt}, ${jobs.id}) > ${cursor}`
            : sql`(${jobs.createdAt}, ${jobs.id}) < ${cursor}`
          : undefined,
      ].filter((each) => each !== undefined);
      const [page, totals] = await Promise.all([
        read(
          filters.length ? and(...filters) : undefined,
          query.limit + 1,
          oldestFirst,
        ),
        db
          .select({ status: jobs.status, n: count() })
          .from(jobs)
          .groupBy(jobs.status),
      ]);
      const counts = Object.fromEntries(
        agentJobStatuses.map((status) => [
          status,
          totals.find((row) => row.status === status)?.n ?? 0,
        ]),
      ) as Record<AgentJobStatus, number>;
      const more = page.length > query.limit;
      const shown = more ? page.slice(0, query.limit) : page;
      return {
        jobs: shown,
        counts,
        next: more ? (shown.at(-1)?.id ?? null) : null,
      };
    },

    get: one,

    /**
     * Claims the oldest open job, or the one named, for this user: a
     * waiting job, or a claimed one whose lease lapsed with claims to
     * spare. Null when none is waiting.
     */
    async claim(userId: string, jobId?: string): Promise<ClaimedJob | null> {
      const at = now();
      const leaseUntil = new Date(
        at.getTime() + agentJobLimits.leaseMinutes * minute,
      );
      const token = randomBytes(24).toString("base64url");
      const claimable = sql`(status = 'waiting' or (status = 'claimed' and lease_until <= ${at.toISOString()} and claims < ${agentJobLimits.claims}))`;
      const result = await db.execute<{ id: string }>(sql`
        update agent_jobs set
          status = 'claimed',
          claims = claims + 1,
          claim_token_hash = ${hashClaimToken(token)},
          claimed_by = ${userId},
          claimed_at = ${at.toISOString()},
          lease_until = ${leaseUntil.toISOString()}
        where id = (
          select id from agent_jobs
          where ${claimable} ${jobId ? sql`and id = ${jobId}` : sql``}
          order by created_at, id
          limit 1
          for update skip locked
        )
        returning id
      `);
      const claimed = result.rows[0]?.id;
      if (!claimed) {
        if (!jobId) return null;
        const [row] = await db.select().from(jobs).where(eq(jobs.id, jobId));
        if (!row) throw notFound();
        // Still waiting here means another agent's claim holds the row.
        throw new HTTPException(409, {
          message:
            row.status === "claimed" || row.status === "waiting"
              ? "Another agent has that job: try again once its lease ends"
              : `That job is ${row.status} already`,
        });
      }
      const [row] = await db
        .select({ context: jobs.context })
        .from(jobs)
        .where(eq(jobs.id, claimed));
      const job = await one(claimed);
      return {
        job: { ...job, context: row?.context ?? {} },
        claimToken: token,
        leaseUntil: leaseUntil.toISOString(),
      };
    },

    /**
     * Finishes a claimed job with the token its claim returned. A lapsed
     * lease still finishes while nobody claimed the job again.
     */
    async finish(input: {
      jobId: string;
      claimToken: string;
      outcome: "done" | "failed";
      summary: string;
    }) {
      const at = now();
      const [done] = await db
        .update(jobs)
        .set({
          status: input.outcome,
          summary: input.summary,
          finishedAt: at,
          leaseUntil: null,
          claimTokenHash: null,
        })
        .where(
          and(
            eq(jobs.id, input.jobId),
            eq(jobs.status, "claimed"),
            eq(jobs.claimTokenHash, hashClaimToken(input.claimToken)),
          ),
        )
        .returning({ id: jobs.id });
      if (done) return one(done.id);
      const [row] = await db
        .select({ status: jobs.status })
        .from(jobs)
        .where(eq(jobs.id, input.jobId));
      if (!row) throw notFound();
      throw new HTTPException(409, {
        message:
          row.status === "claimed"
            ? "That claim token isn't this job's: another agent claimed it after your lease ended"
            : row.status === "waiting"
              ? "Your claim ended and the job is waiting again: claim it again, then finish it"
              : `That job is ${row.status} already`,
      });
    },

    /** An admin stops a waiting or claimed job. */
    async cancel(id: string, adminId: string) {
      const [done] = await db
        .update(jobs)
        .set({
          status: "cancelled",
          summary: agentJobCopy.cancelled,
          finishedAt: now(),
          cancelledBy: adminId,
          leaseUntil: null,
          claimTokenHash: null,
        })
        .where(and(eq(jobs.id, id), inArray(jobs.status, [...open])))
        .returning({ id: jobs.id });
      if (done) return one(done.id);
      const [row] = await db
        .select({ status: jobs.status })
        .from(jobs)
        .where(eq(jobs.id, id));
      if (!row) throw notFound();
      throw new HTTPException(409, {
        message: `That job is ${row.status} already`,
      });
    },

    async schedules(): Promise<AgentJobScheduleList> {
      const rows = await db
        .select()
        .from(schedules)
        .orderBy(schedules.createdAt, schedules.id);
      return {
        schedules: await Promise.all(rows.map(scheduleShown)),
        limit: agentJobLimits.schedules,
      };
    },

    createSchedule: (input: AgentJobScheduleInput, adminId: string) =>
      insertSchedule(input, adminId),

    /**
     * A ready-made job (PRD 152, part B) added as a schedule, on, at its
     * default time; the words come from the code. Refused while a schedule
     * has its name, so a second click, or a second admin, doesn't make a
     * second.
     */
    async addTemplate(id: AgentJobTemplateId, adminId: string) {
      const template = agentJobTemplates.find((each) => each.id === id);
      if (!template)
        throw new HTTPException(400, {
          message: "That ready-made job doesn't exist",
        });
      return insertSchedule(
        agentJobTemplateSchedule(template),
        adminId,
        template.name,
      );
    },

    async updateSchedule(
      id: string,
      change: AgentJobScheduleUpdate,
      adminId: string,
    ) {
      const row = await scheduleRow(id);
      const next = {
        name: change.name ?? row.name,
        instructions: change.instructions ?? row.instructions,
        cadence: change.cadence ?? timingOf(row).cadence,
        weekday: change.weekday ?? row.weekday,
        hour: change.hour ?? row.hour,
        enabled: change.enabled ?? row.enabled,
      };
      const timing =
        next.cadence !== row.cadence ||
        next.weekday !== row.weekday ||
        next.hour !== row.hour ||
        next.enabled !== row.enabled;
      const at = now();
      const [saved] = await db
        .update(schedules)
        .set({
          ...next,
          ...(timing
            ? { nextDueAt: next.enabled ? nextAgentJobDue(next, at) : null }
            : {}),
          updatedBy: adminId,
          updatedAt: at,
        })
        .where(eq(schedules.id, id))
        .returning();
      if (!saved) throw scheduleNotFound();
      return scheduleShown(saved);
    },

    /** Its jobs stay, with its name. */
    async deleteSchedule(id: string) {
      const [gone] = await db
        .delete(schedules)
        .where(eq(schedules.id, id))
        .returning({ id: schedules.id });
      if (!gone) throw scheduleNotFound();
    },

    /** Leaves its job now, off or on; refused while its last is open. */
    async runSchedule(id: string) {
      const row = await scheduleRow(id);
      const made = await leaveScheduled(row, now());
      if (!made)
        throw new HTTPException(409, { message: agentJobCopy.stillOpen });
      return one(made);
    },

    /**
     * Each minute: due schedules leave their jobs, then lapsed claims fail
     * or go back to waiting, and old open jobs expire.
     */
    async tick() {
      const at = now();
      const due = await db
        .select()
        .from(schedules)
        .where(and(eq(schedules.enabled, true), lte(schedules.nextDueAt, at)));
      let left = 0;
      for (const row of due) {
        if (!row.nextDueAt) continue;
        const [moved] = await db
          .update(schedules)
          .set({ nextDueAt: nextAgentJobDue(timingOf(row), at) })
          .where(
            and(
              eq(schedules.id, row.id),
              eq(schedules.enabled, true),
              eq(schedules.nextDueAt, row.nextDueAt),
            ),
          )
          .returning({ id: schedules.id });
        // Another server moved it first.
        if (!moved) continue;
        if (await leaveScheduled(row, row.nextDueAt)) left++;
      }
      return { left, ...(await settleLapsed()) };
    },

    settleLapsed,

    prune: (at = now()) => pruneAgentJobs(db, at),
  };
}
