/*
 * The buyer's scheduled jobs (PRD 105, part B). Each job has a row in
 * app_jobs holding its next due time and a lease. Every server looks every
 * 15 seconds; claiming a due time is one conditional update that moves the
 * next due time on and takes the lease, so whichever server gets there
 * first runs it and the rest find nothing to claim. The next due time is
 * worked out from now, so due times missed while every server was down
 * make one run, not one each. A run has the hooks' time limits; a job that
 * throws is logged and runs again at its next due time, never sooner. Run
 * now takes the same lease, so a job never runs twice at once.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type AppJob,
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
import type { App, JobContext, RegisteredJob } from "./define.js";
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
    template: string,
    to: string,
    data: Record<string, string | number | boolean>,
    options?: { signal?: AbortSignal; idempotencyKey?: string },
  ) => Promise<void>;
  track: JobContext["track"];
  entitlements: (organizationId: string) => Promise<Entitlements>;
};

export function createAppJobs(
  db: Database,
  { app, logger, now, sendEmail, track, entitlements }: AppJobsOptions,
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
  let ensured = false;
  let stopped = false;
  let checking: Promise<Promise<void>[]> | null = null;
  const active = new Set<Promise<void>>();

  function failed(what: string, error: unknown) {
    logger.warn(
      { what, errorName: error instanceof Error ? error.name : "Error" },
      "Jobs: something failed; the next check retries",
    );
  }

  /**
   * Writes each job's row once per process. A new job first falls due at
   * its next time, not at once; a job whose schedule changed starts again
   * from now. A row whose schedule matches keeps its next due time, so one
   * missed while every server was down still runs.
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
      await db
        .insert(appJobs)
        .values(rows)
        .onConflictDoUpdate({
          target: appJobs.name,
          set: {
            cron: sql`excluded.cron`,
            timeZone: sql`excluded.time_zone`,
            nextDueAt: sql`excluded.next_due_at`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql`${appJobs.cron} <> excluded.cron or ${appJobs.timeZone} <> excluded.time_zone`,
        });
    ensured = true;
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
          updatedAt: at,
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

  /**
   * Runs a claimed run and writes it back: the run only while it's still
   * running (a run whose lease ran out was marked failed), and the lease
   * only while it's still this run's.
   */
  async function execute(
    job: RegisteredJob,
    run: JobRunRow,
    token: string,
  ): Promise<Outcome> {
    const result = await attemptTask(
      (signal) => job.run(contextFor(job, run, signal)),
      job.timeoutMs,
    );
    const done = now();
    const saved = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(jobRuns)
        .set({
          status: result.outcome,
          finishedAt: done,
          durationMs: result.durationMs,
          error: result.error,
          stack: result.stack,
          leaseUntil: null,
        })
        .where(and(eq(jobRuns.id, run.id), eq(jobRuns.status, "running")))
        .returning({ id: jobRuns.id });
      await tx
        .update(appJobs)
        .set({ claimToken: null, leaseUntil: null })
        .where(and(eq(appJobs.name, job.name), eq(appJobs.claimToken, token)));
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
        const due = await db
          .select({
            name: appJobs.name,
            cron: appJobs.cron,
            timeZone: appJobs.timeZone,
          })
          .from(appJobs)
          .where(
            and(inArray(appJobs.name, names), lte(appJobs.nextDueAt, at), free),
          );
        for (const row of due) {
          const job = app.job(row.name);
          if (
            stopped ||
            !job ||
            job.cron !== row.cron ||
            job.timeZone !== row.timeZone
          )
            continue;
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

  const isRunning = (leaseUntil: Date | null) =>
    leaseUntil !== null && leaseUntil.getTime() > now().getTime();

  function runDto(row: JobRunRow, full: boolean): JobRun {
    return {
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
        .select()
        .from(jobRuns)
        .where(eq(jobRuns.id, claimed.run.id));
      return runDto(row ?? claimed.run, true);
    },

    /** Every job in code with its schedule, next and last run. */
    async overview(): Promise<{ jobs: AppJob[] }> {
      if (!jobs.length) return { jobs: [] };
      const at = now();
      const since = new Date(at.getTime() - jobLimits.failureWindowDays * day);
      const [rows, last, failures] = await Promise.all([
        db.select().from(appJobs).where(inArray(appJobs.name, names)),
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
          const same = row?.cron === job.cron && row?.timeZone === job.timeZone;
          const lastRun = last.find((each) => each.job === job.name);
          return {
            name: job.name,
            cron: job.cron,
            timeZone: job.timeZone,
            schedule: job.schedule,
            timeoutMs: job.timeoutMs,
            nextRunAt: iso(row && same ? row.nextDueAt : job.nextAfter(at)),
            running: isRunning(row?.leaseUntil ?? null),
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
        .select()
        .from(jobRuns)
        .where(
          and(
            query.job ? eq(jobRuns.job, query.job) : undefined,
            query.status ? eq(jobRuns.status, query.status) : undefined,
          ),
        )
        .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
        .limit(jobLimits.recentRuns);
      return { runs: rows.map((row) => runDto(row, full)) };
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
