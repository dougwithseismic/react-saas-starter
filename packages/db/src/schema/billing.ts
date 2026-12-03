import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// One Stripe customer per organisation, created on its first checkout.
export const billingCustomers = pgTable("billing_customers", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id").notNull().unique(),
  createdAt: at("created_at").defaultNow().notNull(),
});

// Mirrors Stripe subscriptions; only the webhook writes it. The id is
// Stripe's subscription id.
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    stripePriceId: text("stripe_price_id"),
    // Plan id from packages/contracts, or null for a price not in the config.
    plan: text("plan"),
    status: text("status").notNull(),
    // The item on the plan's price and its quantity as Stripe confirmed it:
    // the seats paid for on a per-seat price (PRD 63). Other items, such as
    // add-ons, aren't stored.
    stripeItemId: text("stripe_item_id"),
    quantity: integer("quantity"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    cancelAt: at("cancel_at"),
    canceledAt: at("canceled_at"),
    endedAt: at("ended_at"),
    cancellationReason: text("cancellation_reason"),
    trialStart: at("trial_start"),
    trialEnd: at("trial_end"),
    currentPeriodStart: at("current_period_start"),
    currentPeriodEnd: at("current_period_end"),
    // Set by invoice.payment_failed, cleared by invoice.paid.
    paymentFailedAt: at("payment_failed_at"),
    // A store order's bundle started it (PRD 93, part D2), from the
    // subscription's metadata: it doesn't use up the buyer's trial.
    storeOrderId: text("store_order_id"),
    // Creation time of the last Stripe event applied. Stripe does not promise
    // order, so an older event never overwrites a newer one.
    stripeEventAt: at("stripe_event_at").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("subscriptions_org_idx").on(t.organizationId)],
);

// Stripe event ids already applied, so a redelivered event is applied once.
export const billingEvents = pgTable("billing_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  stripeCreatedAt: at("stripe_created_at").notNull(),
  processedAt: at("processed_at").defaultNow().notNull(),
});

// Member changes as billing saw them (PRD 63): the seat count after the
// change, and whether it went to Stripe. Rows are kept
// with Stripe keys unset too, so the count can sync once billing is on. The
// quantity Stripe confirms is on `subscriptions`, written by the webhook.
export const seatChanges = pgTable(
  "seat_changes",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // The quantity asked of Stripe: the members after the change on a
    // per-seat price, 1 when a flat price is set back to one seat, and the
    // members when nothing is sent.
    seats: integer("seats").notNull(),
    // member_added, member_removed or reconcile.
    reason: text("reason").notNull(),
    // recorded, requested or failed (seatChangeStates in packages/contracts).
    state: text("state").notNull(),
    subscriptionId: text("subscription_id"),
    // The clock when the row is written, not when its transaction began, so
    // the order follows the per-organisation lock the rows are written under.
    createdAt: at("created_at").default(sql`clock_timestamp()`).notNull(),
  },
  (t) => [index("seat_changes_org_idx").on(t.organizationId, t.createdAt)],
);

// Prepaid plan terms (PRD 93, part D2): "N months of the plan" in a paid
// store bundle. Only the store's order writer, in Stripe's paid webhook,
// adds one; a refund or cancel ends it (revoked_at). While one runs, the
// organisation has at least its plan. Terms of one plan for one
// organisation run back to back.
export const planGrants = pgTable(
  "plan_grants",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    plan: text("plan").notNull(),
    startsAt: at("starts_at").notNull(),
    endsAt: at("ends_at").notNull(),
    // The store order line that granted it: one grant per line.
    orderId: text("order_id").notNull(),
    orderItemId: text("order_item_id").notNull().unique(),
    revokedAt: at("revoked_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("plan_grants_org_idx").on(t.organizationId, t.endsAt),
    check("plan_grants_ends_after_start", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);
