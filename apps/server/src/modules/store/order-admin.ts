/*
 * Running the store's orders (PRD 93, part C): Admin → Store → Orders (the
 * list, an order's page, fulfil, cancel, refund and notes), the buyer's own
 * orders in Account → Orders, and digital items' downloads.
 *
 * None of it writes an order's payment. A refund here asks Stripe for it
 * and notes the request on the timeline, with Stripe's refund id; Stripe's
 * `charge.refunded` webhook is what marks the order refunded (see
 * orders.ts), and until it does the request counts as pending, so nobody
 * refunds the same money twice. Fulfilling and cancelling change only the
 * order's own fulfilment, and raise the app's `order.fulfilled` and
 * `order.cancelled` events in the same transaction.
 *
 * What a bundle granted (part D1) is taken back by a cancel, and by a
 * refund for the grants the admin picks (a refund in full takes back every
 * one when Stripe confirms it: see orders.ts).
 */
import {
  type AccountOrder,
  type AccountOrderList,
  type AdminOrder,
  type AdminOrderGrant,
  type AdminOrderList,
  type AdminOrderRow,
  type adminOrderListQuerySchema,
  adminOrderPageSize,
  formatPrice,
  isDoorPayment,
  isSelfGrantKind,
  mediaIdOf,
  type OrderCancel,
  type OrderEvent,
  type OrderEventKind,
  type OrderFulfil,
  type OrderRefund,
  type OrderStatus,
  orderActionRules,
  orderActions,
  orderCancelSchema,
  orderEventKinds,
  orderFulfilSchema,
  orderPlanState,
  orderRefundable,
  orderRefundReasonLabels,
  orderRefundSchema,
  orderStage,
  type PublicOrder,
  storeLimits,
  storeSettingsDefaults,
  storeSettingsSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { TransactionalEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { orderTickets } from "../events/ticket-links.js";
import type { Media } from "../media/service.js";
import {
  endSubscription,
  grantLine,
  grantText,
  revokeGrants,
} from "./bundles.js";
import { readDownloadToken } from "./downloads.js";
import { invoiceable, invoiceUrl } from "./invoices.js";
import { downloadsEmail, shippedEmail } from "./order-emails.js";
import {
  chargedLines,
  downloadableItems,
  downloadLinks,
  grantLinks,
  orderUrlFor,
  planEnds,
  publicOrder,
} from "./orders.js";
import { orderPlan, planPayUrl } from "./plan-orders.js";
import type { Recovery } from "./recovery.js";
import {
  confirmedRefunds,
  recordOrderEvent,
  recordRefundRequest,
  refundPending,
} from "./timeline.js";

const {
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeOrderInstalments: instalments,
  storePaymentRefunds: refunds,
  storeOrderEvents: events,
  storeProducts: products,
  storeVariants: variants,
  storeSettings: settingsTable,
  user,
} = schema;
type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;

const iso = (value: Date | null) => value?.toISOString() ?? null;
/** Orders a buyer got as far as paying for (or is paying for, by bank). */
const placedStatuses: OrderStatus[] = [
  "processing",
  "paid",
  "partially_refunded",
  "refunded",
];
/** Checkouts nobody finished: never listed. */
const abandoned: OrderStatus[] = ["pending", "expired"];

export type OrderAdminDeps = {
  /** Null without Stripe's keys: refunds can't be asked for. */
  gateway: StoreCheckoutGateway | null;
  appOrigin: string;
  /** Signs download links (the server's secret). */
  secret: string;
  /** Stripe's dashboard has a test and a live side. */
  stripeLive?: boolean;
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  emailReady?: boolean;
  /** What email still needs, for the provider chosen (`emailSetupHint`). */
  emailSetup?: string;
  logger?: Pick<Logger, "info" | "warn" | "error">;
  media?: Pick<Media, "original" | "read">;
  /**
   * Abandoned checkouts won back (PRD 151): the list's Recovered numbers
   * and a recovered order's note.
   */
  recovery?: Pick<Recovery, "summary" | "recoveredOf">;
  /** The app's `order.fulfilled` event, inside the change's transaction. */
  onFulfilled?: (
    tx: BillingTransaction,
    fulfilled: {
      order: PublicOrder;
      trackingNumber: string;
      trackingUrl: string;
      fulfilledAt: Date;
      by: string | null;
    },
    context: BillingHookContext,
  ) => Promise<void>;
  /** The app's `order.cancelled` event. */
  onCancelled?: (
    tx: BillingTransaction,
    cancelled: {
      order: PublicOrder;
      reason: string;
      refunding: boolean;
      restocked: boolean;
      cancelledAt: Date;
      by: string;
    },
    context: BillingHookContext,
  ) => Promise<void>;
};

const actionsOf = (row: OrderRow, refundPending = 0) =>
  orderActions({
    status: row.status as OrderStatus,
    total: row.total,
    amountRefunded: row.amountRefunded,
    refundPending,
    fulfilledAt: row.fulfilledAt,
    cancelledAt: row.cancelledAt,
    paymentIntent: row.stripePaymentIntentId,
  });
/**
 * Paid, not cancelled, and not a payment plan paused for a missed payment
 * (PRD 126): its downloads open.
 */
const downloadsOpen = (row: OrderRow) =>
  (row.status === "paid" || row.status === "partially_refunded") &&
  !row.cancelledAt &&
  !row.suspendedAt;
const stageOf = (row: OrderRow) =>
  orderStage({
    status: row.status as OrderStatus,
    fulfilledAt: row.fulfilledAt,
    cancelledAt: row.cancelledAt,
  });
const notFound = () =>
  new HTTPException(404, { message: "That order doesn't exist" });
const refused = (message: string) =>
  new HTTPException(409, { message, cause: { code: "CONFLICT" } });

// An order's lines, per row of a select from store_orders. The tables are
// named outright: Drizzle leaves a single-table select's columns
// unqualified, so the order's `id` would read as the line's own. A
// bundle's items are inside its line (part D1), so only charged lines count.
const unitsOf = () =>
  sql<number>`(select coalesce(sum(i.quantity), 0) from store_order_items i where i.order_id = store_orders.id and i.bundle_line_id is null)`;
const firstItem = (column: "title" | "image") =>
  sql<
    string | null
  >`(select i.${sql.raw(column)} from store_order_items i where i.order_id = store_orders.id and i.bundle_line_id is null order by i.position limit 1)`;

/** A list filter as SQL. */
function filterCondition(filter: string | undefined): SQL | undefined {
  switch (filter) {
    case "paid":
      return and(
        inArray(orders.status, ["paid", "partially_refunded"]),
        isNull(orders.fulfilledAt),
        isNull(orders.cancelledAt),
      );
    case "fulfilled":
      return isNotNull(orders.fulfilledAt);
    case "refunded":
      return inArray(orders.status, ["partially_refunded", "refunded"]);
    case "cancelled":
      return isNotNull(orders.cancelledAt);
    default:
      return undefined;
  }
}

/** Matches an order's number (#1042 or 1042), email, name or id. */
function searchCondition(q: string | undefined): SQL | undefined {
  if (!q) return undefined;
  const term = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  return or(
    ...(number ? [eq(orders.number, Number(number))] : []),
    ilike(orders.email, term),
    ilike(orders.name, term),
    eq(orders.id, q),
  );
}

/**
 * What to tell an admin when a refund didn't go through: Stripe's own
 * words when it refused, a clash of keys, a refusal of the request itself,
 * or, when Stripe didn't answer, that it isn't known (never "nothing was
 * refunded" when that can't be known).
 */
function refundFailure(type: string, error: unknown) {
  const said = error instanceof Error ? error.message : "";
  if (type === "StripeInvalidRequestError" || type === "StripeCardError")
    return new HTTPException(400, {
      message: `Stripe refused the refund, so nothing was refunded: ${said}`,
    });
  if (type === "StripeIdempotencyError")
    return new HTTPException(409, {
      message:
        "Stripe is already handling a refund under this request, or one with different details, so it didn't make this one. Reload the order to see where its refunds stand.",
      cause: { code: "CONFLICT" },
    });
  if (
    type === "StripeAuthenticationError" ||
    type === "StripePermissionError" ||
    type === "StripeRateLimitError"
  )
    return new HTTPException(502, {
      message:
        "Stripe turned the request down (its keys, or too many requests), so nothing was refunded. Try again in a minute, or refund it in Stripe's dashboard.",
    });
  return new HTTPException(502, {
    message:
      "Stripe didn't answer, so it isn't known whether it refunded. Trying again is safe: Stripe won't make the same refund twice. Or check the payment in Stripe's dashboard; the order updates when Stripe confirms.",
  });
}

export function createOrderAdmin(db: Database, deps: OrderAdminDeps) {
  const logger = deps.logger;
  const emailSetup = deps.emailSetup ?? "an email provider and EMAIL_FROM";

  async function pricesIncludeTax() {
    const [row] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, "store"));
    return (
      (row && storeSettingsSchema.safeParse(row).data) ??
      storeSettingsDefaults
    ).pricesIncludeTax;
  }

  /** A transaction whose after-commit tasks run once it has committed. */
  async function committed<T>(
    work: (tx: BillingTransaction, context: BillingHookContext) => Promise<T>,
  ) {
    const after: (() => void)[] = [];
    const result = await db.transaction((tx) =>
      work(tx, { afterCommit: (task) => after.push(task) }),
    );
    for (const task of after) task();
    return result;
  }

  /** Ends at Stripe the subscription a taken-back bundle started (part D2). */
  function endPlan(orderId: string, subscriptionId: string) {
    const gateway = deps.gateway;
    return endSubscription(
      {
        cancel: gateway?.cancelSubscription?.bind(gateway) ?? null,
        db,
        logger: deps.logger,
      },
      orderId,
      subscriptionId,
    );
  }

  async function row(id: string) {
    const [found] = await db.select().from(orders).where(eq(orders.id, id));
    if (!found || abandoned.includes(found.status as OrderStatus))
      throw notFound();
    return found;
  }

  /**
   * Refunds asked of Stripe from here that its webhook hasn't confirmed:
   * what its refunds will add up to once they've all landed, less what
   * they add up to now, and never more than is left on the order.
   */
  const refundPendingOf = (order: OrderRow) => refundPending(db, order);

  const itemsOf = (runner: Database | BillingTransaction, orderId: string) =>
    runner
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.position));

  /**
   * A payment plan's refund (PRD 126) as one per payment: its newest
   * payments first, each no more than it has left, after what's already on
   * its way back (spread the same way).
   */
  async function planRefundParts(
    order: OrderRow,
    amount: number,
    pending: number,
  ) {
    const rows = await db
      .select({
        paymentIntentId: instalments.paymentIntentId,
        amount: instalments.amount,
        refunded: refunds.refunded,
        fullyRefunded: refunds.fullyRefunded,
        disputed: refunds.disputed,
      })
      .from(instalments)
      .leftJoin(
        refunds,
        eq(refunds.paymentIntentId, instalments.paymentIntentId),
      )
      .where(
        and(
          eq(instalments.orderId, order.id),
          eq(instalments.status, "paid"),
          isNotNull(instalments.paymentIntentId),
        ),
      )
      .orderBy(desc(instalments.paidAt), desc(instalments.invoiceId));
    let skip = pending;
    let wanted = amount;
    const parts: { paymentIntentId: string; amount: number }[] = [];
    for (const row of rows) {
      if (!row.paymentIntentId || wanted <= 0) continue;
      const back = Math.min(
        row.amount,
        (row.fullyRefunded ? row.amount : (row.refunded ?? 0)) +
          (row.disputed ?? 0),
      );
      let left = row.amount - back;
      const skipped = Math.min(skip, left);
      skip -= skipped;
      left -= skipped;
      const take = Math.min(left, wanted);
      if (take <= 0) continue;
      parts.push({ paymentIntentId: row.paymentIntentId, amount: take });
      wanted -= take;
    }
    if (wanted > 0)
      throw new HTTPException(409, {
        message:
          "The plan's payments don't have that much left to refund. Reload the order and try again.",
        cause: { code: "CONFLICT" },
      });
    return parts;
  }

  /** A payment plan whose payments still to come can be cancelled. */
  const runningPlan = (order: OrderRow) =>
    order.instalments &&
    !order.planEndedAt &&
    order.instalmentsPaid < order.instalments
      ? order.stripeSubscriptionId
      : null;

  /**
   * Where a payment plan's refund request (PRD 126) records what Stripe
   * made before the rest failed, each time it's sent: after `made` already.
   */
  const partOf = (key: string, made: number) =>
    `${key}:part${made ? made : ""}`;

  /**
   * What a plan's refund request made before the rest failed, each time it
   * was sent: sent again, it asks only for what's left.
   */
  async function madeEarlier(orderId: string, key: string) {
    let made = 0;
    for (;;) {
      const [part] = await db
        .select({ amount: events.amount })
        .from(events)
        .where(
          and(
            eq(events.orderId, orderId),
            eq(events.stripeRefundId, partOf(key, made)),
          ),
        )
        .limit(1);
      if (!part?.amount) return made;
      made += part.amount;
    }
  }

  async function stripeRefund(
    order: OrderRow,
    amount: number,
    reason: OrderRefund["reason"] & string,
    key: string,
    pending: number,
    // A plan's refund request that fails partway records what Stripe made
    // (by whom), as on its way back. Unset (a cancel, which asks for all
    // that's left, so sent again it's the same request until Stripe
    // confirms what it made), nothing's recorded.
    partial: { actorId: string; earlier: number } | null = null,
  ) {
    const gateway = deps.gateway;
    if (!gateway || !order.stripePaymentIntentId)
      throw new HTTPException(503, {
        message:
          "Your payment provider isn't connected here, so refunds can't be made. Refund it in your payment provider's dashboard: the order updates when the webhook arrives.",
      });
    if (!order.instalments)
      return refundPayment(gateway, order, {
        paymentIntentId: order.stripePaymentIntentId,
        amount,
        reason,
        key,
      });
    const made: { id: string; amount: number }[] = [];
    const earlier = partial?.earlier ?? 0;
    const asking = amount - earlier;
    try {
      // Each payment's part keeps the request's key: sent again, the part
      // that failed is asked again under its own key, so one Stripe made
      // without answering is answered, not made twice.
      for (const part of await planRefundParts(order, asking, pending))
        made.push(
          await refundPayment(gateway, order, {
            ...part,
            reason,
            key: `${key}-${part.paymentIntentId}`,
          }),
        );
    } catch (error) {
      // Failed partway: what Stripe made already is on its way back, so
      // it's recorded as pending before the error goes back. The next
      // refund leaves it out, and this one sent again asks only the rest.
      const sum = made.reduce((total, each) => total + each.amount, 0);
      if (!sum || !partial) throw error;
      const money = (value: number) => formatPrice(value, order.currency);
      await recordRefundRequest(db, {
        orderId: order.id,
        refundId: partOf(key, earlier),
        amount: sum,
        refundedAfter: confirmedRefunds(order) + pending + sum,
        message: `Asked Stripe to refund ${money(asking)}: it refunded ${money(sum)}, then the rest failed`,
        actorId: partial.actorId,
      });
      if (!(error instanceof HTTPException)) throw error;
      throw new HTTPException(error.status, {
        message: `Stripe refunded ${money(sum)} of the ${money(asking)}, which is on its way back. For the other ${money(asking - sum)}: ${error.message}`,
        cause: error.cause,
      });
    }
    return {
      id: made.map((each) => each.id).join(", "),
      amount: made.reduce((sum, each) => sum + each.amount, 0),
    };
  }

  async function refundPayment(
    gateway: StoreCheckoutGateway,
    order: OrderRow,
    input: {
      paymentIntentId: string;
      amount: number;
      reason: OrderRefund["reason"] & string;
      key: string;
    },
  ) {
    let made: Awaited<ReturnType<StoreCheckoutGateway["refund"]>>;
    try {
      made = await gateway.refund({
        paymentIntentId: input.paymentIntentId,
        amount: input.amount,
        currency: order.currency,
        orderId: order.id,
        reason: input.reason,
        idempotencyKey: input.key,
      });
    } catch (error) {
      const type =
        typeof error === "object" && error && "type" in error
          ? String(error.type)
          : "";
      logger?.error(
        {
          provider: "stripe",
          orderId: order.id,
          type: type || null,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Stripe refused or didn't answer a store refund",
      );
      throw refundFailure(type, error);
    }
    // Refused after all: nothing is on its way back.
    if (made.status === "failed" || made.status === "canceled")
      throw new HTTPException(400, {
        message: `Stripe couldn't make the refund (it says ${made.status}), so nothing was refunded. Check the payment in Stripe's dashboard.`,
      });
    return made;
  }

  async function timelineOf(order: OrderRow): Promise<OrderEvent[]> {
    const rows = await db
      .select({
        id: events.id,
        kind: events.kind,
        message: events.message,
        createdAt: events.createdAt,
        actorId: user.id,
        actorName: user.name,
      })
      .from(events)
      .leftJoin(user, eq(user.id, events.actorId))
      .where(eq(events.orderId, order.id))
      .orderBy(asc(events.createdAt));
    const rank = (kind: string) =>
      orderEventKinds.indexOf(kind as OrderEventKind);
    const placed: OrderEvent = {
      id: `${order.id}:placed`,
      kind: "placed",
      message: "Checkout started",
      actor: null,
      createdAt: order.createdAt.toISOString(),
    };
    return [
      placed,
      ...rows
        .map(
          (each): OrderEvent => ({
            id: each.id,
            kind: each.kind as OrderEventKind,
            message: each.message,
            actor:
              each.actorId && each.actorName
                ? { id: each.actorId, name: each.actorName }
                : null,
            createdAt: each.createdAt.toISOString(),
          }),
        )
        .sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) ||
            rank(a.kind) - rank(b.kind),
        ),
    ];
  }

  async function adminOrder(order: OrderRow): Promise<AdminOrder> {
    const [items, timeline, includeTax, pending, previous] = await Promise.all([
      itemsOf(db, order.id),
      timelineOf(order),
      pricesIncludeTax(),
      refundPendingOf(order),
      db
        .select({ value: count() })
        .from(orders)
        .where(
          and(
            inArray(orders.status, ["paid", "partially_refunded", "refunded"]),
            order.userId
              ? eq(orders.userId, order.userId)
              : order.email
                ? eq(orders.email, order.email)
                : eq(orders.id, order.id),
          ),
        ),
    ]);
    const files = await downloadableItems(db, items);
    const withFile = new Set(files.map((each) => each.item.id));
    const ends = await planEnds(db, items);
    const shown = publicOrder(order, items, includeTax, undefined, ends);
    const charged = chargedLines(items);
    // A payment plan's payments (PRD 126), oldest first.
    const payments = order.instalments
      ? await db
          .select()
          .from(instalments)
          .where(eq(instalments.orderId, order.id))
          .orderBy(asc(instalments.createdAt), asc(instalments.invoiceId))
      : [];
    const stripeSide = `https://dashboard.stripe.com/${deps.stripeLive ? "" : "test/"}`;
    const plan = orderPlan(
      order,
      payments.filter((each) => each.status === "failed").at(-1)
        ?.hostedInvoiceUrl ?? null,
    );
    // What a bundle's line granted, each revocable (part D1); a course's
    // own line is its one grant (PRD 99, part C1), as a page's is (PRD 94,
    // part C).
    const grantsOf = (line: ItemRow): AdminOrderGrant[] =>
      items
        .filter((part) =>
          isSelfGrantKind(line.kind)
            ? part.id === line.id
            : part.bundleLineId === line.id,
        )
        .map((part) => ({
          id: part.id,
          kind: part.kind as AdminOrderGrant["kind"],
          title: part.title,
          variantTitle: part.variantTitle,
          sku: part.sku,
          quantity: part.quantity,
          productId: part.productId,
          variantId: part.variantId,
          courseId: part.courseId,
          download:
            part.kind === "digital" &&
            !!part.productId &&
            files.some((each) => each.item.productId === part.productId),
          stockTaken: part.tracked ? part.stockTaken : null,
          revokedAt: iso(part.revokedAt),
          ...(ends.has(part.id)
            ? { endsAt: iso(ends.get(part.id) ?? null) }
            : {}),
        }));
    const intent = order.stripePaymentIntentId;
    const recovered =
      (await deps.recovery?.recoveredOf(order.recoveryLinkId)) ?? null;
    return {
      id: order.id,
      number: order.number,
      status: order.status as OrderStatus,
      stage: stageOf(order),
      currency: order.currency,
      items: charged.map((item, index) => ({
        ...(shown.items[index] as PublicOrder["items"][number]),
        slug: null,
        id: item.id,
        sku: item.sku,
        productId: item.productId,
        variantId: item.variantId,
        download: withFile.has(item.id),
        ...(item.kind === "bundle" || isSelfGrantKind(item.kind)
          ? { grants: grantsOf(item) }
          : {}),
      })),
      subtotal: order.subtotal,
      shipping: order.shipping,
      discount: order.discount,
      tax: order.tax,
      total: order.total,
      ...(shown.firstPeriod ? { firstPeriod: shown.firstPeriod } : {}),
      ...(plan
        ? {
            plan: {
              ...plan,
              paidAfterStop: payments.filter(
                (each) =>
                  plan.state === "stopped" &&
                  each.status === "paid" &&
                  !!each.paidAt &&
                  !!order.planEndedAt &&
                  each.paidAt > order.planEndedAt,
              ).length,
              instalments: payments.map((each) => ({
                invoiceId: each.invoiceId,
                status: each.status,
                amount: each.amount,
                paidAt: iso(each.paidAt),
                failedAt: iso(each.failedAt),
                stripeUrl: each.invoiceId.startsWith("in_")
                  ? `${stripeSide}invoices/${encodeURIComponent(each.invoiceId)}`
                  : null,
              })),
            },
          }
        : {}),
      amountRefunded: order.amountRefunded,
      amountDisputed: order.amountDisputed,
      refundPending: pending,
      refundable: orderRefundable({ ...order, refundPending: pending }),
      pricesIncludeTax: includeTax,
      customer: {
        userId: order.userId,
        name: order.name,
        email: order.email,
        phone: order.phone,
        country: order.shippingAddress?.country ?? order.country,
        orders: Number(previous[0]?.value ?? 0),
      },
      shippingAddress: shown.shippingAddress,
      shippingRate: order.shippingRate,
      promotionCodes: shown.promotionCodes,
      recovered,
      note: order.note,
      payment: {
        paymentIntent: intent,
        stripeUrl: intent?.startsWith("pi_")
          ? `${stripeSide}payments/${encodeURIComponent(intent)}`
          : null,
        door: isDoorPayment(order.doorPayment) ? order.doorPayment : null,
      },
      oversold: order.oversold,
      invoiceUrl: invoiceable(order)
        ? invoiceUrl(deps.appOrigin, deps.secret, order.id)
        : null,
      fulfilledAt: iso(order.fulfilledAt),
      trackingNumber: order.trackingNumber,
      trackingUrl: order.trackingUrl,
      cancelledAt: iso(order.cancelledAt),
      paidAt: iso(order.paidAt),
      refundedAt: iso(order.refundedAt),
      createdAt: order.createdAt.toISOString(),
      timeline,
      actions: {
        ...actionsOf(order, pending),
        resendDownloads:
          downloadsOpen(order) && files.length > 0 && !!order.email,
      },
    };
  }

  /** Emails the buyer that it's on its way; says what happened. */
  async function sendShipped(order: OrderRow, items: ItemRow[]) {
    if (!order.email) return "There's no email on the order to tell the buyer.";
    if (!deps.sendEmail || !deps.emailReady) {
      logger?.info(
        { orderId: order.id, number: order.number },
        "Shipping email skipped: email isn't set up",
      );
      return `The buyer wasn't emailed: email isn't set up (${emailSetup}).`;
    }
    const name = order.name?.split(" ")[0] || "there";
    try {
      await deps.sendEmail({
        kind: "order",
        email: order.email,
        name,
        url: order.trackingUrl || orderUrlFor(deps.appOrigin, order),
        ...shippedEmail({ number: order.number, items }, name, {
          number: order.trackingNumber,
          url: order.trackingUrl,
        }),
      });
      await recordOrderEvent(db, {
        orderId: order.id,
        kind: "email",
        message: `Emailed ${order.email} that it's on its way`,
      });
      return `We emailed ${order.email} that it's on its way.`;
    } catch (error) {
      logger?.warn(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "The shipping email wasn't sent",
      );
      return "The email to the buyer didn't send; it's marked fulfilled all the same.";
    }
  }

  async function buyerOrder(userId: string, id: string) {
    const [found] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.id, id),
          eq(orders.userId, userId),
          inArray(orders.status, placedStatuses),
        ),
      );
    // Someone else's order is as missing as one that doesn't exist.
    if (!found) throw notFound();
    return found;
  }

  return {
    async list(
      // `sampleOnly`: a read-only account's search matches the demo's orders.
      query: z.output<typeof adminOrderListQuerySchema> & {
        sampleOnly?: boolean;
      },
    ): Promise<AdminOrderList> {
      const matching = and(
        notInArray(orders.status, abandoned),
        searchCondition(query.q),
        query.sampleOnly ? sampleRow(orders.id) : undefined,
      );
      const where = and(matching, filterCondition(query.status));
      const [rows, [totals], recovery] = await Promise.all([
        db
          .select({
            order: orders,
            items: unitsOf(),
          })
          .from(orders)
          .where(where)
          .orderBy(desc(orders.createdAt), asc(orders.id))
          .limit(adminOrderPageSize)
          .offset((query.page - 1) * adminOrderPageSize),
        db
          .select({
            all: count(),
            paid: sql<number>`count(*) filter (where ${filterCondition("paid")})`,
            fulfilled: sql<number>`count(*) filter (where ${filterCondition("fulfilled")})`,
            refunded: sql<number>`count(*) filter (where ${filterCondition("refunded")})`,
            cancelled: sql<number>`count(*) filter (where ${filterCondition("cancelled")})`,
          })
          .from(orders)
          .where(matching),
        // Abandoned checkouts won back (PRD 151), above the first page.
        query.page === 1 ? deps.recovery?.summary() : undefined,
      ]);
      const counts = {
        all: Number(totals?.all ?? 0),
        paid: Number(totals?.paid ?? 0),
        fulfilled: Number(totals?.fulfilled ?? 0),
        refunded: Number(totals?.refunded ?? 0),
        cancelled: Number(totals?.cancelled ?? 0),
      };
      return {
        items: rows.map(
          ({ order, items }): AdminOrderRow => ({
            id: order.id,
            number: order.number,
            status: order.status as OrderStatus,
            stage: stageOf(order),
            name: order.name,
            email: order.email,
            currency: order.currency,
            total: order.total,
            amountRefunded: order.amountRefunded,
            items: Number(items),
            oversold: order.oversold,
            plan: order.instalments
              ? orderPlanState({ ...order, instalments: order.instalments })
              : null,
            paidAt: iso(order.paidAt),
            createdAt: order.createdAt.toISOString(),
          }),
        ),
        total: query.status ? counts[query.status] : counts.all,
        pageSize: adminOrderPageSize,
        counts,
        ...(recovery ? { recovery } : {}),
      };
    },

    async get(id: string) {
      return adminOrder(await row(id));
    },

    /**
     * Marks a paid order fulfilled, with its tracking, and raises
     * `order.fulfilled`; then emails the buyer when asked to.
     */
    async fulfil(actorId: string, id: string, raw: OrderFulfil) {
      const input = orderFulfilSchema.parse(raw);
      const done = await committed(async (tx, context) => {
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, id))
          .for("update");
        if (!order || abandoned.includes(order.status as OrderStatus))
          throw notFound();
        if (!actionsOf(order).fulfil) throw refused(orderActionRules.fulfil);
        // Stamped by the database's clock, as the shipped email's event
        // after it is: Node's clock can run a few ms ahead of it, which
        // would sort the email first.
        const [updated] = await tx
          .update(orders)
          .set({
            fulfilledAt: sql`now()`,
            trackingNumber: input.trackingNumber,
            trackingUrl: input.trackingUrl,
            updatedAt: sql`now()`,
          })
          .where(eq(orders.id, id))
          .returning();
        // The row is locked, so it's there.
        if (!updated?.fulfilledAt) throw notFound();
        const now = updated;
        const at = updated.fulfilledAt;
        await recordOrderEvent(tx, {
          orderId: id,
          kind: "fulfilled",
          message: input.trackingNumber
            ? `Marked fulfilled, tracking ${input.trackingNumber}`
            : "Marked fulfilled",
          actorId,
          at,
        });
        const items = await itemsOf(tx, id);
        await deps.onFulfilled?.(
          tx,
          {
            order: publicOrder(now, items, await pricesIncludeTax()),
            trackingNumber: input.trackingNumber,
            trackingUrl: input.trackingUrl,
            fulfilledAt: at,
            by: actorId,
          },
          context,
        );
        return { order: now, items };
      });
      // What went in the box: not a bundle's line (its items are), a
      // course, a page, or anything taken back.
      const shipped = done.items.filter(
        (item) =>
          item.kind !== "bundle" &&
          !isSelfGrantKind(item.kind) &&
          !item.revokedAt,
      );
      const told = input.notify
        ? await sendShipped(done.order, shipped)
        : "The buyer wasn't emailed.";
      return {
        order: await adminOrder(done.order),
        message: `Order #${done.order.number} is fulfilled. ${told}`,
      };
    },

    /**
     * Cancels a paid order that isn't fulfilled. The cancel is claimed
     * first (so a fulfil can't land while Stripe is asked), then Stripe is
     * asked to refund what's left when chosen; if it refuses, or doesn't
     * answer, the claim is undone and the order is as it was. Then tracked
     * items go back in stock (what paying took, no more) when chosen, and
     * `order.cancelled` is raised.
     */
    async cancel(actorId: string, id: string, raw: OrderCancel) {
      const input = orderCancelSchema.parse(raw);
      const before = await row(id);
      if (!actionsOf(before).cancel) throw refused(orderActionRules.cancel);
      const claimedAt = new Date();
      const [claimed] = await db
        .update(orders)
        .set({ cancelledAt: claimedAt, updatedAt: claimedAt })
        .where(
          and(
            eq(orders.id, id),
            inArray(orders.status, ["paid", "partially_refunded", "refunded"]),
            isNull(orders.fulfilledAt),
            isNull(orders.cancelledAt),
          ),
        )
        .returning();
      if (!claimed) throw refused(orderActionRules.cancel);
      const pending = await refundPendingOf(claimed);
      const left = orderRefundable({ ...claimed, refundPending: pending });
      const refunding = input.refund && left > 0;
      let made: { id: string; amount: number } | null = null;
      if (refunding)
        try {
          made = await stripeRefund(
            claimed,
            left,
            "requested_by_customer",
            `store-cancel-${claimed.id}-${left}`,
            pending,
          );
        } catch (error) {
          await db
            .update(orders)
            .set({ cancelledAt: null, updatedAt: new Date() })
            .where(and(eq(orders.id, id), eq(orders.cancelledAt, claimedAt)));
          throw error;
        }
      const money = (amount: number) => formatPrice(amount, claimed.currency);
      const done = await committed(async (tx, context) => {
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, id))
          .for("update");
        if (!order) throw notFound();
        const at = claimedAt;
        // What its bundles granted is taken back; their stock goes back
        // with the rest below, when chosen. A subscription one started
        // (part D2) is ended at Stripe once this commits.
        const { revoked, cancel } = await revokeGrants(tx, {
          orderId: id,
          ids: null,
          why: "Cancelled",
          actorId,
          at,
        });
        const items = await itemsOf(tx, id);
        // Back goes what paying took, in id order. A line paid before
        // part C recorded that counts its quantity, unless the order was
        // oversold (what it took isn't known then, so none goes back).
        let restocked = 0;
        if (input.restock) {
          const back = new Map<string, number>();
          for (const item of items) {
            if (!item.tracked || !item.variantId) continue;
            const took =
              item.stockTaken ?? (order.oversold ? 0 : item.quantity);
            if (took > 0)
              back.set(item.variantId, (back.get(item.variantId) ?? 0) + took);
          }
          for (const variantId of [...back.keys()].sort()) {
            const quantity = back.get(variantId) ?? 0;
            const changed = await tx
              .update(variants)
              .set({
                stock: sql`least(${variants.stock} + ${quantity}, ${storeLimits.stock})`,
              })
              .where(eq(variants.id, variantId))
              .returning({ id: variants.id });
            if (changed.length) restocked += quantity;
          }
        }
        await recordOrderEvent(tx, {
          orderId: id,
          kind: "cancelled",
          message: [
            input.reason ? `Cancelled: ${input.reason}` : "Cancelled",
            restocked
              ? `${restocked} ${restocked === 1 ? "item" : "items"} put back in stock`
              : null,
          ]
            .filter(Boolean)
            .join(". "),
          actorId,
          at,
        });
        if (made)
          await recordRefundRequest(tx, {
            orderId: id,
            refundId: made.id,
            amount: made.amount,
            refundedAfter: confirmedRefunds(claimed) + pending + made.amount,
            message: `Asked Stripe to refund the ${money(made.amount)} left`,
            actorId,
            at,
          });
        await deps.onCancelled?.(
          tx,
          {
            order: publicOrder(order, items, await pricesIncludeTax()),
            reason: input.reason,
            refunding: !!made,
            restocked: restocked > 0,
            cancelledAt: at,
            by: actorId,
          },
          context,
        );
        // A payment plan's payments still to come (PRD 126) end with it.
        return {
          order,
          revoked: revoked.length,
          cancel: cancel ?? runningPlan(order),
        };
      });
      if (done.cancel) await endPlan(id, done.cancel);
      return {
        order: await adminOrder(done.order),
        revoked: done.revoked,
        message: made
          ? `Order #${done.order.number} is cancelled, and Stripe is refunding ${money(made.amount)}. The order shows the refund once Stripe confirms it.`
          : `Order #${done.order.number} is cancelled.`,
      };
    },

    /**
     * Asks Stripe to refund part or all of what's left of the payment,
     * less refunds it's still making. The order is marked refunded when
     * Stripe's webhook confirms it. The same request again (a double
     * click, a retry after no answer) is the same refund: Stripe returns
     * it, and it's on the timeline and in the audit log once.
     */
    async refund(actorId: string, id: string, raw: OrderRefund) {
      const input = orderRefundSchema.parse(raw);
      const order = await row(id);
      const pending = await refundPendingOf(order);
      if (!actionsOf(order, pending).refund)
        throw refused(orderActionRules.refund);
      const money = (amount: number) => formatPrice(amount, order.currency);
      const left = orderRefundable({ ...order, refundPending: pending });
      // The dialog's own id makes a resent request the same request to
      // Stripe (with its amount and reason, so changing either after a
      // refusal is a new request, not a clash). Without one, a later
      // refund (once this one is on the timeline) is a new one. What a
      // plan's request made before Stripe refused the rest isn't counted,
      // so that request sent again stays the same one.
      const [asked] = await db
        .select({ value: count() })
        .from(events)
        .where(
          and(
            eq(events.orderId, id),
            eq(events.kind, "refund_requested"),
            sql`coalesce(${events.stripeRefundId}, '') not like '%:part%'`,
          ),
        );
      const key = `store-refund-${order.id}-${input.key ?? Number(asked?.value ?? 0)}-${input.amount}-${input.reason}`;
      // A plan's request sent again after Stripe refused part of it asks
      // only for what it didn't make (PRD 126).
      const earlier = order.instalments ? await madeEarlier(id, key) : 0;
      const asking = input.amount - earlier;
      if (asking > left)
        throw new HTTPException(400, {
          message: pending
            ? `You can refund at most ${money(left)}: ${money(pending)} is already on its way back, waiting for Stripe to confirm`
            : `You can refund at most ${money(left)}: the rest has come back already`,
        });
      // The grants to take back: only this order's (its bundles' items, part
      // D1, and a course sold alone, PRD 99 part C1).
      const revoke = [...new Set(input.revoke)];
      if (revoke.length) {
        const found = await db
          .select({ id: orderItems.id })
          .from(orderItems)
          .where(
            and(
              eq(orderItems.orderId, id),
              grantLine,
              inArray(orderItems.id, revoke),
            ),
          );
        if (found.length !== revoke.length)
          throw new HTTPException(400, {
            message:
              "Only what this order granted can be taken back. Reload the order and try again.",
          });
      }
      const made = await stripeRefund(
        order,
        input.amount,
        input.reason,
        key,
        pending,
        { actorId, earlier },
      );
      // Taken back once Stripe has the refund: never for one it refused.
      // Stock stays, as for a plain line (a cancel puts it back).
      const { revoked, cancel } = revoke.length
        ? await db.transaction((tx) =>
            revokeGrants(tx, {
              orderId: id,
              ids: revoke,
              why: "Taken back with a refund",
              actorId,
            }),
          )
        : { revoked: [], cancel: null };
      // A subscription the bundle started (part D2) ends now at Stripe. So
      // do a payment plan's payments still to come (PRD 126), with a refund
      // of all it has paid, or one that takes back what it bought: after
      // any other partial one the plan carries on, and what it bought
      // stays open.
      const ends = asking >= left || revoked.length > 0;
      const ending = cancel ?? (ends ? runningPlan(order) : null);
      if (ending) await endPlan(id, ending);
      const plan =
        ends && runningPlan(order) && order.instalments
          ? ` The ${order.instalments - order.instalmentsPaid === 1 ? "payment" : `${order.instalments - order.instalmentsPaid} payments`} still to come ${order.instalments - order.instalmentsPaid === 1 ? "is" : "are"} cancelled.`
          : "";
      const added = await recordRefundRequest(db, {
        orderId: id,
        refundId: made.id,
        amount: made.amount,
        refundedAfter: confirmedRefunds(order) + pending + made.amount,
        message: [
          `Asked Stripe to refund ${money(made.amount)} (${orderRefundReasonLabels[input.reason].toLowerCase()})`,
          input.note || null,
        ]
          .filter(Boolean)
          .join(": "),
        actorId,
      });
      const took = revoked.length
        ? ` Took back ${revoked.map(grantText).join(", ")}.`
        : "";
      return {
        order: await adminOrder(await row(id)),
        message: added
          ? `Stripe is refunding ${money(made.amount)}. The order shows it once Stripe confirms, usually within a minute.${took}${plan}`
          : `That refund was already asked for: Stripe is refunding ${money(made.amount)}.${took}${plan}`,
        repeated: !added,
        revoked: revoked.map((line) => line.id),
      };
    },

    /**
     * Emails the buyer fresh download links (7 days from now), for one who
     * checked out signed out and has no account to find them in.
     */
    async resendDownloads(actorId: string, id: string) {
      const order = await row(id);
      const items = await itemsOf(db, id);
      const files = downloadsOpen(order)
        ? await downloadableItems(db, items)
        : [];
      if (!files.length || !order.email)
        throw refused(orderActionRules.resendDownloads);
      if (!deps.sendEmail || !deps.emailReady)
        throw new HTTPException(503, {
          message: `Email isn't set up (${emailSetup}), so the links can't be sent.`,
        });
      const links = downloadLinks(deps.appOrigin, deps.secret, id, files);
      const name = order.name?.split(" ")[0] || "there";
      try {
        await deps.sendEmail({
          kind: "order",
          email: order.email,
          name,
          url: orderUrlFor(deps.appOrigin, order),
          ...downloadsEmail(order, name, links, !order.userId),
        });
      } catch (error) {
        logger?.warn(
          {
            orderId: order.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "The download links email wasn't sent",
        );
        throw new HTTPException(502, {
          message: "The email didn't send. Try again in a minute.",
        });
      }
      await recordOrderEvent(db, {
        orderId: id,
        kind: "email",
        message: `Emailed fresh download links to ${order.email}`,
        actorId,
      });
      return {
        order: await adminOrder(order),
        message: `We emailed fresh download links to ${order.email}. They work for 7 days.`,
      };
    },

    async note(actorId: string, id: string, note: string) {
      const order = await row(id);
      await recordOrderEvent(db, {
        orderId: id,
        kind: "note",
        message: note,
        actorId,
      });
      return { order: await adminOrder(order), message: "Note added" };
    },

    /** The orders a signed-in buyer placed, newest first. */
    async mine(userId: string): Promise<AccountOrderList> {
      const rows = await db
        .select({
          order: orders,
          items: unitsOf(),
          title: firstItem("title"),
          image: firstItem("image"),
        })
        .from(orders)
        .where(
          and(
            eq(orders.userId, userId),
            inArray(orders.status, placedStatuses),
          ),
        )
        .orderBy(desc(orders.createdAt), asc(orders.id))
        .limit(100);
      return {
        items: rows.map(({ order, items, title, image }) => ({
          id: order.id,
          number: order.number,
          status: order.status as OrderStatus,
          stage: stageOf(order),
          currency: order.currency,
          total: order.total,
          amountRefunded: order.amountRefunded,
          items: Number(items),
          title: title ?? `Order #${order.number}`,
          image,
          ...(order.instalments ? { plan: orderPlan(order, null) } : {}),
          paidAt: iso(order.paidAt),
          createdAt: order.createdAt.toISOString(),
        })),
      };
    },

    /** One of the buyer's own orders, with fresh download links. */
    async mineOne(userId: string, id: string): Promise<AccountOrder> {
      const order = await buyerOrder(userId, id);
      const items = await itemsOf(db, id);
      const open = downloadsOpen(order);
      // Its courses (in a bundle or sold alone) link to their pages while the
      // order stands; a payment plan paused for a missed payment (PRD 126)
      // links to Stripe's page to pay it instead.
      const shown = publicOrder(
        order,
        items,
        await pricesIncludeTax(),
        open ? await grantLinks(db, items) : undefined,
        await planEnds(db, items),
        order.suspendedAt ? await planPayUrl(db, order.id) : null,
        await orderTickets(db, deps.secret, items),
      );
      const files = open ? await downloadableItems(db, items) : [];
      return {
        ...shown,
        stage: stageOf(order),
        amountRefunded: order.amountRefunded,
        fulfilledAt: iso(order.fulfilledAt),
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        cancelledAt: iso(order.cancelledAt),
        downloads: downloadLinks(deps.appOrigin, deps.secret, id, files).map(
          (link) => ({ ...link, expiresAt: link.expiresAt.toISOString() }),
        ),
        invoiceUrl: invoiceable(order)
          ? invoiceUrl(deps.appOrigin, deps.secret, order.id)
          : null,
      };
    },

    /**
     * The file a download link opens, checked afresh: the link's
     * signature and expiry, then that its order still stands.
     */
    async download(token: string) {
      const claim = readDownloadToken(deps.secret, token);
      if (claim === "invalid")
        throw new HTTPException(404, {
          message: "This download link isn't valid",
        });
      const [found] = await db
        .select({ item: orderItems, order: orders })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(
          and(eq(orderItems.id, claim.itemId), eq(orders.id, claim.orderId)),
        );
      if (!found)
        throw new HTTPException(404, {
          message: "This download link isn't valid",
        });
      const { item, order } = found;
      // Where fresh links come from: the buyer's account, or for one who
      // checked out signed out, the shop (an admin resends them).
      if (claim.expired)
        throw new HTTPException(410, {
          message: order.userId
            ? "This download link has expired. Sign in and open the order in your account for a fresh one."
            : "This download link has expired. Reply to your order email and the shop will send fresh links.",
        });
      if (
        order.suspendedAt &&
        !order.cancelledAt &&
        order.status !== "refunded"
      )
        throw new HTTPException(410, {
          message:
            "A payment for this order is due, so its downloads are paused. Pay it from the order in your account and they open again.",
        });
      if (!downloadsOpen(order))
        throw new HTTPException(410, {
          message:
            "This order was cancelled or refunded, so its downloads are closed",
        });
      if (item.revokedAt)
        throw new HTTPException(410, {
          message: "This download was taken back with a refund",
        });
      const [file] = await downloadableItems(db, [item]);
      const mediaId = mediaIdOf(file?.file);
      const gone = () =>
        new HTTPException(410, {
          message:
            "This file is no longer available. Reply to your order email for help.",
        });
      const media = deps.media;
      if (!mediaId || !media) throw gone();
      const stored = await media.original(mediaId).catch(() => null);
      if (!stored) throw gone();
      return {
        mime: stored.mime,
        size: stored.size,
        filename: stored.row.filename,
        /** The file's bytes, opened only for a GET. */
        open: async () => {
          const body = await media.read(stored.key);
          if (!body) throw gone();
          return body;
        },
      };
    },

    /** For agents: how the store's orders stand, without who bought them. */
    async summary(days: number) {
      const since = new Date(Date.now() - days * 86_400_000);
      const [money, stages, recent] = await Promise.all([
        db
          .select({
            currency: orders.currency,
            orders: count(),
            revenue: sql<number>`coalesce(sum(${orders.total} - ${orders.amountRefunded}), 0)`,
            refunded: sql<number>`coalesce(sum(${orders.amountRefunded}), 0)`,
          })
          .from(orders)
          .where(
            and(
              inArray(orders.status, [
                "paid",
                "partially_refunded",
                "refunded",
              ]),
              sql`${orders.paidAt} >= ${since}`,
            ),
          )
          .groupBy(orders.currency),
        db
          .select({
            toFulfil: sql<number>`count(*) filter (where ${filterCondition("paid")})`,
            oversold: sql<number>`count(*) filter (where ${orders.oversold} and ${filterCondition("paid")})`,
            processing: sql<number>`count(*) filter (where ${orders.status} = 'processing')`,
          })
          .from(orders),
        db
          .select({
            order: orders,
            items: unitsOf(),
          })
          .from(orders)
          .where(notInArray(orders.status, abandoned))
          .orderBy(desc(orders.createdAt))
          .limit(10),
      ]);
      const [stage] = stages;
      return {
        days,
        paid: money.map((each) => ({
          currency: each.currency,
          orders: Number(each.orders),
          revenue: Number(each.revenue),
          refunded: Number(each.refunded),
        })),
        toFulfil: Number(stage?.toFulfil ?? 0),
        oversold: Number(stage?.oversold ?? 0),
        processing: Number(stage?.processing ?? 0),
        recent: recent.map(({ order, items }) => ({
          number: order.number,
          status: order.status,
          stage: stageOf(order),
          total: order.total,
          currency: order.currency,
          items: Number(items),
          createdAt: order.createdAt.toISOString(),
          admin: `/admin/store/orders/${encodeURIComponent(order.id)}`,
        })),
      };
    },
  };
}
export type OrderAdmin = ReturnType<typeof createOrderAdmin>;

/** Product ids → titles, for the funnel and agents. */
export async function productTitles(db: Database, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .select({ id: products.id, title: products.title })
    .from(products)
    .where(inArray(products.id, ids));
  return new Map(rows.map((each) => [each.id, each.title]));
}
