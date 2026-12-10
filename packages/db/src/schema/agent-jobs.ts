import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { automationFlowSteps, automationFlows } from "./automations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Schedules that leave a job for the site's own agent (PRD 152), daily or
// weekly at an hour in UTC. The tick moves next_due_at by compare-and-set
// and leaves one job for the time that came due.
export const agentJobSchedules = pgTable(
  "agent_job_schedules",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    instructions: text("instructions").notNull(),
    // daily or weekly.
    cadence: text("cadence").notNull(),
    // 0 is Sunday; read only when weekly.
    weekday: integer("weekday").default(1).notNull(),
    hour: integer("hour").default(8).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    // Null while it's off.
    nextDueAt: at("next_due_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("agent_job_schedules_due_idx").on(t.nextDueAt).where(sql`enabled`),
  ],
);

// The queue (PRD 152): work for the site's own agent, left by an
// automation's "Ask your agent" step or a schedule, waiting until an agent
// claims it over MCP. Claims are leases on the server's clock; the claim
// token is kept as its SHA-256. Finished jobs go after 90 days.
export const agentJobs = pgTable(
  "agent_jobs",
  {
    id: text("id").primaryKey(),
    // automation or schedule.
    source: text("source").notNull(),
    // The schedule's or the automation's name when it was left.
    title: text("title").notNull(),
    // A deleted schedule keeps its jobs.
    scheduleId: text("schedule_id").references(() => agentJobSchedules.id, {
      onDelete: "set null",
    }),
    flowId: text("flow_id").references(() => automationFlows.id, {
      onDelete: "cascade",
    }),
    // The step's row in the run: one job per person per step, deleted with
    // the run (forgetting an account deletes its runs).
    stepRowId: text("step_row_id").references(() => automationFlowSteps.id, {
      onDelete: "cascade",
    }),
    stepId: text("step_id"),
    instructions: text("instructions").notNull(),
    // Who an automation's job is about; empty for a schedule's.
    personEmail: text("person_email"),
    personName: text("person_name"),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // What set the automation off: its trigger, organisation, order…
    context: jsonb("context")
      .$type<Record<string, string | number | null>>()
      .default({})
      .notNull(),
    // waiting, claimed, done, failed, cancelled or expired.
    status: text("status").default("waiting").notNull(),
    // When it came due: when it was left, or the schedule's time.
    dueAt: at("due_at").notNull(),
    claims: integer("claims").default(0).notNull(),
    claimTokenHash: text("claim_token_hash"),
    claimedBy: text("claimed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    claimedAt: at("claimed_at"),
    leaseUntil: at("lease_until"),
    finishedAt: at("finished_at"),
    // What the agent said it did, or why it ended.
    summary: text("summary"),
    cancelledBy: text("cancelled_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("agent_jobs_step_row_idx").on(t.stepRowId),
    uniqueIndex("agent_jobs_schedule_due_idx").on(t.scheduleId, t.dueAt),
    // One open job per schedule: a time that comes due while it's open is
    // skipped.
    uniqueIndex("agent_jobs_schedule_open_idx")
      .on(t.scheduleId)
      .where(sql`status in ('waiting', 'claimed')`),
    index("agent_jobs_queue_idx")
      .on(t.createdAt)
      .where(sql`status in ('waiting', 'claimed')`),
    index("agent_jobs_status_idx").on(t.status, t.createdAt),
    index("agent_jobs_recent_idx").on(t.createdAt, t.id),
    index("agent_jobs_finished_idx").on(t.finishedAt),
    index("agent_jobs_user_idx").on(t.userId),
    // Deleting an automation cascades to its jobs.
    index("agent_jobs_flow_idx").on(t.flowId),
  ],
);
