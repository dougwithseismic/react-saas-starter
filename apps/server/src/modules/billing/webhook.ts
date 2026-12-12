import {
  entitlementsFor,
  isEntitled,
  isPerSeat,
  type PaidPlanId,
  resolvePlan,
} from "@repo/contracts";
import { and, type Database, eq, isNull, lt, lte, or, schema } from "@repo/db";
import type Stripe from "stripe";
import type { Logger } from "../../lib/logger.js";
import type {
  AnalyticsEvent,
  AnalyticsProperties,
} from "../analytics/analytics.js";
import { paywallConversion } from "../paywalls/attribution.js";
import { recordAbandonedCheckout } from "../store/recovery.js";
import {
  type PlanPrices,
  planForPrice,
  planItem,
  type UsagePrices,
} from "./config.js";
import { applyGiftRefund, applyGiftSession } from "./gifts.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  InvoiceRefunded,
  StoreChargeRefunded,
  StorePlanInvoice,
  StorePlanSubscription,
  StoreSessionEvent,
} from "./hooks.js";
import { organizationSubscriptions, type SubscriptionRow } from "./queries.js";
import { cancelInvitationsPastLimit } from "./seats.js";

export type Capture = {
  event: AnalyticsEvent;
  userId: string;
  properties: AnalyticsProperties;
};
type Context = {
  tx: BillingTransaction;
  event: Stripe.Event;
  at: Date;
  prices: PlanPrices;
  hooks: BillingHooks;
  logger: Pick<Logger, "warn">;
  // The invoice a refunded or disputed charge paid, looked up before the
  // transaction.
  refundedInvoiceId?: string | null;
  // A paid invoice's promotion codes, looked up before the transaction.
  promotionCodes?: string[];
  // The first invoice's payment of a store order that started a
  // subscription (PRD 93, part D2), looked up before the transaction.
  storePaymentIntentId?: string | null;
  // The Checkout Session of a store payment that was only authorised
  // (PRD 147, part B2b), charged or released now: looked up before the
  // transaction, since that event names only the payment.
  storeAuthorisedSession?: Stripe.Checkout.Session | null;
  // Told, after the commit, of a gift that became paid (PRD 121), so its
  // email can go when its day has come.
  giftPaid?: (giftId: string) => void;
  // Each plan's metered prices (PRD 70), and what asks Stripe, after the
  // commit, to add them to a yearly subscription that hasn't got them
  // (PRD 125): Checkout can't put a monthly price on a yearly one.
  usagePrices?: UsagePrices;
  addUsagePrices?: (subscriptionId: string, priceIds: string[]) => void;
  // The server's clock, for a row kept when it's written (PRD 151).
  now?: () => Date;
  captures: Capture[];
  afterCommit: Array<() => void>;
  hookContext: BillingHookContext;
};

const idOf = (value: string | { id: string } | null | undefined) =>
  value == null ? null : typeof value === "string" ? value : value.id;
const date = (seconds: number | null | undefined) =>
  seconds == null ? null : new Date(seconds * 1000);
// Events with no signed-in person behind them are counted against the user
// who started checkout, kept in the subscription's metadata.
const actor = (organizationId: string, metadata?: Stripe.Metadata | null) =>
  metadata?.userId ?? `organization:${organizationId}`;

// Applies one verified Stripe event. The event id is recorded in the same
// transaction as its effects, so a redelivered event changes nothing. If
// anything throws, nothing is recorded and Stripe retries the delivery.
export async function applyStripeEvent(
  db: Database,
  event: Stripe.Event,
  options: Pick<
    Context,
    | "prices"
    | "hooks"
    | "logger"
    | "refundedInvoiceId"
    | "promotionCodes"
    | "storePaymentIntentId"
    | "storeAuthorisedSession"
    | "giftPaid"
    | "usagePrices"
    | "addUsagePrices"
    | "now"
  >,
): Promise<{
  applied: boolean;
  captures: Capture[];
  afterCommit: Array<() => void>;
}> {
  const at = new Date(event.created * 1000);
  return db.transaction(async (tx) => {
    const [recorded] = await tx
      .insert(schema.billingEvents)
      .values({ id: event.id, type: event.type, stripeCreatedAt: at })
      .onConflictDoNothing()
      .returning({ id: schema.billingEvents.id });
    if (!recorded) return { applied: false, captures: [], afterCommit: [] };
    const afterCommit: Array<() => void> = [];
    const context: Context = {
      tx,
      event,
      at,
      ...options,
      captures: [],
      afterCommit,
      hookContext: { afterCommit: (task) => afterCommit.push(task) },
    };
    // A gift's Checkout Session (PRD 121) is only a gift's.
    if (
      event.type.startsWith("checkout.session.") &&
      (await giftSession(
        context,
        event as Stripe.Event & {
          data: { object: Stripe.Checkout.Session };
        },
      ))
    )
      return { applied: true, captures: context.captures, afterCommit };
    switch (event.type) {
      case "checkout.session.completed":
        if (await creditTopUpSession(context, event.data.object)) break;
        // A store bundle that starts a subscription (PRD 93, part D2) is
        // both: its order is paid, and the workspace has subscribed.
        // A store payment plan (PRD 126) is the store's alone.
        if (
          (await storeSession(context, "completed", event.data.object)) !==
            "payment" &&
          !planOrderOf(event.data.object.metadata)
        )
          await checkoutCompleted(context, event.data.object);
        break;
      case "checkout.session.async_payment_succeeded":
        if (await creditTopUpSession(context, event.data.object)) break;
        await storeSession(
          context,
          "async_payment_succeeded",
          event.data.object,
        );
        break;
      case "checkout.session.async_payment_failed":
        await storeSession(context, "async_payment_failed", event.data.object);
        break;
      case "checkout.session.expired":
        // Marked expired, a store checkout's buyer may be asked back (PRD 151).
        if (await storeSession(context, "expired", event.data.object))
          await recordAbandonedCheckout(
            context.tx,
            event.data.object,
            context.now?.() ?? new Date(),
          );
        break;
      // A store payment that was only authorised (PRD 147, part B2b: a
      // ticket that needs the host's yes), charged or released: its order
      // is paid, or fails, as a payment that settled later would.
      case "payment_intent.succeeded":
      case "payment_intent.canceled":
        if (context.storeAuthorisedSession)
          await storeSession(
            context,
            event.type === "payment_intent.succeeded"
              ? "async_payment_succeeded"
              : "async_payment_failed",
            context.storeAuthorisedSession,
          );
        break;
      case "customer.subscription.created": {
        if (await storePlanSubscription(context, "created", event.data.object))
          break;
        const synced = await syncSubscription(context, event.data.object);
        // Started from a paywall's checkout (PRD 94): counted once, when
        // it starts (active or trialing), here or as an incomplete one
        // is first paid for below.
        const converted =
          synced && paywallConversion(event.data.object, context.prices);
        if (converted) context.captures.push(converted);
        break;
      }
      case "customer.subscription.updated": {
        if (await storePlanSubscription(context, "updated", event.data.object))
          break;
        const synced = await syncSubscription(context, event.data.object);
        const converted =
          synced &&
          event.data.previous_attributes?.status === "incomplete" &&
          paywallConversion(event.data.object, context.prices);
        if (converted) context.captures.push(converted);
        break;
      }
      case "customer.subscription.deleted": {
        if (await storePlanSubscription(context, "deleted", event.data.object))
          break;
        const synced = await syncSubscription(context, event.data.object);
        if (synced)
          context.captures.push({
            event: "billing.cancelled",
            userId: actor(synced.organizationId, event.data.object.metadata),
            properties: {
              organizationId: synced.organizationId,
              ...(synced.plan ? { plan: synced.plan } : {}),
            },
          });
        break;
      }
      case "invoice.paid":
        if (!(await storePlanInvoice(context, "paid", event.data.object)))
          await invoicePaid(context, event.data.object);
        break;
      case "invoice.payment_failed":
        if (!(await storePlanInvoice(context, "failed", event.data.object)))
          await paymentFailed(context, event.data.object);
        break;
      case "charge.refunded":
        await chargeRefunded(context, event.data.object);
        break;
      case "charge.dispute.closed":
        await disputeClosed(context, event.data.object);
        break;
    }
    return { applied: true, captures: context.captures, afterCommit };
  });
}

// Finds the organisation for a Stripe customer. Checkout creates the link
// first; the organisation id in metadata is the fallback for subscriptions
// made elsewhere, such as the Stripe dashboard.
async function organizationFor(
  context: Context,
  customerId: string | null,
  hint: string | null | undefined,
) {
  if (customerId) {
    const [customer] = await context.tx
      .select({ organizationId: schema.billingCustomers.organizationId })
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.stripeCustomerId, customerId))
      .limit(1);
    if (customer) return customer.organizationId;
  }
  if (hint && customerId) {
    const [organization] = await context.tx
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.id, hint))
      .limit(1);
    if (organization) {
      await context.tx
        .insert(schema.billingCustomers)
        .values({
          organizationId: organization.id,
          stripeCustomerId: customerId,
        })
        .onConflictDoNothing();
      return organization.id;
    }
  }
  context.logger.warn(
    { eventId: context.event.id, eventType: context.event.type },
    "Stripe event for an unknown organisation was skipped",
  );
  return null;
}

// A prepaid credit top-up pack checkout session (PRD 169): fulfilled once
// Stripe confirms payment (`payment_status === "paid"`). True when it was one.
async function creditTopUpSession(
  context: Context,
  session: Stripe.Checkout.Session,
) {
  if (session.metadata?.kind !== "credit_topup") return false;
  if (session.payment_status !== "paid") return true;
  for (const listener of context.hooks.creditTopUpSession ?? [])
    await listener(
      { eventId: context.event.id, session, at: context.at },
      context.tx,
      context.hookContext,
    );
  return true;
}

// A store order's session (PRD 93), told apart from a plan's checkout by
// the order named in its metadata: in payment mode, or in subscription
// mode for a bundle that starts its plan's subscription (part D2). Its
// mode when it was one, else false.
async function storeSession(
  context: Context,
  kind: StoreSessionEvent["kind"],
  session: Stripe.Checkout.Session,
) {
  if (
    (session.mode !== "payment" && session.mode !== "subscription") ||
    !session.metadata?.storeOrderId
  )
    return false;
  const paymentIntentId =
    idOf(session.payment_intent) ?? context.storePaymentIntentId ?? null;
  for (const listener of context.hooks.storeSession ?? [])
    await listener(
      {
        eventId: context.event.id,
        kind,
        session,
        at: context.at,
        paymentIntentId,
      },
      context.tx,
      context.hookContext,
    );
  return session.mode;
}

// A gift's session: paid, failed or expired. True when it was a gift's.
async function giftSession(
  context: Context,
  event: Stripe.Event & { data: { object: Stripe.Checkout.Session } },
) {
  const kind = event.type.slice("checkout.session.".length);
  if (
    kind !== "completed" &&
    kind !== "async_payment_succeeded" &&
    kind !== "async_payment_failed" &&
    kind !== "expired"
  )
    return false;
  const paid = await applyGiftSession(
    context.tx,
    kind,
    event.data.object,
    context.at,
  );
  if (paid === false) return false;
  if (paid) {
    const session = event.data.object;
    context.captures.push({
      event: "gift.purchased",
      userId: session.metadata?.buyerUserId ?? `gift:${paid}`,
      properties: {
        ...(session.metadata?.plan ? { plan: session.metadata.plan } : {}),
        ...(typeof session.amount_total === "number"
          ? { amount: session.amount_total }
          : {}),
        ...(session.currency ? { currency: session.currency } : {}),
      },
    });
  }
  const told = context.giftPaid;
  if (paid && told) context.afterCommit.push(() => told(paid));
  return true;
}

// A store payment plan's order (PRD 126), from its subscription's metadata:
// its events go to the store's listeners, never billing's organisation
// paths (its customer is the buyer's own, no workspace's).
export const planOrderOf = (metadata: Stripe.Metadata | null | undefined) =>
  metadata?.storeInstalments && metadata.storeOrderId
    ? metadata.storeOrderId
    : null;

// A plan's subscription changed or ended. True when it was a plan's.
async function storePlanSubscription(
  context: Context,
  kind: StorePlanSubscription["kind"],
  subscription: Stripe.Subscription,
) {
  const orderId = planOrderOf(subscription.metadata);
  if (!orderId) return false;
  for (const listener of context.hooks.storePlanSubscription ?? [])
    await listener(
      {
        eventId: context.event.id,
        kind,
        subscriptionId: subscription.id,
        orderId,
        status: subscription.status,
        at: context.at,
      },
      context.tx,
      context.hookContext,
    );
  return true;
}

// One of a plan's invoices was paid or failed. True when it was a plan's.
async function storePlanInvoice(
  context: Context,
  kind: StorePlanInvoice["kind"],
  invoice: Stripe.Invoice,
) {
  const orderId = planOrderOf(invoice.parent?.subscription_details?.metadata);
  if (!orderId) return false;
  if (!invoice.id) return true;
  // Before API version 2025-03-31 the invoice named its payment.
  const legacy = invoice as unknown as {
    payment_intent?: string | { id: string } | null;
  };
  const paid = kind === "paid";
  for (const listener of context.hooks.storePlanInvoice ?? [])
    await listener(
      {
        eventId: context.event.id,
        kind,
        invoiceId: invoice.id,
        orderId,
        subscriptionId: invoiceSubscriptionId(invoice),
        paymentIntentId: paid
          ? (context.storePaymentIntentId ?? idOf(legacy.payment_intent))
          : null,
        amount: paid ? invoice.amount_paid : invoice.amount_due,
        subtotal: invoice.subtotal,
        tax: paid ? invoiceTax(invoice) : 0,
        currency: invoice.currency,
        billingReason: invoice.billing_reason ?? null,
        nextAttemptAt: date(invoice.next_payment_attempt),
        hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
        at: paid
          ? (date(invoice.status_transitions?.paid_at) ?? context.at)
          : context.at,
      },
      context.tx,
      context.hookContext,
    );
  return true;
}

async function storeRefunded(
  context: Context,
  refund: Omit<StoreChargeRefunded, "eventId" | "refundedAt">,
) {
  for (const listener of context.hooks.storeRefunded ?? [])
    await listener(
      { ...refund, eventId: context.event.id, refundedAt: context.at },
      context.tx,
      context.hookContext,
    );
}

async function checkoutCompleted(
  context: Context,
  session: Stripe.Checkout.Session,
) {
  if (session.mode !== "subscription") return;
  const organizationId = await organizationFor(
    context,
    idOf(session.customer),
    session.client_reference_id ?? session.metadata?.organizationId,
  );
  if (!organizationId) return;
  const plan = session.metadata?.plan;
  context.captures.push({
    event: "billing.subscribed",
    userId: actor(organizationId, session.metadata),
    properties: { organizationId, ...(plan ? { plan } : {}) },
  });
}

// An organisation's plan, and its confirmed seats on a per-seat plan.
function planState(current: SubscriptionRow | null) {
  const plan = resolvePlan(current);
  return { plan, seats: isPerSeat(plan) ? (current?.quantity ?? null) : null };
}

async function syncSubscription(
  context: Context,
  subscription: Stripe.Subscription,
) {
  const customerId = idOf(subscription.customer);
  const organizationId = await organizationFor(
    context,
    customerId,
    subscription.metadata?.organizationId,
  );
  if (!organizationId || !customerId) return null;
  const item = planItem(context.prices, subscription.items?.data ?? []);
  const priceId = item?.price?.id ?? null;
  // The plan before this event, to see what changed.
  const earlier = await organizationSubscriptions(context.tx, organizationId);
  const before = planState(earlier.current);
  const plan = planForPrice(context.prices, priceId);
  // A subscription moved from elsewhere (PRD 100, part C3) arrives through
  // the event its claim caused: new here, and named in its metadata.
  const moved =
    Boolean(subscription.metadata?.movedFrom) &&
    !earlier.rows.some((row) => row.id === subscription.id);
  if (priceId && !plan)
    context.logger.warn(
      { eventId: context.event.id, priceId },
      "Subscription price is not in the plan configuration; the organisation gets Free",
    );
  // Before API version 2025-03-31 the period sat on the subscription itself.
  const legacy = subscription as unknown as {
    current_period_start?: number;
    current_period_end?: number;
  };
  const values = {
    organizationId,
    stripeCustomerId: customerId,
    stripePriceId: priceId,
    plan,
    status: subscription.status,
    // The plan's item and its quantity: the seats Stripe confirms on a
    // per-seat price (PRD 63).
    stripeItemId: item?.id ?? null,
    quantity: item?.quantity ?? null,
    // How often and for how much the plan price bills (PRD 125).
    priceInterval: item?.price?.recurring?.interval ?? null,
    priceIntervalCount: item?.price?.recurring?.interval_count ?? null,
    priceAmount: item?.price?.unit_amount ?? null,
    priceCurrency: item?.price?.currency ?? null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    cancelAt: date(subscription.cancel_at),
    canceledAt: date(subscription.canceled_at),
    endedAt: date(subscription.ended_at),
    cancellationReason: subscription.cancellation_details?.reason ?? null,
    // The reason picked in the portal's cancel form (PRD 127).
    cancellationFeedback: subscription.cancellation_details?.feedback ?? null,
    trialStart: date(subscription.trial_start),
    trialEnd: date(subscription.trial_end),
    currentPeriodStart: date(
      item?.current_period_start ?? legacy.current_period_start,
    ),
    currentPeriodEnd: date(
      item?.current_period_end ?? legacy.current_period_end,
    ),
    // Started by a store bundle (PRD 93, part D2): no trial was used.
    storeOrderId: subscription.metadata?.storeOrderId ?? null,
    stripeEventAt: context.at,
  };
  // The row this event overwrites, locked, so the change kept for MRR
  // (PRD 127) is from exactly what was there.
  const [overwritten] = await context.tx
    .select()
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.id, subscription.id))
    .for("update");
  const [row] = await context.tx
    .insert(schema.subscriptions)
    .values({ id: subscription.id, ...values })
    .onConflictDoUpdate({
      target: schema.subscriptions.id,
      set: values,
      setWhere: lte(schema.subscriptions.stripeEventAt, context.at),
    })
    .returning({ id: schema.subscriptions.id });
  if (!row) return null; // A newer event already applied.
  await recordChange(context, subscription.id, overwritten ?? null, values);
  addYearlyUsagePrices(context, subscription, item?.price, plan);
  // A smaller plan (a downgrade or a cancellation) cancels the open
  // invitations it has no seat for, newest first.
  const after = planState(
    (await organizationSubscriptions(context.tx, organizationId)).current,
  );
  const limit = entitlementsFor(after.plan).seats;
  const previousLimit = entitlementsFor(before.plan).seats;
  if (limit !== null && (previousLimit === null || limit < previousLimit))
    await cancelInvitationsPastLimit(context.tx, organizationId, limit);
  if (before.plan !== after.plan || before.seats !== after.seats)
    for (const listener of context.hooks.planChanged ?? [])
      await listener(
        {
          eventId: context.event.id,
          organizationId,
          from: before,
          to: after,
          ...(moved ? { moved } : {}),
        },
        context.tx,
        context.hookContext,
      );
  return { organizationId, plan };
}

// What a subscription is worth, for MRR (PRD 127): the fields Analytics →
// Revenue counts from.
type Worth = Pick<
  SubscriptionRow,
  | "status"
  | "plan"
  | "priceAmount"
  | "priceInterval"
  | "priceIntervalCount"
  | "quantity"
  | "priceCurrency"
>;
const worthFields = [
  "status",
  "plan",
  "priceAmount",
  "priceInterval",
  "priceIntervalCount",
  "quantity",
  "priceCurrency",
] as const satisfies ReadonlyArray<keyof Worth>;

// Keeps the change an event made to a subscription's status, plan, price or
// quantity, with what it was before (and the overwritten row's own dates,
// which say when an older subscription stopped), so MRR's history survives
// the row being overwritten. One row per event (the event id is its key), written
// with the subscription in the webhook's transaction. In a savepoint that
// never throws, like the invoice listeners: a report's history must not
// fail the event that gives a customer their plan.
async function recordChange(
  context: Context,
  subscriptionId: string,
  before: SubscriptionRow | null,
  after: Worth & { organizationId: string },
) {
  if (before && worthFields.every((field) => before[field] === after[field]))
    return;
  try {
    await context.tx.transaction(async (savepoint) => {
      await savepoint
        .insert(schema.subscriptionChanges)
        .values({
          eventId: context.event.id,
          subscriptionId,
          organizationId: after.organizationId,
          at: context.at,
          startedAt: before?.createdAt ?? context.at,
          previousStatus: before?.status ?? null,
          previousPlan: before?.plan ?? null,
          previousAmount: before?.priceAmount ?? null,
          previousInterval: before?.priceInterval ?? null,
          previousIntervalCount: before?.priceIntervalCount ?? null,
          previousQuantity: before?.quantity ?? null,
          previousCurrency: before?.priceCurrency ?? null,
          previousEndedAt: before?.endedAt ?? null,
          previousEventAt: before?.stripeEventAt ?? null,
          previousPaymentFailedAt: before?.paymentFailedAt ?? null,
          previousPeriodEnd: before?.currentPeriodEnd ?? null,
          status: after.status,
          plan: after.plan,
          amount: after.priceAmount,
          interval: after.priceInterval,
          intervalCount: after.priceIntervalCount,
          quantity: after.quantity,
          currency: after.priceCurrency,
        })
        .onConflictDoNothing({ target: schema.subscriptionChanges.eventId });
    });
  } catch (error) {
    context.logger.warn(
      {
        eventId: context.event.id,
        subscriptionId,
        errorName: error instanceof Error ? error.name : "Error",
      },
      "Recording a subscription's change for revenue failed",
    );
  }
}

// A yearly subscription on a plan with metered prices (PRD 125) gets them
// from Stripe after the commit: Checkout can't mix a monthly price into a
// yearly subscription, so it starts without them. Asked again on its next
// event until they're there.
function addYearlyUsagePrices(
  context: Context,
  subscription: Stripe.Subscription,
  price: Stripe.Price | null | undefined,
  plan: PaidPlanId | null,
) {
  const wanted = plan ? (context.usagePrices?.[plan] ?? []) : [];
  const add = context.addUsagePrices;
  if (!add || wanted.length === 0) return;
  if (price?.recurring?.interval !== "year") return;
  if (!isEntitled(subscription.status)) return;
  const has = new Set(
    (subscription.items?.data ?? []).map((entry) => entry.price?.id),
  );
  const missing = wanted.filter((id) => !has.has(id));
  if (missing.length > 0)
    context.afterCommit.push(() => add(subscription.id, missing));
}

function invoiceSubscriptionId(invoice: Stripe.Invoice) {
  const legacy = invoice as unknown as {
    subscription?: string | { id: string } | null;
  };
  return (
    idOf(invoice.parent?.subscription_details?.subscription) ??
    idOf(legacy.subscription)
  );
}

// The tax inside the amount paid. When the customer's credit balance covered
// part of the invoice, the tax is scaled to the part they paid.
export function invoiceTax(invoice: Stripe.Invoice) {
  // Before API version 2025-03-31 taxes were listed in total_tax_amounts.
  const legacy = invoice as unknown as {
    total_tax_amounts?: { amount: number }[] | null;
  };
  const taxes = (invoice.total_taxes ?? legacy.total_tax_amounts ?? []).reduce(
    (sum, tax) => sum + tax.amount,
    0,
  );
  if (taxes <= 0 || invoice.total <= 0) return 0;
  const paid = Math.min(invoice.amount_paid, invoice.total);
  return Math.round((taxes * paid) / invoice.total);
}

// A line's own amount net of its discounts and of tax included in it.
function lineNet(line: Stripe.InvoiceLineItem) {
  const discounts = (line.discount_amounts ?? []).reduce(
    (sum, each) => sum + each.amount,
    0,
  );
  const included = (line.taxes ?? []).reduce(
    (sum, tax) => sum + (tax.tax_behavior === "inclusive" ? tax.amount : 0),
    0,
  );
  return Math.max(0, line.amount - discounts - included);
}

// The part of a subscription's first invoice, net of tax, that a store
// bundle's one-time price paid (PRD 93, part D2). Split by the invoice's
// own lines: the plan's (a subscription item's) against the one-time ones,
// each net of its discounts and included tax, so prices with and without
// tax in them split fairly. When the lines aren't all there, the bundle's
// share of the subtotal its subscription's metadata names.
export function storeOneTimeOf(invoice: Stripe.Invoice, net: number) {
  const metadata = invoice.parent?.subscription_details?.metadata;
  const oneTime = Number(metadata?.storeOneTime ?? 0);
  if (
    !metadata?.storeOrderId ||
    invoice.billing_reason !== "subscription_create" ||
    !(oneTime > 0) ||
    net <= 0
  )
    return 0;
  const lines = invoice.lines?.data ?? [];
  if (lines.length && !invoice.lines.has_more) {
    let plan = 0;
    let once = 0;
    for (const line of lines)
      if (line.parent?.type === "subscription_item_details")
        plan += lineNet(line);
      else once += lineNet(line);
    if (plan + once <= 0) return 0;
    return Math.min(net, Math.round((net * once) / (plan + once)));
  }
  if (invoice.subtotal <= 0) return 0;
  const share = Math.min(oneTime, invoice.subtotal) / invoice.subtotal;
  return Math.min(net, Math.round(net * share));
}

async function invoicePaid(context: Context, invoice: Stripe.Invoice) {
  const customerId = idOf(invoice.customer);
  const metadata = invoice.parent?.subscription_details?.metadata;
  const organizationId = await organizationFor(
    context,
    customerId,
    metadata?.organizationId,
  );
  if (!organizationId || !customerId || !invoice.id) return;
  const subscriptionId = invoiceSubscriptionId(invoice);
  let plan: string | null = null;
  if (subscriptionId) {
    await context.tx
      .update(schema.subscriptions)
      .set({ paymentFailedAt: null })
      .where(
        and(
          eq(schema.subscriptions.id, subscriptionId),
          lte(schema.subscriptions.paymentFailedAt, context.at),
        ),
      );
    const [row] = await context.tx
      .select({ plan: schema.subscriptions.plan })
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subscriptionId))
      .limit(1);
    plan = row?.plan ?? null;
  }
  const tax = invoiceTax(invoice);
  const storeOneTime = storeOneTimeOf(invoice, invoice.amount_paid - tax);
  const paid = {
    eventId: context.event.id,
    invoiceId: invoice.id,
    organizationId,
    stripeCustomerId: customerId,
    subscriptionId,
    plan,
    amountPaid: invoice.amount_paid,
    tax,
    currency: invoice.currency,
    billingReason: invoice.billing_reason ?? null,
    paidAt: date(invoice.status_transitions?.paid_at) ?? context.at,
    promotionCodes: context.promotionCodes ?? [],
    ...(storeOneTime > 0 ? { storeOneTime } : {}),
  };
  for (const listener of context.hooks.invoicePaid ?? [])
    await listener(paid, context.tx, context.hookContext);
}

// The organisation a customer belongs to, if it still exists. Unlike
// organizationFor it makes no link and logs nothing, because a refund can
// come after the organisation was deleted.
async function knownOrganization(context: Context, customerId: string | null) {
  if (!customerId) return null;
  const [customer] = await context.tx
    .select({ organizationId: schema.billingCustomers.organizationId })
    .from(schema.billingCustomers)
    .where(eq(schema.billingCustomers.stripeCustomerId, customerId))
    .limit(1);
  return customer?.organizationId ?? null;
}

async function invoiceRefunded(
  context: Context,
  refund: Omit<InvoiceRefunded, "eventId" | "refundedAt">,
) {
  for (const listener of context.hooks.invoiceRefunded ?? [])
    await listener(
      { ...refund, eventId: context.event.id, refundedAt: context.at },
      context.tx,
      context.hookContext,
    );
}

// A refund on a charge that paid an invoice. Charges stopped naming their
// invoice in API version 2025-03-31, so the webhook looks it up from Stripe
// before the transaction (see refundedInvoiceId) and passes it in. The
// listeners hear about it even when the organisation has been deleted:
// money paid out on its invoices still has to be taken back.
async function chargeRefunded(context: Context, charge: Stripe.Charge) {
  const invoiceId = context.refundedInvoiceId ?? null;
  if (invoiceId)
    await invoiceRefunded(context, {
      invoiceId,
      organizationId: await knownOrganization(context, idOf(charge.customer)),
      reason: "refund",
      chargeId: charge.id,
      amount: charge.amount,
      amountRefunded: charge.amount_refunded,
      currency: charge.currency,
      fullyRefunded: charge.refunded,
    });
  // A store order's payment, if any: one that paid no invoice, or the
  // first invoice of a subscription a bundle started (PRD 93, part D2),
  // which the store matches by the invoice or skips.
  const paymentIntentId = idOf(charge.payment_intent);
  // A gift's payment (PRD 121): taken back by a full refund. The charge
  // carries the PaymentIntent's metadata, so its gift is found even when
  // the refund comes before the payment's completed event.
  if (paymentIntentId && !invoiceId)
    await applyGiftRefund(
      context.tx,
      {
        paymentIntentId,
        giftId: charge.metadata?.giftId ?? null,
        taken: charge.refunded,
      },
      context.at,
    );
  if (paymentIntentId)
    await storeRefunded(context, {
      paymentIntentId,
      invoiceId,
      reason: "refund",
      amount: charge.amount,
      amountRefunded: charge.amount_refunded,
      currency: charge.currency,
      fullyRefunded: charge.refunded,
    });
}

// A chargeback that closed. Only a lost one takes money back; the disputed
// amount counts like a refund of that much.
async function disputeClosed(context: Context, dispute: Stripe.Dispute) {
  if (dispute.status !== "lost") return;
  const invoiceId = context.refundedInvoiceId ?? null;
  const charge = typeof dispute.charge === "string" ? null : dispute.charge;
  if (invoiceId)
    await invoiceRefunded(context, {
      invoiceId,
      organizationId: await knownOrganization(
        context,
        idOf(charge?.customer ?? null),
      ),
      reason: "chargeback",
      chargeId: idOf(dispute.charge) ?? "",
      amount: charge?.amount ?? dispute.amount,
      amountRefunded: dispute.amount,
      currency: dispute.currency,
      fullyRefunded: false,
    });
  const paymentIntentId = idOf(dispute.payment_intent);
  // A gift's payment (PRD 121): a lost chargeback takes it back.
  if (paymentIntentId && !invoiceId)
    await applyGiftRefund(
      context.tx,
      {
        paymentIntentId,
        giftId: charge?.metadata?.giftId ?? null,
        taken: true,
      },
      context.at,
    );
  if (paymentIntentId)
    await storeRefunded(context, {
      paymentIntentId,
      invoiceId,
      reason: "chargeback",
      amount: charge?.amount ?? dispute.amount,
      amountRefunded: dispute.amount,
      currency: dispute.currency,
      fullyRefunded: false,
    });
}

async function paymentFailed(context: Context, invoice: Stripe.Invoice) {
  const customerId = idOf(invoice.customer);
  const metadata = invoice.parent?.subscription_details?.metadata;
  const organizationId = await organizationFor(
    context,
    customerId,
    metadata?.organizationId,
  );
  if (!organizationId) return;
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (subscriptionId)
    await context.tx
      .update(schema.subscriptions)
      .set({ paymentFailedAt: context.at })
      .where(
        and(
          eq(schema.subscriptions.id, subscriptionId),
          or(
            isNull(schema.subscriptions.paymentFailedAt),
            lt(schema.subscriptions.paymentFailedAt, context.at),
          ),
        ),
      );
  context.captures.push({
    event: "billing.payment_failed",
    userId: actor(organizationId, metadata),
    properties: { organizationId },
  });
  if (!invoice.id) return;
  const [organization] = await context.tx
    .select({ name: schema.organization.name })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  for (const listener of context.hooks.invoicePaymentFailed ?? [])
    await listener(
      {
        eventId: context.event.id,
        invoiceId: invoice.id,
        organizationId,
        organizationName: organization?.name ?? null,
        amountDue: invoice.amount_due,
        currency: invoice.currency,
      },
      context.tx,
      context.hookContext,
    );
}
