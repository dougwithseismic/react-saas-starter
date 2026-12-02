import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The app's events (PRD 105): the outbox the buyer's hooks run from. Each
// row is one event as raised, written in the same transaction as the thing
// that happened (or just after it commits). The key, when set, makes an
// event happen once (an organisation's first payment). Kept 30 days.
export const appEvents = pgTable(
  "app_events",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    key: text("key").unique(),
    payload: jsonb("payload").notNull(),
    // Sent from Admin → Developers' Send a test event, or `pnpm hooks:fire`.
    test: boolean("test").default(false).notNull(),
    occurredAt: at("occurred_at").defaultNow().notNull(),
  },
  (t) => [index("app_events_occurred_idx").on(t.occurredAt)],
);

// One event for one hook: queued when the event is raised, run by the
// worker, retried with backoff until it succeeds or gives up.
export const hookRuns = pgTable(
  "hook_runs",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => appEvents.id, { onDelete: "cascade" }),
    eventName: text("event_name").notNull(),
    // The hook's name, as registered in apps/server/src/app/index.ts.
    hook: text("hook").notNull(),
    // pending, succeeded or failed (gave up after the last attempt).
    status: text("status").default("pending").notNull(),
    // Scheduled attempts made; Retry now doesn't count.
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: at("next_attempt_at").defaultNow(),
    lastError: text("last_error"),
    finishedAt: at("finished_at"),
    test: boolean("test").default(false).notNull(),
    // Made by replaying the event from Admin → Developers (part B): one
    // more run of the same event and hook, beside the first.
    replay: boolean("replay").default(false).notNull(),
    // The worker holding it: a random token and a lease on the database's
    // clock. Only the holder of the token may write the result back.
    claimToken: text("claim_token"),
    leaseUntil: at("lease_until"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    // One run per hook per event as raised; replays add more.
    uniqueIndex("hook_runs_event_hook_once")
      .on(t.eventId, t.hook)
      .where(sql`not ${t.replay}`),
    // Every run of an event, replays too: the cascade from app_events, the
    // outbox's tallies and the prune's check for events nothing points at.
    index("hook_runs_event_idx").on(t.eventId),
    index("hook_runs_due_idx").on(t.status, t.nextAttemptAt),
    // The overview's last run and failures per hook, and the runs by event.
    index("hook_runs_event_hook_idx").on(t.eventName, t.hook, t.createdAt),
    // The runs list, newest first, and the prune.
    index("hook_runs_created_idx").on(t.createdAt),
  ],
);

// Each try at a run, for the log: how it ended, how long it took, and the
// error with the top of its stack when it threw.
export const hookAttempts = pgTable(
  "hook_attempts",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => hookRuns.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    manual: boolean("manual").default(false).notNull(),
    // succeeded, failed or timed_out.
    outcome: text("outcome").notNull(),
    durationMs: integer("duration_ms").notNull(),
    error: text("error"),
    stack: text("stack"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [unique("hook_attempts_run_attempt_unique").on(t.runId, t.attempt)],
);

// A guard that said no, threw or took too long (PRD 105): what the person
// was shown, the real error for the admin, and what the guard was given
// (never the IP address). Allowed calls aren't logged. Kept 30 days.
export const guardRuns = pgTable(
  "guard_runs",
  {
    id: text("id").primaryKey(),
    guard: text("guard").notNull(),
    // refused (the guard said no) or failed (it threw or timed out).
    outcome: text("outcome").notNull(),
    message: text("message").notNull(),
    error: text("error"),
    stack: text("stack"),
    input: jsonb("input"),
    durationMs: integer("duration_ms").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("guard_runs_created_idx").on(t.createdAt)],
);

// The buyer's scheduled jobs (PRD 105, part B): one row per job, the lock
// that makes a due time run once across servers. A claim moves the next
// due time on (from now, so the ones missed while every server was down
// make one run) and takes the lease in one conditional update; Run now
// takes the lease alone. The lease is held until the job's code really
// ends, past its time limit if need be, with the lease's expiry as the
// backstop. A server whose schedule for the job differs from the row's (in
// a rolling deploy) doesn't claim it, and takes the schedule back if it was
// written before the server started or more than 5 minutes ago. The
// starter's own once-a-day work keeps its claims in `job_runs`.
export const appJobs = pgTable("app_jobs", {
  name: text("name").primaryKey(),
  cron: text("cron").notNull(),
  timeZone: text("time_zone").notNull(),
  nextDueAt: at("next_due_at").notNull(),
  // The run holding the job: a random token and a lease on the database's
  // clock. One run at a time.
  claimToken: text("claim_token"),
  leaseUntil: at("lease_until"),
  // When the schedule (cron and time zone) was last written; claims don't
  // touch it.
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Each run of a job, for the log: scheduled (once per due time) or manual,
// how it ended, how long it took, and the error with the top of its stack.
// A run is written back only while it's still running; one whose lease ran
// out (its server stopped) is marked failed. A run past its time limit is
// marked timed out but keeps its lease until its code ends. Kept 30 days.
export const appJobRuns = pgTable(
  "app_job_runs",
  {
    id: text("id").primaryKey(),
    job: text("job").notNull(),
    // running, succeeded, failed or timed_out.
    status: text("status").default("running").notNull(),
    manual: boolean("manual").default(false).notNull(),
    dueAt: at("due_at").notNull(),
    startedAt: at("started_at").defaultNow().notNull(),
    finishedAt: at("finished_at"),
    durationMs: integer("duration_ms"),
    error: text("error"),
    stack: text("stack"),
    leaseUntil: at("lease_until"),
  },
  (t) => [
    // A scheduled run happens once per due time, whatever else goes wrong.
    uniqueIndex("app_job_runs_due_once")
      .on(t.job, t.dueAt)
      .where(sql`not ${t.manual}`),
    // The overview's last run and failures per job, and the log by job.
    index("app_job_runs_job_idx").on(t.job, t.startedAt),
    // The log, newest first, and the prune.
    index("app_job_runs_started_idx").on(t.startedAt),
    // The sweep every 15 seconds, for runs whose server stopped.
    index("app_job_runs_running_idx")
      .on(t.job, t.leaseUntil)
      .where(sql`${t.status} = 'running'`),
  ],
);
