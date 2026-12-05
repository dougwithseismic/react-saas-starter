import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

type Channels = {
  email: { on: boolean; adminIds: string[] };
  slack: { on: boolean };
  webhook: { on: boolean; endpointId: string | null };
};

// Automations (PRD 82): one row per ready-made recipe (`id` is the recipe,
// from `automationRecipes` in the contracts), saved the first time an admin
// changes it. No row means off, with the defaults.
export const automations = pgTable("automations", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  // A scheduled recipe's day (0 Sunday … 6 Saturday) and hour, in UTC.
  weekday: integer("weekday").default(1).notNull(),
  hour: integer("hour").default(8).notNull(),
  // automationChannelsSchema in @repo/contracts. A channel keeps who or
  // which endpoint it was while it's switched off.
  channels: jsonb("channels")
    .$type<Channels>()
    .default({
      email: { on: false, adminIds: [] },
      slack: { on: false },
      webhook: { on: false, endpointId: null },
    })
    .notNull(),
  // A recipe's own settings (part B): the site audit's stale-content nudge
  // in days. Missing keys use the contracts' defaults.
  options: jsonb("options")
    .$type<{ staleDays?: number }>()
    .default({})
    .notNull(),
  // When it was last turned on: a schedule never sends for a time before.
  enabledAt: at("enabled_at"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Every run of a recipe: its trigger (schedule, event, test or Run now), each
// channel's outcome and what it sent. Writing one deletes the recipe's runs
// beyond the newest 200. A site audit in progress is a `running` row with
// its progress in `output`, at most one per recipe across servers; it
// becomes the run when it ends and is never listed in the run log.
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: text("id").primaryKey(),
    recipe: text("recipe").notNull(),
    trigger: text("trigger").notNull(),
    // sent, partial, failed or skipped (no channel was tried); running while
    // a site audit is in progress.
    status: text("status").notNull(),
    summary: text("summary").notNull(),
    channels: jsonb("channels")
      .$type<
        {
          channel: "email" | "slack" | "webhook";
          status: "sent" | "failed" | "skipped";
          target: string | null;
          detail: string | null;
        }[]
      >()
      .default([])
      .notNull(),
    // The report's numbers, the publishes, or the whole site audit (the run
    // log shows its counts) or why it couldn't finish.
    output: jsonb("output")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    // The admin who sent a test; a snapshot, so it outlives the account.
    actorEmail: text("actor_email"),
    // The outbox events (app_events) a run reacted to, for Admin →
    // Developers' delivery log (PRD 105, part B2): a publish notification's
    // publishes. Empty for a schedule's run or a test.
    eventIds: text("event_ids").array().default([]).notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("automation_runs_recipe_idx").on(t.recipe, t.createdAt),
    uniqueIndex("automation_runs_running_idx")
      .on(t.recipe)
      .where(sql`status = 'running'`),
    // The delivery log finds the runs that read an event (`@>`, `&&`).
    index("automation_runs_event_ids_idx").using("gin", t.eventIds),
  ],
);

// Paid invoices, for the weekly report's revenue: written once per invoice by
// billing's invoicePaid listener inside the webhook's transaction. Amounts
// are in the currency's smallest unit; amount_paid includes tax. No foreign
// key, so a deleted organisation's revenue still counts. amount_refunded is
// Stripe's running total of refunds and lost chargebacks on its payment,
// from billing's invoiceRefunded listener (PRD 103, part B).
export const paidInvoices = pgTable(
  "paid_invoices",
  {
    invoiceId: text("invoice_id").primaryKey(),
    organizationId: text("organization_id"),
    amountPaid: bigint("amount_paid", { mode: "number" }).notNull(),
    tax: bigint("tax", { mode: "number" }).default(0).notNull(),
    amountRefunded: bigint("amount_refunded", { mode: "number" })
      .default(0)
      .notNull(),
    currency: text("currency").notNull(),
    paidAt: at("paid_at").notNull(),
  },
  (t) => [index("paid_invoices_paid_idx").on(t.paidAt)],
);

// Automations for people (PRD 123, part A): a trigger, conditions and steps
// (flowInputSchema in the contracts), drafted by admins or agents and
// turned on by an admin. draft (never on), on, or off.
export const automationFlows = pgTable(
  "automation_flows",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    status: text("status").default("draft").notNull(),
    trigger: jsonb("trigger").$type<Record<string, unknown>>().notNull(),
    conditions: jsonb("conditions")
      .$type<Record<string, unknown>[]>()
      .default([])
      .notNull(),
    steps: jsonb("steps")
      .$type<Record<string, unknown>[]>()
      .default([])
      .notNull(),
    repeat: boolean("repeat").default(false).notNull(),
    // The starter it was made from (flowStarters), if any.
    starter: text("starter"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdByAgent: boolean("created_by_agent").default(false).notNull(),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedByAgent: boolean("updated_by_agent").default(false).notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    // When it was last turned on: triggers before then start nobody.
    enabledAt: at("enabled_at"),
  },
  (t) => [index("automation_flows_status_idx").on(t.status)],
);

// One person going through an automation. Unique per automation, address
// and entry key ("once", or the trigger's own key when it repeats), so a
// trigger read twice starts nobody twice; and one active run per person
// and automation. The tick claims due runs (`due_at`) with a lease, so one
// server moves each run on, and a wait is just a `due_at` in the future,
// which a restart doesn't lose.
export const automationFlowRuns = pgTable(
  "automation_flow_runs",
  {
    id: text("id").primaryKey(),
    flowId: text("flow_id")
      .notNull()
      .references(() => automationFlows.id, { onDelete: "cascade" }),
    // Lowercased.
    email: text("email").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    name: text("name"),
    // What set it off: the trigger, its organisation, course or order.
    context: jsonb("context")
      .$type<Record<string, string | number | null>>()
      .default({})
      .notNull(),
    entryKey: text("entry_key").notNull(),
    // active, done or left.
    status: text("status").default("active").notNull(),
    // The step they're on (active), or where they stopped.
    stepId: text("step_id"),
    // When they reached it: a wait counts from here.
    stepStartedAt: at("step_started_at"),
    // When the tick looks at them next; null once they're done or gone.
    dueAt: at("due_at"),
    claimedAt: at("claimed_at"),
    claimId: text("claim_id"),
    // Why they left, in a sentence.
    reason: text("reason"),
    startedAt: at("started_at").defaultNow().notNull(),
    finishedAt: at("finished_at"),
  },
  (t) => [
    uniqueIndex("automation_flow_runs_entry_idx").on(
      t.flowId,
      t.email,
      t.entryKey,
    ),
    uniqueIndex("automation_flow_runs_active_idx")
      .on(t.flowId, t.email)
      .where(sql`status = 'active'`),
    index("automation_flow_runs_due_idx")
      .on(t.dueAt)
      .where(sql`status = 'active'`),
    index("automation_flow_runs_flow_idx").on(t.flowId, t.status, t.stepId),
    index("automation_flow_runs_email_idx").on(t.email),
  ],
);

// Each step a run took, once (unique per run and step): what it did, or
// why it didn't. An email is claimed here before it's sent, with the
// address, and the claim's id is the provider's idempotency key.
export const automationFlowSteps = pgTable(
  "automation_flow_steps",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => automationFlowRuns.id, { onDelete: "cascade" }),
    flowId: text("flow_id")
      .notNull()
      .references(() => automationFlows.id, { onDelete: "cascade" }),
    stepId: text("step_id").notNull(),
    // sending (an email claimed), retry, done, sent, skipped or failed.
    outcome: text("outcome").notNull(),
    detail: text("detail").default("").notNull(),
    // An email's address, for what it earned and unsubscribes.
    email: text("email"),
    tries: integer("tries").default(0).notNull(),
    sentAt: at("sent_at"),
    // An email's first open, by its pixel (part B); a hint, since some mail
    // apps load every image.
    openedAt: at("opened_at"),
    // A branch's path taken (yes or no), so a run picked up again takes it.
    path: text("path"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("automation_flow_steps_once_idx").on(t.runId, t.stepId),
    index("automation_flow_steps_flow_idx").on(t.flowId, t.stepId, t.outcome),
    index("automation_flow_steps_sent_idx")
      .on(t.email, t.sentAt)
      .where(sql`outcome = 'sent'`),
    index("automation_flow_steps_recent_idx").on(t.flowId, t.updatedAt),
  ],
);

// Tags on people, by address: added and removed by automations' steps.
export const automationTags = pgTable(
  "automation_tags",
  {
    // Lowercased.
    email: text("email").notNull(),
    tag: text("tag").notNull(),
    flowId: text("flow_id").references(() => automationFlows.id, {
      onDelete: "set null",
    }),
    addedAt: at("added_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.email, t.tag] }),
    index("automation_tags_tag_idx").on(t.tag),
  ],
);

// Addresses that asked for no more automation emails, and the email they
// asked from (the latest they got, within 30 days).
export const automationUnsubscribes = pgTable("automation_unsubscribes", {
  // Lowercased.
  email: text("email").primaryKey(),
  flowId: text("flow_id").references(() => automationFlows.id, {
    onDelete: "set null",
  }),
  stepId: text("step_id"),
  at: at("at").defaultNow().notNull(),
});

// Segments of people (PRD 123, part B): saved rules (peopleSegmentRulesSchema
// in the contracts) that newsletter sends and automations check by address.
export const peopleSegments = pgTable("people_segments", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  rules: jsonb("rules").$type<Record<string, unknown>>().notNull(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
