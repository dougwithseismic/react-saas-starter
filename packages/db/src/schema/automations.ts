import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

type Channels = {
  email: { on: boolean; adminIds: string[] };
  slack: { on: boolean };
  webhook: { on: boolean; endpointId: string | null };
};

// Automations (PRD 82, part A): one row per ready-made recipe (`id` is the
// recipe, from `automationRecipes` in the contracts), saved the first time an
// admin changes it. No row means off, with the defaults.
export const automations = pgTable("automations", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  // The weekly report's day (0 Sunday … 6 Saturday) and hour, in UTC.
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
  // When it was last turned on: a schedule never sends for a time before.
  enabledAt: at("enabled_at"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Every run of a recipe: its trigger (schedule, event or test), each
// channel's outcome and what it sent. Writing one deletes the recipe's runs
// beyond the newest 200.
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: text("id").primaryKey(),
    recipe: text("recipe").notNull(),
    trigger: text("trigger").notNull(),
    // sent, partial, failed or skipped (no channel was tried).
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
    // The report's numbers or the publishes, as automationRunSchema has them.
    output: jsonb("output")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    // The admin who sent a test; a snapshot, so it outlives the account.
    actorEmail: text("actor_email"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("automation_runs_recipe_idx").on(t.recipe, t.createdAt)],
);

// Paid invoices, for the weekly report's revenue: written once per invoice by
// billing's invoicePaid listener inside the webhook's transaction. Amounts
// are in the currency's smallest unit; amount_paid includes tax. No foreign
// key, so a deleted organisation's revenue still counts.
export const paidInvoices = pgTable(
  "paid_invoices",
  {
    invoiceId: text("invoice_id").primaryKey(),
    organizationId: text("organization_id"),
    amountPaid: bigint("amount_paid", { mode: "number" }).notNull(),
    tax: bigint("tax", { mode: "number" }).default(0).notNull(),
    currency: text("currency").notNull(),
    paidAt: at("paid_at").notNull(),
  },
  (t) => [index("paid_invoices_paid_idx").on(t.paidAt)],
);
