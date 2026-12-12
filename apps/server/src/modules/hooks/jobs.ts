/*
 * The buyer's scheduled jobs (PRD 105, part B). Each job has a row in
 * app_jobs holding its next due time and a lease. Every server looks every
 * 15 seconds; claiming a due time is one conditional update that moves the
 * next due time on and takes the lease, so whichever server gets there
 * first runs it and the rest find nothing to claim. The next due time is
 * worked out from now, so due times missed while every server was down
 * make one run, not one each, and one that passes while the job is still
 * running makes one run, late, once it ends. A run has the hooks' time
 * limits; a job that throws is logged and runs again at its next due time,
 * never sooner. A job past its time limit is logged as timed out but keeps
 * the lease until its code really ends (the lease's expiry is the
 * backstop), and Run now takes the same lease, so a job never runs twice
 * at once.
 *
 * A server only ever inserts a missing row at first. One whose schedule
 * for a job differs from the row's doesn't run it, and writes its own back
 * (with a warning) if the row was written before it started or more than
 * 5 minutes ago: an old server in a rolling deploy, or one restarted
 * during it, can't stop the job for good. `pnpm jobs:run` never rewrites.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type AppJob,
  type EmailKind,
  type Entitlements,
  type JobRun,
  type JobRunQuery,
  type JobRunStatus,
  jobLimits,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type {
  App,
  CreditsClient,
  HookEmailData,
  JobContext,
  RegisteredJob,
} from "./define.js";
import { attemptTask, type Outcome } from "./run.js";

const { appJobs, appJobRuns: jobRuns } = schema;
type JobRunRow = typeof jobRuns.$inferSelect;

const day = 24 * 60 * 60_000;
const interrupted =
  "The server stopped before it finished; it runs again at its next due time";
const iso = (value: Date | null) => value?.toISOString() ?? null;

export type AppJobsOptions = {
  app: App;
  logger: Logger;
  now: () => Date;
  sendEmail: (
    template: EmailKind,
    to: string,
    data: HookEmailData,
    options?: { signal?: AbortSignal; idempotencyKey?: string },
  ) => Promise<void>;
  track: JobContext["track"];
  notify: JobContext["notify"];
  credits: CreditsClient;
  entitlements: (organizationId: string) => Promise<Entitlements>;
};

export function createAppJobs(
  db: Database,
  {
    app,
    logger,
    now,
    sendEmail,
    track,
    notify,
    credits,
    entitlements,
  }: AppJobsOptions,
) {
  const jobs = app.jobs;
  const names = jobs.map((job) => job.name);
  // A run's lease outlasts its time limit by a minute, on the database's
  // clock, so no server takes the job while it's still going.
  const leaseFor = (job: RegisteredJob) =>
    sql.raw(
      `now() + interval '${Math.ceil(job.timeoutMs / 1000) + 60} seconds'`,
    );
  const free = sql`(${appJobs.leaseUntil} is null or ${appJobs.leaseUntil} < now())`;
  // Whether a lease is held, on the same clock as the lease.
  const heldJob = sql<boolean>`coalesce(${appJobs.leaseUntil} >= now(), false)`;
  const heldRun = sql<boolean>`coalesce(${jobRuns.leaseUntil} >= now(), false)`;
  // Rows written before this, by another server or deploy, are stale.
  const startedAt = now();
  let ensured = false;
  let stopped = false;
  // Shutdown aborts the signal of a run still going when the drain ends.
  const shutdown = new AbortController();
  const warned = new Set<string>();
  let checking: Promise<Promise<void>[]> | null = null;
  const active = new Set<Promise<void>>();

  function failed(what: string, error: unknown) {
    logger.warn(
      { what, errorName: error instanceof Error ? error.name : "Error" },
      "Jobs: something failed; the next check retries",
    );
  }

  /**
   * Inserts each missing job's row, once per process: a new job first
   * falls due at its next time, not at once. A row already there is left
   * alone, so a due time missed while every server was down still runs,
   * and a schedule that differs is for `heal` to judge.
   */
  async function ensure() {
    if (ensured || !jobs.length) return;
    const at = now();
    const rows = jobs.flatMap((job) => {
      const next = job.nextAfter(at);
      return next
        ? [
            {
              name: job.name,
              cron: job.cron,
              timeZone: job.timeZone,
              nextDueAt: next,
              updatedAt: at,
            },
          ]
        : [];
    });
    if (rows.length)
      await db.insert(appJobs).values(rows).onConflictDoNothing();
    ensured = true;
  }

  /**
   * Writes this server's schedule over another's, starting again from
   * now, when the other was written before this server started or long
   * enough ago that its server has had its turn. Only if the row is still
   * as it was read, so two servers don't trade writes in one check.
   */
  async function heal(
    job: RegisteredJob,
    row: { cron: string; timeZone: string; updatedAt: Date },
    at: Date,
  ) {
    const stale =
      row.updatedAt < startedAt ||
      at.getTime() - row.updatedAt.getTime() >= jobLimits.scheduleHealMs;
    const tags = {
      job: job.name,
      theirs: `${row.cron} (${row.timeZone})`,
      ours: `${job.cron} (${job.timeZone})`,
    };
    if (!stale) {
      if (!warned.has(job.name))
        logger.warn(
          tags,
          "Jobs: another server has this job on a different schedule; this server doesn't run it, and takes it back in 5 minutes if it's still so",
        );
      warned.add(job.name);
      return;
    }
    const next = job.nextAfter(at);
    if (!next) return;
    const [healed] = await db
      .update(appJobs)
      .set({
        cron: job.cron,
        timeZone: job.timeZone,
        nextDueAt: next,
        updatedAt: at,
      })
      .where(
        and(
          eq(appJobs.name, job.name),
          eq(appJobs.cron, row.cron),
          eq(appJobs.timeZone, row.timeZone),
          // To the millisecond, as it was read: a row written with the
          // column's default has microseconds.
          sql`date_trunc('milliseconds', ${appJobs.updatedAt}) = ${row.updatedAt}`,
        ),
      )
      .returning({ name: appJobs.name });
    if (!healed) return;
    warned.delete(job.name);
    logger.warn(
      tags,
      "Jobs: the database had another server's schedule for this job; this server's is back, starting from now",
    );
  }

  /** Runs whose server stopped mid-run (their lease ran out) are failed. */
  async function sweep() {
    await db
      .update(jobRuns)
      .set({
        status: "failed",
        error: interrupted,
        finishedAt: now(),
        leaseUntil: null,
      })
      .where(
        and(
          eq(jobRuns.status, "running"),
          inArray(jobRuns.job, names),
          sql`${jobRuns.leaseUntil} < now()`,
        ),
      );
  }

  /**
   * Claims a job's due time: moves its next due time on from `at` and takes
   * the lease in one update, which only one server can make, then logs the
   * run in the same transaction. The run is for the latest due time by
   * `at`, so several missed ones make one run.
   */
  async function claimDue(job: RegisteredJob, at: Date) {
    const dueAt = job.latestBy(at);
    const next = job.nextAfter(at);
    if (!dueAt || !next) return null;
    const token = randomUUID();
    return db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(appJobs)
        .set({
          nextDueAt: next,
          claimToken: token,
          leaseUntil: leaseFor(job),
        })
        .where(
          and(
            eq(appJobs.name, job.name),
            eq(appJobs.cron, job.cron),
            eq(appJobs.timeZone, job.timeZone),
            lte(appJobs.nextDueAt, at),
            free,
          ),
        )
        .returning({ name: appJobs.name });
      if (!claimed) return null;
      // Once per due time, even if two servers' clocks disagree.
      const [run] = await tx
        .insert(jobRuns)
        .values({
          id: `jbr_${randomUUID().replaceAll("-", "")}`,
          job: job.name,
          manual: false,
          dueAt,
          startedAt: at,
          leaseUntil: leaseFor(job),
        })
        .onConflictDoNothing()
        .returning();
      if (!run) {
        await tx
          .update(appJobs)
          .set({ claimToken: null, leaseUntil: null })
          .where(
            and(eq(appJobs.name, job.name), eq(appJobs.claimToken, token)),
          );
        return null;
      }
      return { run, token };
    });
  }

  /** Run now: the job's lease without moving its schedule. */
  async function claimManual(job: RegisteredJob) {
    await ensure();
    const at = now();
    const token = randomUUID();
    return db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(appJobs)
        .set({ claimToken: token, leaseUntil: leaseFor(job) })
        .where(and(eq(appJobs.name, job.name), free))
        .returning({ name: appJobs.name });
      if (!claimed) return null;
      const [run] = await tx
        .insert(jobRuns)
        .values({
          id: `jbr_${randomUUID().replaceAll("-", "")}`,
          job: job.name,
          manual: true,
          dueAt: at,
          startedAt: at,
          leaseUntil: leaseFor(job),
        })
        .returning();
      return run ? { run, token } : null;
    });
  }

  function contextFor(
    job: RegisteredJob,
    run: JobRunRow,
    signal: AbortSignal,
  ): JobContext {
    return {
      db,
      logger: logger.child({ job: job.name, runId: run.id }),
      email: {
        send: (template, to, data = {}) =>
          sendEmail(template, to, data, {
            signal,
            idempotencyKey: createHash("sha256")
              .update(`${run.id}\n${template}\n${to}`)
              .digest("hex"),
          }),
      },
      track,
      notify,
      credits,
      entitlements,
      job: {
        name: job.name,
        runId: run.id,
        dueAt: run.dueAt,
        manual: run.manual,
      },
      signal,
    };
  }

  /** Frees the job, while the lease is still this run's. */
  async function release(
    runner: Pick<Database, "update">,
    job: RegisteredJob,
    token: string,
  ) {
    await runner
      .update(appJobs)
      .set({ claimToken: null, leaseUntil: null })
      .where(and(eq(appJobs.name, job.name), eq(appJobs.claimToken, token)));
  }

  /**
   * Runs a claimed run and writes it back: the run only while it's still
   * running (a run whose lease ran out was marked failed), and the lease
   * only while it's still this run's. A run past its time limit is written
   * back as timed out at once, but it and the job keep their leases until
   * its code really ends, so nothing starts a second copy meanwhile.
   */
  async function execute(
    job: RegisteredJob,
    run: JobRunRow,
    token: string,
  ): Promise<Outcome> {
    const result = await attemptTask(
      (signal) => job.run(contextFor(job, run, signal)),
      job.timeoutMs,
      { stop: shutdown.signal },
    );
    const done = now();
    const holding = result.outcome === "timed_out";
    const saved = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(jobRuns)
        .set({
          status: result.outcome,
          finishedAt: done,
          durationMs: result.durationMs,
          error: result.error,
          stack: result.stack,
          ...(holding ? {} : { leaseUntil: null }),
        })
        .where(and(eq(jobRuns.id, run.id), eq(jobRuns.status, "running")))
        .returning({ id: jobRuns.id });
      if (!holding) await release(tx, job, token);
      return Boolean(row);
    });
    const tags = { job: job.name, runId: run.id, manual: run.manual };
    if (!saved)
      logger.warn(tags, "A job outlived its lease; its result wasn't recorded");
    else if (result.outcome !== "succeeded")
      logger.warn(
        { ...tags, outcome: result.outcome },
        "A job failed; it runs again at its next due time",
      );
    if (holding) {
      // The code can't be stopped, only told to: wait for it to end.
      await result.ended;
      await db.transaction(async (tx) => {
        await tx
          .update(jobRuns)
          .set({ leaseUntil: null })
          .where(eq(jobRuns.id, run.id));
        await release(tx, job, token);
      });
      logger.warn(
        tags,
        "A job that ran past its time limit has ended; the job is free again",
      );
    }
    return result;
  }

  /** Runs it in the background, counted so shutdown can wait for it. */
  function start(job: RegisteredJob, run: JobRunRow, token: string) {
    const going: Promise<void> = execute(job, run, token)
      .then(
        () => {},
        (error) => failed("run", error),
      )
      .finally(() => active.delete(going));
    active.add(going);
    return going;
  }

  /** Claims every job that's due and starts it; one check at a time. */
  function check(): Promise<Promise<void>[]> {
    if (!jobs.length || stopped) return Promise.resolve([]);
    if (checking) return checking;
    checking = (async () => {
      const started: Promise<void>[] = [];
      try {
        await ensure();
        await sweep();
        const at = now();
        const rows = await db
          .select({
            name: appJobs.name,
            cron: appJobs.cron,
            timeZone: appJobs.timeZone,
            nextDueAt: appJobs.nextDueAt,
            updatedAt: appJobs.updatedAt,
            free: sql<boolean>`${free}`,
          })
          .from(appJobs)
          .where(inArray(appJobs.name, names));
        for (const row of rows) {
          const job = app.job(row.name);
          if (stopped || !job) continue;
          if (job.cron !== row.cron || job.timeZone !== row.timeZone) {
            // Taken back now runs from its next due time, not at once.
            await heal(job, row, at);
            continue;
          }
          if (row.nextDueAt > at || !row.free) continue;
          const claimed = await claimDue(job, at);
          if (claimed) started.push(start(job, claimed.run, claimed.token));
        }
      } catch (error) {
        failed("check", error);
      }
      return started;
    })().finally(() => {
      checking = null;
    });
    return checking;
  }

  /** `held`: the run's lease, past its time limit or not, is still held. */
  function runDto(row: JobRunRow, full: boolean, held: boolean): JobRun {
    return {
      stillGoing: row.status !== "running" && held,
      id: row.id,
      job: row.job,
      status: row.status as JobRunStatus,
      manual: row.manual,
      dueAt: row.dueAt.toISOString(),
      startedAt: row.startedAt.toISOString(),
      finishedAt: iso(row.finishedAt),
      durationMs: row.durationMs,
      error: full ? row.error : null,
      stack: full ? row.stack : null,
    };
  }

  return {
    /** Starts what's due, in the background (the server, every 15 s). */
    tick() {
      void check();
    },

    /** Claims what's due and waits for those runs (tests). */
    async work() {
      const started = await check();
      await Promise.all(started);
      return { ran: started.length };
    },

    /**
     * Run now: one run, marked manual, whatever the schedule, which it
     * doesn't move. In the background unless `wait` (`pnpm jobs:run`).
     */
    async runNow(name: string, { wait = false }: { wait?: boolean } = {}) {
      const job = app.job(name);
      if (!job)
        throw new HTTPException(404, {
          message: `No job is called "${name}" in apps/server/src/app/index.ts on this server`,
        });
      if (stopped)
        throw new HTTPException(409, {
          message: "This server is shutting down; try again in a moment",
        });
      const claimed = await claimManual(job);
      if (!claimed)
        throw new HTTPException(409, {
          message: "This job is running right now; try again when it's done",
        });
      const going = start(job, claimed.run, claimed.token);
      if (wait) await going;
      const [row] = await db
        .select({ run: jobRuns, held: heldRun })
        .from(jobRuns)
        .where(eq(jobRuns.id, claimed.run.id));
      return runDto(row?.run ?? claimed.run, true, row?.held ?? false);
    },

    /** Every job in code with its schedule, next and last run. */
    async overview(): Promise<{ jobs: AppJob[] }> {
      if (!jobs.length) return { jobs: [] };
      const at = now();
      const since = new Date(at.getTime() - jobLimits.failureWindowDays * day);
      const [rows, last, failures] = await Promise.all([
        db
          .select({
            name: appJobs.name,
            cron: appJobs.cron,
            timeZone: appJobs.timeZone,
            nextDueAt: appJobs.nextDueAt,
            held: heldJob,
          })
          .from(appJobs)
          .where(inArray(appJobs.name, names)),
        db
          .selectDistinctOn([jobRuns.job], {
            job: jobRuns.job,
            id: jobRuns.id,
            status: jobRuns.status,
            manual: jobRuns.manual,
            startedAt: jobRuns.startedAt,
            finishedAt: jobRuns.finishedAt,
          })
          .from(jobRuns)
          .where(inArray(jobRuns.job, names))
          .orderBy(jobRuns.job, desc(jobRuns.startedAt)),
        db
          .select({ job: jobRuns.job, total: count() })
          .from(jobRuns)
          .where(
            and(
              inArray(jobRuns.job, names),
              inArray(jobRuns.status, ["failed", "timed_out"]),
              gte(jobRuns.startedAt, since),
            ),
          )
          .groupBy(jobRuns.job),
      ]);
      return {
        jobs: jobs.map((job) => {
          const row = rows.find((each) => each.name === job.name);
          const mismatch =
            row && (row.cron !== job.cron || row.timeZone !== job.timeZone)
              ? { cron: row.cron, timeZone: row.timeZone }
              : null;
          const lastRun = last.find((each) => each.job === job.name);
          return {
            name: job.name,
            cron: job.cron,
            timeZone: job.timeZone,
            schedule: job.schedule,
            timeoutMs: job.timeoutMs,
            // Another server's schedule isn't this one's to promise.
            nextRunAt: mismatch
              ? null
              : iso(row ? row.nextDueAt : job.nextAfter(at)),
            scheduleMismatch: mismatch,
            running: row?.held ?? false,
            lastRun: lastRun
              ? {
                  id: lastRun.id,
                  status: lastRun.status as JobRunStatus,
                  manual: lastRun.manual,
                  at: (lastRun.finishedAt ?? lastRun.startedAt).toISOString(),
                }
              : null,
            failures:
              failures.find((each) => each.job === job.name)?.total ?? 0,
          };
        }),
      };
    },

    /** The latest runs, newest first; viewers get no errors or stacks. */
    async runs(query: JobRunQuery = {}, full = false) {
      const rows = await db
        .select({ run: jobRuns, held: heldRun })
        .from(jobRuns)
        .where(
          and(
            query.job ? eq(jobRuns.job, query.job) : undefined,
            query.status ? eq(jobRuns.status, query.status) : undefined,
          ),
        )
        .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
        .limit(jobLimits.recentRuns);
      return {
        runs: rows.map(({ run, held }) => runDto(run, full, held)),
      };
    },

    /** Waits for every run going in this process (tests, shutdown). */
    async settled() {
      while (checking || active.size)
        await Promise.allSettled([checking, ...active]);
    },

    /** Claims nothing more (shutdown); runs going are waited for. */
    stop() {
      stopped = true;
    },

    /**
     * Aborts the signal of every run still going (when shutdown's wait is
     * over). A run that stops because of it is failed; one that doesn't is
     * marked failed once its lease runs out. Either way its due time isn't
     * run again.
     */
    abort() {
      shutdown.abort(new Error("The server shut down before the job finished"));
    },

    /** Runs older than `cutoff` go, with any whose server stopped. */
    async prune(cutoff: Date) {
      const gone = await db
        .delete(jobRuns)
        .where(
          and(
            lte(jobRuns.startedAt, cutoff),
            or(
              sql`${jobRuns.status} <> 'running'`,
              sql`${jobRuns.leaseUntil} is null or ${jobRuns.leaseUntil} < now()`,
            ),
          ),
        );
      return gone.rowCount ?? 0;
    },
  };
}
export type AppJobs = ReturnType<typeof createAppJobs>;
