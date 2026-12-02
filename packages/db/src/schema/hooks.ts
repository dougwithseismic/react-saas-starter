import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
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
    // The worker holding it: a random token and a lease on the database's
    // clock. Only the holder of the token may write the result back.
    claimToken: text("claim_token"),
    leaseUntil: at("lease_until"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("hook_runs_event_hook_unique").on(t.eventId, t.hook),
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
