import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";
import { storeOrders } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });
// Money in the currency's smallest unit. bigint, so a large invoice in a
// currency with big numbers can't overflow and fail the billing webhook.
const money = (name: string) => bigint(name, { mode: "number" });

// Groups of affiliates on the same deal: a rate, a cookie, how people join
// and where links land by default. One group is the default, for affiliates
// who joined without a group. A group that has had members is archived,
// never deleted, because commissions resolve their rate through it.
export const affiliateGroups = pgTable(
  "affiliate_groups",
  {
    id: text("id").primaryKey(),
    // Used in join links: /affiliates?group=<slug>.
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    // The group's rate; null uses the program's terms. Changes are kept in
    // affiliate_group_rate_changes, which commissions read.
    rate: jsonb("rate").$type<{
      commissionPercent: number;
      commissionMonths: number | null;
    }>(),
    // Cookie days for visits through members' links; null uses the terms.
    cookieDays: integer("cookie_days"),
    // review (an admin decides), auto (approved on applying) or invite
    // (only people with an invite can join).
    applications: text("applications")
      .$type<"review" | "auto" | "invite">()
      .default("review")
      .notNull(),
    // Where a member's main link (/r/<code>) lands.
    landingPath: text("landing_path").default("/").notNull(),
    // How many short links a member may make themselves.
    maxLinks: integer("max_links").default(10).notNull(),
    // The discount on coupon codes members make (PRD 45); null: no codes.
    couponDiscount: jsonb("coupon_discount").$type<{
      percentOff: number;
      months: number | null;
    }>(),
    // The Stripe coupon for that discount, made with the first code and
    // cleared when the discount changes (Stripe coupons can't change).
    stripeCouponId: text("stripe_coupon_id"),
    // The most one referred customer can ever earn a member, and the most a
    // member can earn in a calendar month, in the currency's smallest unit
    // (PRD 138); null: no caps. Changes are kept with the rate's, in
    // affiliate_group_rate_changes, which commissions read.
    caps: jsonb("caps").$type<{
      currency: string;
      perCustomer: number | null;
      perMonth: number | null;
    }>(),
    isDefault: boolean("is_default").default(false).notNull(),
    archivedAt: at("archived_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("affiliate_groups_default_key")
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
  ],
);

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
    // The group whose rate, cookie and link settings apply. Changes are kept
    // in affiliate_group_memberships.
    groupId: text("group_id")
      .notNull()
      .references(() => affiliateGroups.id),
    // bank, paypal or wise, and where to send it. Only the affiliate and
    // admins see the details.
    payoutMethod: text("payout_method").notNull(),
    payoutDetails: text("payout_details").notNull(),
    appliedAt: at("applied_at").defaultNow().notNull(),
    decidedAt: at("decided_at"),
    decidedBy: text("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // Which emails the affiliate gets: a decision on their application, a
    // commission earned, a payout recorded.
    notifyDecisions: boolean("notify_decisions").default(true).notNull(),
    notifyCommissions: boolean("notify_commissions").default(true).notNull(),
    notifyPayouts: boolean("notify_payouts").default(true).notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("affiliates_status_idx").on(t.status),
    index("affiliates_group_idx").on(t.groupId),
  ],
);

// Visits through an affiliate's link, counted per UTC day and campaign tag.
// The tag is "" for links without one, since it is part of the key.
export const affiliateVisits = pgTable(
  "affiliate_visits",
  {
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    tag: text("tag").default("").notNull(),
    visits: integer("visits").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.affiliateId, t.day, t.tag] })],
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
    // The campaign tag of the link they came through.
    tag: text("tag"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("affiliate_signups_affiliate_idx").on(t.affiliateId)],
);

// An organisation's attribution, written when it is created. Only a coupon
// code on its first paid invoice replaces it (PRD 45). The key allows one
// per organisation.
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
    // signup (the creator signed up with the link), cookie, or coupon (the
    // first paid invoice used an affiliate's code, PRD 45).
    source: text("source").notNull(),
    // The code, for a coupon attribution.
    couponId: text("coupon_id").references(() => affiliateCoupons.id, {
      onDelete: "set null",
    }),
    // The campaign tag of the link, copied onto each commission.
    tag: text("tag"),
    // Set when an admin reverses the referral over a fraud flag: its unpaid
    // commissions were reversed and its later invoices earn nothing.
    voidedAt: at("voided_at"),
    // The organisation's first paid invoice; commission months count from it.
    firstPaidAt: at("first_paid_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("affiliate_referrals_affiliate_idx").on(t.affiliateId),
    index("affiliate_referrals_coupon_idx").on(t.couponId),
    // A referred person's organisations, for the cap per customer (PRD
    // 138), read while the affiliate's lock is held.
    index("affiliate_referrals_referred_user_idx").on(t.referredUserId),
  ],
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
    // A course sale's (PRD 99, part C1) is its store order's payment intent,
    // and the order is kept; its organisation is null.
    invoiceId: text("invoice_id").notNull().unique(),
    storeOrderId: text("store_order_id").references(() => storeOrders.id, {
      onDelete: "set null",
    }),
    stripeEventId: text("stripe_event_id").notNull(),
    // The referral's campaign tag when the commission was earned.
    tag: text("tag"),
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
    // Set when a commission cap cut it (PRD 138): what it would have earned
    // without the cap, which cap (customer or month) and that cap's limit
    // then. `earned` is the commission after the cap.
    uncapped: money("uncapped"),
    cap: text("cap").$type<"customer" | "month">(),
    capLimit: money("cap_limit"),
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
    // The admin table sorts newest first by default (PRD 86).
    index("affiliate_commissions_earned_idx").on(t.earnedAt),
    // A reversed flag's course sales, by their buyer's orders (PRD 99).
    index("affiliate_commissions_store_order_idx").on(t.storeOrderId),
    // An affiliate's commissions in a month, for the monthly cap (PRD 138).
    index("affiliate_commissions_affiliate_earned_idx").on(
      t.affiliateId,
      t.earnedAt,
    ),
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

// A rate an admin set for one affiliate, kept as a history: a commission uses
// the latest change made before its invoice was paid. rate null goes back to
// the program's terms.
export const affiliateRateChanges = pgTable(
  "affiliate_rate_changes",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    rate: jsonb("rate").$type<{
      commissionPercent: number;
      commissionMonths: number | null;
    }>(),
    changedBy: text("changed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    changedAt: at("changed_at").notNull(),
  },
  (t) => [
    index("affiliate_rate_changes_affiliate_idx").on(
      t.affiliateId,
      t.changedAt,
    ),
  ],
);

// Signs of self-referral or fraud, for an admin to judge. One per affiliate,
// kind and subject (the organisation, or "affiliate" for the whole account),
// so a signal seen twice doesn't flag twice.
export const affiliateFlags = pgTable(
  "affiliate_flags",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    // email_match, same_ip or refund_rate.
    kind: text("kind").notNull(),
    subject: text("subject").notNull(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    // A course sold alone (PRD 99, part C1): the order the buyer paid, its
    // id the subject. Its organisation is null.
    storeOrderId: text("store_order_id").references(() => storeOrders.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
    // open, dismissed or reversed.
    status: text("status").default("open").notNull(),
    raisedAt: at("raised_at").notNull(),
    resolvedAt: at("resolved_at"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    unique("affiliate_flags_subject_key").on(t.affiliateId, t.kind, t.subject),
    index("affiliate_flags_status_idx").on(t.status),
    index("affiliate_flags_store_order_idx").on(t.storeOrderId),
  ],
);

// Every paid invoice of a referred organisation, whether or not it earned a
// commission, so the program's referred revenue and paying customers can be
// charted. Written by billing's invoice listener, one row per invoice.
export const affiliateReferredPayments = pgTable(
  "affiliate_referred_payments",
  {
    invoiceId: text("invoice_id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    tag: text("tag"),
    currency: text("currency").notNull(),
    amountPaid: money("amount_paid").notNull(),
    // amountPaid less tax.
    base: money("base").notNull(),
    paidAt: at("paid_at").notNull(),
  },
  (t) => [
    index("affiliate_referred_payments_paid_idx").on(t.paidAt),
    index("affiliate_referred_payments_affiliate_idx").on(
      t.affiliateId,
      t.paidAt,
    ),
  ],
);

// A group's rate and caps over time: a commission uses the latest change
// made before its invoice was paid. rate null means the program's terms;
// caps null means none (PRD 138). Each change records both as they stand.
export const affiliateGroupRateChanges = pgTable(
  "affiliate_group_rate_changes",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => affiliateGroups.id),
    rate: jsonb("rate").$type<{
      commissionPercent: number;
      commissionMonths: number | null;
    }>(),
    caps: jsonb("caps").$type<{
      currency: string;
      perCustomer: number | null;
      perMonth: number | null;
    }>(),
    changedBy: text("changed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    changedAt: at("changed_at").notNull(),
  },
  (t) => [
    index("affiliate_group_rate_changes_group_idx").on(t.groupId, t.changedAt),
  ],
);

// Which group an affiliate was in over time. An affiliate with no row before
// an invoice was in the default group.
export const affiliateGroupMemberships = pgTable(
  "affiliate_group_memberships",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => affiliateGroups.id),
    changedBy: text("changed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    changedAt: at("changed_at").notNull(),
  },
  (t) => [
    index("affiliate_group_memberships_affiliate_idx").on(
      t.affiliateId,
      t.changedAt,
    ),
  ],
);

// Short links: /r/<key> lands on `destination`, a path on the site, and
// counts under the key as the campaign tag. Keys are unique across links and
// affiliate codes, and a deleted link keeps its key so it can't be reused.
export const affiliateLinks = pgTable(
  "affiliate_links",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    key: text("key").notNull().unique(),
    destination: text("destination").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
    deletedAt: at("deleted_at"),
  },
  (t) => [index("affiliate_links_affiliate_idx").on(t.affiliateId)],
);

// An invitation to join a group, sent to one email address. Applying with
// the token, signed in with that address, approves the person at once.
export const affiliateInvites = pgTable(
  "affiliate_invites",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    email: text("email").notNull(),
    groupId: text("group_id")
      .notNull()
      .references(() => affiliateGroups.id),
    invitedBy: text("invited_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    expiresAt: at("expires_at").notNull(),
    acceptedAt: at("accepted_at"),
    affiliateId: text("affiliate_id").references(() => affiliates.id, {
      onDelete: "set null",
    }),
    revokedAt: at("revoked_at"),
  },
  (t) => [index("affiliate_invites_email_idx").on(t.email)],
);

// Coupon codes (PRD 45): a Stripe promotion code on the affiliate's group's
// coupon. Paying an invoice with one attributes the organisation to the
// affiliate. Codes are never deleted, so a code can't pass to someone else.
export const affiliateCoupons = pgTable(
  "affiliate_coupons",
  {
    id: text("id").primaryKey(),
    affiliateId: text("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    // Upper case.
    code: text("code").notNull().unique(),
    stripePromotionCodeId: text("stripe_promotion_code_id").notNull().unique(),
    stripeCouponId: text("stripe_coupon_id").notNull(),
    // The group's discount when the code was made.
    discount: jsonb("discount")
      .$type<{ percentOff: number; months: number | null }>()
      .notNull(),
    active: boolean("active").default(true).notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    deactivatedAt: at("deactivated_at"),
  },
  (t) => [index("affiliate_coupons_affiliate_idx").on(t.affiliateId)],
);
