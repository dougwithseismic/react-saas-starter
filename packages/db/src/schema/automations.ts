import { sql } from "drizzle-orm";
import {
  bigint,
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
