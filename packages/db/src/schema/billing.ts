import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// One Stripe customer per organisation, created on its first checkout.
export const billingCustomers = pgTable("billing_customers", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id").notNull().unique(),
  provider: text("provider").default("stripe").notNull(),
  providerCustomerId: text("provider_customer_id"),
  createdAt: at("created_at").defaultNow().notNull(),
});

// B2B legal entity & VAT/GST tax profile per organisation (PRD 168, Part B).
// Kept separate from `billing_customers` so workspace managers can save their
// legal name, VAT/GST ID and billing address before their first Stripe checkout.
export const billingTaxProfiles = pgTable("billing_tax_profiles", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  legalName: text("legal_name"),
  taxId: text("tax_id"),
  // "eu_vat" | "gb_vat" | "us_ein" | "au_abn" | "ca_gst_hst" | "other"
  taxIdType: text("tax_id_type"),
  // Two-letter ISO 3166-1 alpha-2 country code (e.g. "GB", "DE", "US").
  billingCountry: text("billing_country"),
  billingAddress: text("billing_address"),
  updatedAt: at("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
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
    provider: text("provider").default("stripe").notNull(),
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
    // The plan price as the event carried it (PRD 125): how often it bills
    // ("month", "year", or Stripe's "week" or "day"), every how many, and
    // its amount for each unit, in minor units of its currency. Null on a
    // row no event has written since they were added.
    priceInterval: text("price_interval"),
    priceIntervalCount: integer("price_interval_count"),
    priceAmount: integer("price_amount"),
    priceCurrency: text("price_currency"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    cancelAt: at("cancel_at"),
    canceledAt: at("canceled_at"),
    endedAt: at("ended_at"),
    cancellationReason: text("cancellation_reason"),
    // The reason the subscriber picked when cancelling in Stripe's portal
    // (PRD 127): Stripe's `cancellation_details.feedback`, such as
    // too_expensive. Their typed comment isn't kept.
    cancellationFeedback: text("cancellation_feedback"),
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

// Each change to what a subscription is worth (PRD 127), for MRR by month:
// its status, plan, price and quantity before and after a Stripe event that
// changed any of them. Only the webhook writes it, in the transaction that
// writes `subscriptions`, once per event. The before state is null on the
// first event this site hears of a subscription. No foreign keys, so a
// deleted organisation's history still counts. The reader takes them all,
// oldest first, so that's what the index is on.
export const subscriptionChanges = pgTable(
  "subscription_changes",
  {
    // The Stripe event that made the change.
    eventId: text("event_id").primaryKey(),
    subscriptionId: text("subscription_id").notNull(),
    organizationId: text("organization_id").notNull(),
    // The event's creation time, and when the subscription was first seen
    // here (its row's created_at).
    at: at("at").notNull(),
    startedAt: at("started_at").notNull(),
    previousStatus: text("previous_status"),
    previousPlan: text("previous_plan"),
    previousAmount: integer("previous_amount"),
    previousInterval: text("previous_interval"),
    previousIntervalCount: integer("previous_interval_count"),
    previousQuantity: integer("previous_quantity"),
    previousCurrency: text("previous_currency"),
    // The overwritten row's own dates, so a subscription older than this
    // record keeps the past its row told: when it ended, when Stripe had
    // last spoken of it, its failed payment and its period's end.
    previousEndedAt: at("previous_ended_at"),
    previousEventAt: at("previous_event_at"),
    previousPaymentFailedAt: at("previous_payment_failed_at"),
    previousPeriodEnd: at("previous_period_end"),
    status: text("status").notNull(),
    plan: text("plan"),
    // The plan price's unit amount in minor units, how often it bills and
    // for how many, as on `subscriptions`.
    amount: integer("amount"),
    interval: text("interval"),
    intervalCount: integer("interval_count"),
    quantity: integer("quantity"),
    currency: text("currency"),
    // Orders two events Stripe made in the same second.
    recordedAt: at("recorded_at").default(sql`clock_timestamp()`).notNull(),
  },
  (t) => [index("subscription_changes_at_idx").on(t.at, t.recordedAt)],
);

// The yearly price offered to a monthly subscription before one of its
// renewals (PRD 125): made by the hourly sweep, at most once in
// yearlyOfferGapDays, shown in Billing until the renewal or until it's
// dismissed, and emailed to the owners once when email is set up. Not
// subscription state: only the webhook writes that.
export const billingYearlyOffers = pgTable(
  "billing_yearly_offers",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // The renewal it's for: the period end when it was made.
    renewsAt: at("renews_at").notNull(),
    madeAt: at("made_at").defaultNow().notNull(),
    emailedAt: at("emailed_at"),
    dismissedAt: at("dismissed_at"),
    dismissedBy: text("dismissed_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("billing_yearly_offers_renewal_idx").on(
      t.subscriptionId,
      t.renewsAt,
    ),
    index("billing_yearly_offers_org_idx").on(t.organizationId),
  ],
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
    // What granted it, one grant each and never neither: a store order
    // line, or a gift (PRD 121) its recipient redeemed.
    orderId: text("order_id"),
    orderItemId: text("order_item_id").unique(),
    giftId: text("gift_id")
      .unique()
      .references(() => gifts.id, { onDelete: "cascade" }),
    revokedAt: at("revoked_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("plan_grants_org_idx").on(t.organizationId, t.endsAt),
    check("plan_grants_ends_after_start", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "plan_grants_has_source",
      sql`${t.orderItemId} is not null or ${t.giftId} is not null`,
    ),
  ],
);

// Gift memberships (PRD 121): a prepaid term of a plan, bought once in
// Stripe Checkout by the giver and redeemed from a link by the recipient,
// which grants it to a workspace (plan_grants.gift_id). Only Stripe's
// webhook moves `status` (pending → paid, failed, expired → refunded).
export const gifts = pgTable(
  "gifts",
  {
    id: text("id").primaryKey(),
    plan: text("plan").notNull(),
    months: integer("months").notNull(),
    status: text("status").notNull().default("pending"),
    // What Stripe charged, from the paid session.
    amount: integer("amount"),
    currency: text("currency"),
    buyerUserId: text("buyer_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // The address Stripe took the payment from.
    buyerEmail: text("buyer_email"),
    fromName: text("from_name").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    recipientName: text("recipient_name"),
    message: text("message"),
    // When the recipient is emailed: once paid and this has passed.
    sendAt: at("send_at").notNull(),
    sentAt: at("sent_at"),
    sendAttempts: integer("send_attempts").notNull().default(0),
    nextSendAt: at("next_send_at"),
    checkoutSessionId: text("checkout_session_id").unique(),
    paymentIntentId: text("payment_intent_id"),
    paidAt: at("paid_at"),
    refundedAt: at("refunded_at"),
    redeemedAt: at("redeemed_at"),
    redeemedBy: text("redeemed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    // When the recipient was invited to subscribe, near its end.
    remindedAt: at("reminded_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("gifts_buyer_idx").on(t.buyerUserId, t.createdAt),
    index("gifts_payment_idx").on(t.paymentIntentId),
    index("gifts_due_idx").on(t.status, t.sentAt, t.sendAt),
    check("gifts_months", sql`${t.months} in (1, 3, 6, 12)`),
  ],
);

// Usage-based billing (PRD 70). Each recording an organisation makes on a
// meter, once per idempotency key, and the outbox that reports it to
// Stripe as a meter event: `pending` until Stripe accepts it (`reported`),
// `local` when there was nothing to report it to (billing off, no Stripe
// customer), `failed` when it grew too old for Stripe to take.
export const usageEvents = pgTable(
  "usage_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    meter: text("meter").notNull(),
    // bigint: a meter of tokens passes int's 2.1 billion in a period.
    quantity: bigint("quantity", { mode: "number" }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    occurredAt: at("occurred_at").defaultNow().notNull(),
    state: text("state").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    // When the reporter may next try it; a claim holds it a few minutes.
    nextAttemptAt: at("next_attempt_at").defaultNow().notNull(),
    reportedAt: at("reported_at"),
    lastError: text("last_error"),
  },
  (t) => [
    uniqueIndex("usage_events_key_idx").on(
      t.organizationId,
      t.meter,
      t.idempotencyKey,
    ),
    index("usage_events_outbox_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.state} = 'pending'`),
    index("usage_events_occurred_idx").on(t.occurredAt),
    check("usage_events_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

// What an organisation has used of a meter in one billing period: the
// running total the cap is checked against, under the row's lock.
export const usagePeriods = pgTable(
  "usage_periods",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    meter: text("meter").notNull(),
    periodStart: at("period_start").notNull(),
    periodEnd: at("period_end").notNull(),
    used: bigint("used", { mode: "number" }).notNull().default(0),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.meter, t.periodStart] })],
);

// The 80% and 100% warnings an organisation's owners had for a meter in a
// period, so each goes once. The reporter emails the owners and stamps
// `notified_at`, off the request path.
export const usageAlerts = pgTable(
  "usage_alerts",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    meter: text("meter").notNull(),
    periodStart: at("period_start").notNull(),
    // warning or exhausted (usageLevels in packages/contracts).
    level: text("level").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    notifiedAt: at("notified_at"),
  },
  (t) => [
    primaryKey({
      columns: [t.organizationId, t.meter, t.periodStart, t.level],
    }),
    // The reporter's sweep for warnings not yet emailed, every minute.
    index("usage_alerts_unsent_idx")
      .on(t.createdAt)
      .where(sql`${t.notifiedAt} is null`),
  ],
);

// Subscriptions that already bill in this Stripe account, from before the
// site (PRD 100, part C3: a newsletter's paid subscribers imported from
// Substack, Ghost or beehiiv), waiting for their person. When an account
// with the address has a workspace to put it in, the server asks Stripe to
// name that workspace in the subscription's metadata, and the webhook that
// follows writes `subscriptions` as for any subscription: nothing here
// grants a plan. The id is Stripe's subscription id, so each is claimed
// once.
export const subscriptionClaims = pgTable(
  "subscription_claims",
  {
    id: text("id").primaryKey(),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    // Lowercased: whoever verifies this address claims it.
    email: text("email").notNull(),
    // The plan its price gave when it was recorded, for the admin's counts.
    plan: text("plan").notNull(),
    // Where it came from ("newsletter-import:substack") and that import.
    source: text("source").notNull(),
    sourceId: text("source_id"),
    // "waiting": no account with its address manages a workspace to put it
    // in yet. "requested": Stripe was asked to name one in its metadata, and
    // its webhook writes the subscription. "failed": Stripe refused or
    // couldn't be reached; asked again later. Linked is read from
    // `subscriptions`.
    state: text("state").notNull().default("waiting"),
    // The workspace and person it was asked for.
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    userId: text("user_id"),
    requestedAt: at("requested_at"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: at("next_attempt_at"),
    lastError: text("last_error"),
    createdBy: text("created_by"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("subscription_claims_email_idx").on(t.email),
    index("subscription_claims_org_idx").on(t.organizationId),
  ],
);

// Automated failed-payment dunning emails (PRD 165): three steps per failed
// invoice (Day 0, Day 3, Day 7). Created idempotently inside the Stripe
// webhook transaction on `invoice.payment_failed`, cancelled immediately on
// `invoice.paid` or when the organisation returns to Free.
export const dunningNotices = pgTable(
  "dunning_notices",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id").notNull(),
    // 1 = Day 0 immediate, 2 = Day 3 reminder, 3 = Day 7 final warning.
    step: integer("step").notNull(),
    amountDue: integer("amount_due").notNull(),
    currency: text("currency").notNull(),
    // "pending" | "sent" | "cancelled" | "failed"
    status: text("status").notNull().default("pending"),
    dueAt: at("due_at").notNull(),
    sentAt: at("sent_at"),
    cancelledAt: at("cancelled_at"),
    lastError: text("last_error"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("dunning_notices_invoice_step_uidx").on(t.invoiceId, t.step),
    index("dunning_notices_org_idx").on(t.organizationId),
    index("dunning_notices_pending_due_idx")
      .on(t.dueAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

// Cancellation exit-survey & retention outcomes (PRD 165): records why an
// organisation considered cancelling and whether they paused, stayed, or
// continued to Stripe's cancellation flow.
export const cancellationFeedback = pgTable(
  "cancellation_feedback",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    plan: text("plan").notNull(),
    // Monthly equivalent value in minor units (pence/cents) at survey time.
    monthlyValue: integer("monthly_value").notNull().default(0),
    currency: text("currency").notNull().default("gbp"),
    reason: text("reason").notNull(),
    comment: text("comment"),
    offerShown: text("offer_shown").notNull().default("none"),
    // "paused" | "kept" | "proceeded_to_cancel"
    outcome: text("outcome").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("cancellation_feedback_org_idx").on(t.organizationId, t.createdAt),
    index("cancellation_feedback_created_idx").on(t.createdAt),
  ],
);

// Cross-provider Merchant of Record webhook events (PRD 176–178): idempotent
// deduplication and audit trail for Paddle, Lemon Squeezy, Whop, and Stripe MoR.
export const paymentProviderEvents = pgTable(
  "payment_provider_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    organizationId: text("organization_id"),
    // "applied" | "ignored" | "failed"
    status: text("status").default("applied").notNull(),
    summary: text("summary").default("").notNull(),
    receivedAt: at("received_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("payment_provider_events_dedupe_uidx").on(
      t.provider,
      t.externalEventId,
    ),
    index("payment_provider_events_received_idx").on(t.receivedAt),
  ],
);
