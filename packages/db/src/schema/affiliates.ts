import {
  bigint,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });
// Money in the currency's smallest unit. bigint, so a large invoice in a
// currency with big numbers can't overflow and fail the billing webhook.
const money = (name: string) => bigint(name, { mode: "number" });

// One row per person who applied. The code is given on approval and never
// changes, so links already shared keep working. When the person deletes
// their account the row stays, closed and without their details, because
// their commissions and payouts are the business's records.
export const affiliates = pgTable(
  "affiliates",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .unique()
      .references(() => user.id, { onDelete: "set null" }),
    // applied, approved, rejected, suspended or closed.
    status: text("status").notNull(),
    code: text("code").unique(),
    website: text("website"),
    pitch: text("pitch").notNull(),
    // bank, paypal or wise, and where to send it. Only the affiliate and
    // admins see the details.
    payoutMethod: text("payout_method").notNull(),
    payoutDetails: text("payout_details").notNull(),
    appliedAt: at("applied_at").defaultNow().notNull(),
    decidedAt: at("decided_at"),
    decidedBy: text("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("affiliates_status_idx").on(t.status)],
);

// Visits through an affiliate's link, counted per UTC day.
export const affiliateVisits = pgTable(
  "affiliate_visits",
  {
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    visits: integer("visits").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.affiliateId, t.day] })],
);

// People who signed up with an affiliate's link. It is their first touch: an
// organisation they create later goes to this affiliate, on any device.
export const affiliateSignups = pgTable(
  "affiliate_signups",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("affiliate_signups_affiliate_idx").on(t.affiliateId)],
);

// An organisation's attribution, written once when it is created and never
// changed. The key allows one per organisation.
export const affiliateReferrals = pgTable(
  "affiliate_referrals",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    // The person who created the organisation.
    referredUserId: text("referred_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // signup (the creator signed up with the link) or cookie.
    source: text("source").notNull(),
    // The organisation's first paid invoice; commission months count from it.
    firstPaidAt: at("first_paid_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("affiliate_referrals_affiliate_idx").on(t.affiliateId)],
);

// Payouts a person made outside the app (bank, PayPal, Wise) and recorded.
// They are bookkeeping, so nothing deletes them with the affiliate.
export const affiliatePayouts = pgTable(
  "affiliate_payouts",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id),
    // The statement month it pays, YYYY-MM.
    month: text("month").notNull(),
    currency: text("currency").notNull(),
    amount: money("amount").notNull(),
    method: text("method").notNull(),
    reference: text("reference"),
    paidAt: at("paid_at").notNull(),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("affiliate_payouts_affiliate_idx").on(t.affiliateId),
    index("affiliate_payouts_month_idx").on(t.month),
  ],
);

// One commission per paid invoice of an attributed organisation, written by
// the billing webhook in the same transaction as the Stripe event id. Amounts
// are in the invoice currency's smallest unit. Rows outlive the organisation
// and the affiliate's account, so money earned and paid stays on the books.
export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    invoiceId: text("invoice_id").notNull().unique(),
    stripeEventId: text("stripe_event_id").notNull(),
    currency: text("currency").notNull(),
    amountPaid: money("amount_paid").notNull(),
    tax: money("tax").notNull(),
    // amountPaid less tax: what the rate applies to.
    base: money("base").notNull(),
    rateBasisPoints: integer("rate_basis_points").notNull(),
    // The commission as earned, and what is left after refunds and
    // chargebacks.
    earned: money("earned").notNull(),
    amount: money("amount").notNull(),
    // How much of the invoice's payment Stripe has refunded so far, and how
    // much a lost chargeback took. Kept apart because Stripe reports each as
    // its own running total.
    refunded: money("refunded").default(0).notNull(),
    disputed: money("disputed").default(0).notNull(),
    // pending, approved, paid or reversed.
    status: text("status").notNull(),
    earnedAt: at("earned_at").notNull(),
    // End of the refund window, when a pending commission is approved.
    approvesAt: at("approves_at").notNull(),
    approvedAt: at("approved_at"),
    reversedAt: at("reversed_at"),
    payoutId: text("payout_id").references(() => affiliatePayouts.id),
    paidAt: at("paid_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("affiliate_commissions_affiliate_idx").on(t.affiliateId, t.status),
    index("affiliate_commissions_due_idx").on(t.status, t.approvesAt),
    index("affiliate_commissions_payout_idx").on(t.payoutId),
  ],
);

// A refund or lost chargeback that Stripe delivered before the invoice's
// paid event. The commission takes it into account when it is written, then
// the row goes.
export const affiliateEarlyRefunds = pgTable("affiliate_early_refunds", {
  invoiceId: text("invoice_id").primaryKey(),
  refunded: money("refunded").default(0).notNull(),
  disputed: money("disputed").default(0).notNull(),
  refundedAt: at("refunded_at").notNull(),
  createdAt: at("created_at").defaultNow().notNull(),
});
