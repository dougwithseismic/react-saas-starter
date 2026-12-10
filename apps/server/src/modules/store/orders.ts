/*
 * The store's order writer (PRD 93, part B). Checkout makes an order
 * pending; from then on only Stripe's webhook changes it, through the
 * billing module's store listeners, inside the webhook's transaction (so a
 * replayed event changes nothing, and a failure rolls back for Stripe to
 * send again). Paying takes the stock, empties what was bought from the
 * cart, books test revenue, and after the commit records the purchase and
 * emails the confirmation. Refunds are kept by payment intent whatever the
 * order's state, so one Stripe sends before the payment still counts.
 *
 * A bundle's items (part D1) are lines under its line: paying grants each
 * (stock taken, a course opened for the buyer, a download linked), and a
 * refund in full takes them back. A plan in a bundle (part D2): paying
 * grants its months to the workspace, or the subscription checkout started
 * is the plan; taking it back ends the months now, or asks Stripe to end
 * the subscription once the transaction commits.
 */
import {
  addressLines,
  cartLimits,
  checkoutCompletePath,
  coursePath,
  escapeHtml,
  firstPeriodTitle,
  formatPrice,
  isAccountKind,
  isSelfGrantKind,
  type OrderGrantKind,
  type OrderStatus,
  type OrderTicket,
  orderPaid,
  type ProductKind,
  type PublicOrder,
  pagePath,
  shippingRates,
  storeSettingsDefaults,
  storeSettingsSchema,
  zoneFor,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  or,
  schema,
  sql,
} from "@repo/db";
import type Stripe from "stripe";
import type { Logger } from "../../lib/logger.js";
import type { EventStore } from "../analytics/store.js";
import type { TransactionalEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  StoreChargeRefunded,
  StorePlanInvoice,
  StorePlanSubscription,
  StoreSessionEvent,
} from "../billing/hooks.js";
import { grantPlan, lineGrants } from "../billing/plan-grants.js";
import type { BookingOrders } from "../bookings/service.js";
import type { TicketOrders } from "../events/tickets.js";
import type { Experiments } from "../experiments/service.js";
import type { LicenseOrders } from "../licenses/service.js";
import { paywallSaleConversion } from "../paywalls/attribution.js";
import {
  type CancelSubscription,
  endSubscription,
  loadBundles,
  picksOf,
  planOf,
  revokeGrants,
} from "./bundles.js";
import { lineText } from "./cart.js";
import { downloadUrl } from "./downloads.js";
import { invoiceable, invoiceUrl } from "./invoices.js";
import {
  type DownloadLink,
  downloadsPart,
  type LicenseKeyLine,
  licenseKeysPart,
  refundedEmail,
} from "./order-emails.js";
import {
  orderPlan,
  planLedger,
  planOrdersPaidBy,
  planPausedEmail,
  planTotals,
} from "./plan-orders.js";
import { recordOrderEvent } from "./timeline.js";

const {
  storeProducts: products,
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeCarts: carts,
  storeCartItems: cartItems,
  storePaymentRefunds: refunds,
  storeOrderInstalments: instalments,
  storeVariants: variants,
  storeDiscounts: discounts,
  storeSettings: settingsTable,
  courses,
} = schema;
type OrderRow = typeof orders.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;
type RefundRow = typeof refunds.$inferSelect;

/**
 * What's come back of an order, from what Stripe has said of its payment:
 * refunds (Stripe's total leaves chargebacks out) and lost chargebacks,
 * never more than the order's total.
 */
export function refundedOf(order: Pick<OrderRow, "total">, ledger: RefundRow) {
  const refunded = ledger.fullyRefunded ? order.total : ledger.refunded;
  return {
    amountRefunded: Math.min(order.total, refunded + ledger.disputed),
    amountDisputed: Math.min(order.total, ledger.disputed),
  };
}

const idOf = (value: string | { id: string } | null | undefined) =>
  value == null ? null : typeof value === "string" ? value : value.id;
const iso = (value: Date | null) => value?.toISOString() ?? null;

/**
 * The discount codes an order used as the buyer typed them: Stripe's own
 * ids (a promotion code or coupon that isn't one of the store's) are left
 * out.
 */
export const typedCodes = (codes: readonly string[]) =>
  codes.filter(
    (code) => !code.startsWith("promo_") && !code.startsWith("coupon:"),
  );

// A payment's paid and refunded events can arrive together, and neither
// sees the other's writes until it commits: the paid event reads the
// refunds before the refund's are in, and the refund looks for the paid
// order before it's paid, so the refund is lost by both. A lock per payment
// intent, held to the end of the webhook's transaction, makes the second
// wait for the first, as billing's lockInvoice does for an invoice.
async function lockPayment(
  tx: BillingTransaction,
  paymentIntentId: string | null,
) {
  if (paymentIntentId)
    await tx.execute(
      sql`select pg_advisory_xact_lock(93, hashtext(${paymentIntentId}))`,
    );
}

/** An order in its buyer's Account → Orders (part C). */
export const accountOrderUrl = (origin: string, orderId: string) =>
  `${origin}/account?tab=orders&order=${encodeURIComponent(orderId)}`;

/** The completion page's address for a session: what the email links to. */
export const completionUrl = (origin: string, sessionId: string) =>
  `${origin}${checkoutCompletePath}?session=${encodeURIComponent(sessionId)}`;

/**
 * Where an order's emails send its buyer: their Account → Orders, or for a
 * buyer who checked out signed out (no account to open), the order's
 * completion page.
 */
export const orderUrlFor = (
  origin: string,
  order: Pick<OrderRow, "id" | "userId" | "stripeSessionId">,
) =>
  order.userId
    ? accountOrderUrl(origin, order.id)
    : order.stripeSessionId
      ? completionUrl(origin, order.stripeSessionId)
      : origin;

/** The lines an order charged for: a bundle's items are inside its line. */
export const chargedLines = <T extends Pick<OrderItemRow, "bundleLineId">>(
  items: T[],
) => items.filter((item) => !item.bundleLineId);

/** What an order fulfilled when paid held, as its timeline says it. */
function fulfilledWords(kinds: readonly string[]) {
  const has = (kind: string) => kinds.includes(kind);
  const words = [
    has("plan") && "a plan",
    "a download",
    (has("plan") || has("course") || has("page")) && "a course",
    has("page") && "a page",
    has("ticket") && "a ticket",
    has("booking") && "a booking",
  ].filter((word): word is string => !!word);
  const last = words.pop();
  return `Fulfilled when paid: every item is ${words.length ? `${words.join(", ")} or ${last}` : last}`;
}

/**
 * Where an order's grants open: each published course it granted (bundled
 * or sold alone) by course id, and each published page it sold once (PRD
 * 94, part C) by its product's id.
 */
export async function grantLinks(
  runner: Pick<BillingTransaction, "select">,
  items: Pick<OrderItemRow, "courseId" | "kind" | "productId">[],
) {
  const ids = [
    ...new Set(items.flatMap((item) => (item.courseId ? [item.courseId] : []))),
  ];
  const pageProducts = [
    ...new Set(
      items.flatMap((item) =>
        item.kind === "page" && item.productId ? [item.productId] : [],
      ),
    ),
  ];
  const [courseRows, pageRows] = await Promise.all([
    ids.length
      ? runner
          .select({ id: courses.id, slug: courses.slug })
          .from(courses)
          .where(and(inArray(courses.id, ids), eq(courses.status, "published")))
      : [],
    pageProducts.length
      ? runner
          .select({ id: schema.storeProducts.id, slug: schema.pages.slug })
          .from(schema.storeProducts)
          .innerJoin(
            schema.pages,
            eq(schema.pages.id, schema.storeProducts.pageId),
          )
          .where(
            and(
              inArray(schema.storeProducts.id, pageProducts),
              isNotNull(schema.pages.published),
            ),
          )
      : [],
  ]);
  return new Map([
    ...courseRows.map((row) => [row.id, coursePath(row.slug)] as const),
    ...pageRows.map((row) => [row.id, pagePath(row.slug)] as const),
  ]);
}

/** When each prepaid plan line's term ends (part D2), or null once revoked. */
export const planEnds = (
  runner: Pick<BillingTransaction, "select">,
  items: Pick<OrderItemRow, "id" | "kind" | "months">[],
) =>
  lineGrants(
    runner,
    items.flatMap((item) =>
      item.kind === "plan" && item.months !== null ? [item.id] : [],
    ),
  );

/**
 * A bundle that started a subscription (part D2): the plan's first period,
 * which Stripe charged with the bundle, so the order's subtotal is more
 * than its lines.
 */
function firstPeriodOf(order: OrderRow, items: OrderItemRow[]) {
  const plan = items.find((item) => item.kind === "plan" && !item.months);
  if (!order.stripeSubscriptionId || !plan?.plan) return undefined;
  const lines = chargedLines(items).reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0,
  );
  return order.subtotal > lines
    ? { amount: order.subtotal - lines, plan: plan.plan }
    : undefined;
}

/**
 * An order as its buyer sees it: the lines charged, a bundle's with what
 * it granted and a course's or a page's with its page (`links`: what to open;
 * `ends`: when its prepaid plan terms end, part D2). Unknown codes and
 * coupons are left out. A payment plan's (PRD 126) totals are what's been
 * paid so far, and `plan` says how far it's got (`payUrl`: Stripe's page
 * to pay a missed payment, planPayUrl).
 */
export function publicOrder(
  order: OrderRow,
  items: OrderItemRow[],
  pricesIncludeTax: boolean,
  links = new Map<string, string>(),
  ends = new Map<string, Date | null>(),
  payUrl: string | null = null,
  // An event's tickets by their line (PRD 147, part B), orderTickets.
  tickets = new Map<string, OrderTicket[]>(),
): PublicOrder {
  const address = order.shippingAddress;
  const firstPeriod = firstPeriodOf(order, items);
  const plan = orderPlan(order, payUrl);
  return {
    id: order.id,
    number: order.number,
    status: order.status as OrderStatus,
    currency: order.currency,
    items: chargedLines(items).map((item) => {
      const parts = items.filter((each) => each.bundleLineId === item.id);
      // A page's link is keyed by its product, a course's by the course.
      const opens = item.kind === "page" ? item.productId : item.courseId;
      return {
        title: item.title,
        variantTitle: item.variantTitle,
        image: item.image,
        slug: null,
        kind: item.kind as ProductKind,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        total: item.unitPrice * item.quantity,
        ...(item.kind === "bundle"
          ? {
              includes: parts.map((part) => ({
                title: part.title,
                variantTitle: part.variantTitle,
                kind: part.kind as OrderGrantKind,
                quantity: part.quantity,
                revoked: !!part.revokedAt,
                href:
                  part.courseId && !part.revokedAt
                    ? (links.get(part.courseId) ?? null)
                    : null,
                ...(ends.has(part.id)
                  ? { endsAt: iso(ends.get(part.id) ?? null) }
                  : {}),
              })),
            }
          : {}),
        // Added at checkout as an order bump (PRD 126, part A1).
        ...(item.bump ? { bump: true } : {}),
        // A course sold alone (PRD 99, part C1) or a page sold once (PRD 94,
        // part C): its page while it stands.
        ...(isAccountKind(item.kind)
          ? {
              revoked: !!item.revokedAt,
              href:
                opens && !item.revokedAt ? (links.get(opens) ?? null) : null,
            }
          : {}),
        // An event's tickets (PRD 147, part B): one per attendee, each
        // with its page while it stands.
        ...(item.kind === "ticket"
          ? { revoked: !!item.revokedAt, tickets: tickets.get(item.id) ?? [] }
          : {}),
      };
    }),
    subtotal: order.subtotal,
    shipping: order.shipping,
    discount: order.discount,
    tax: order.tax,
    total: order.total,
    ...(firstPeriod ? { firstPeriod } : {}),
    ...(plan ? { plan } : {}),
    pricesIncludeTax,
    email: order.email,
    shippingAddress: address
      ? {
          ...address,
          line2: address.line2 ?? "",
          state: address.state ?? "",
        }
      : null,
    shippingRate: order.shippingRate,
    promotionCodes: typedCodes(order.promotionCodes),
    paidAt: iso(order.paidAt),
    createdAt: order.createdAt.toISOString(),
  };
}

/** The confirmation email's text and HTML, with any download links. */
export function confirmationEmail(
  order: PublicOrder,
  name: string,
  downloads: DownloadLink[] = [],
  /** Checked out signed out: no account to find fresh links in. */
  guest = false,
  /** Its license keys (PRD 150), one per unit of a product that issues them. */
  licenses: LicenseKeyLine[] = [],
  /** Its invoice's page (PRD 147, part C3), when it was paid in one payment. */
  invoice: string | null = null,
) {
  const money = (amount: number) => formatPrice(amount, order.currency);
  const rows: [string, string][] = [
    ...order.items.map(
      (item) =>
        [
          item.includes?.length
            ? `${lineText(item)}, with ${item.includes.map((part) => (part.kind === "course" || part.kind === "plan" ? part.title : lineText(part))).join(", ")}`
            : lineText(item),
          money(item.total),
        ] as [string, string],
    ),
    ...(order.firstPeriod
      ? [
          [
            firstPeriodTitle(order.firstPeriod.plan),
            money(order.firstPeriod.amount),
          ] as [string, string],
        ]
      : []),
    ["Subtotal", money(order.subtotal)],
    ...(order.discount
      ? [["Discount", `−${money(order.discount)}`] as [string, string]]
      : []),
    ...(order.shippingAddress || order.shipping
      ? [
          [
            order.shippingRate
              ? `Shipping (${order.shippingRate})`
              : "Shipping",
            order.shipping ? money(order.shipping) : "Free",
          ] as [string, string],
        ]
      : []),
    ...(order.tax
      ? [
          [
            order.pricesIncludeTax ? "Including tax" : "Tax",
            money(order.tax),
          ] as [string, string],
        ]
      : []),
    [order.plan ? "Paid today" : "Total", money(order.total)],
    // A payment plan (PRD 126): what's still to come.
    ...(order.plan && order.plan.paid < order.plan.payments
      ? [
          [
            `Then ${order.plan.payments - order.plan.paid} monthly ${order.plan.payments - order.plan.paid === 1 ? "payment" : "payments"} of`,
            money(order.plan.amount),
          ] as [string, string],
        ]
      : []),
  ];
  const address = order.shippingAddress
    ? addressLines(order.shippingAddress)
    : [];
  const files = downloadsPart(downloads, guest);
  const keys = licenseKeysPart(licenses, guest);
  const body = [
    `Thanks for your order, ${name}. Here's what you bought.`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(address.length ? ["", "Shipping to:", ...address] : []),
    ...(invoice ? ["", `Your invoice, to view or print: ${invoice}`] : []),
    ...files.body,
    ...keys.body,
  ].join("\n");
  const html = [
    `<p>Thanks for your order, ${escapeHtml(name)}. Here's what you bought.</p>`,
    '<table role="presentation" cellpadding="6" style="border-collapse:collapse;width:100%">',
    ...rows.map(
      ([label, value], index) =>
        `<tr${index === rows.length - 1 ? ' style="font-weight:600;border-top:1px solid #ddd"' : ""}><td>${escapeHtml(label)}</td><td style="text-align:right">${escapeHtml(value)}</td></tr>`,
    ),
    "</table>",
    ...(address.length
      ? [`<p>Shipping to:<br>${address.map(escapeHtml).join("<br>")}</p>`]
      : []),
    ...(invoice
      ? [
          `<p><a href="${escapeHtml(invoice)}">View or print your invoice</a></p>`,
        ]
      : []),
    files.html,
    keys.html,
  ].join("");
  return { subject: `Order #${order.number} confirmed`, body, html };
}

export type OrderWriterDeps = {
  appOrigin: string;
  events?: Pick<EventStore, "enqueue">;
  /** Sends the confirmation; unset or unconfigured, it's logged and skipped. */
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  emailReady?: boolean;
  experiments?: Pick<Experiments, "creditOrder" | "refundOrder">;
  logger?: Pick<Logger, "info" | "warn">;
  /** The app's `order.paid` event (PRD 105), inside this transaction. */
  onPaid?: (
    tx: BillingTransaction,
    paid: { order: PublicOrder; name: string | null; userId: string | null },
    context: BillingHookContext,
  ) => Promise<void>;
  /** The app's `order.refunded` event, each time what came back changes. */
  onRefunded?: (
    tx: BillingTransaction,
    refunded: { order: OrderRow; reason: "refund" | "chargeback" },
    context: BillingHookContext,
  ) => Promise<void>;
  /**
   * The app's `order.fulfilled` event (part C), for an order of downloads
   * only, which paying fulfils.
   */
  onFulfilled?: (
    tx: BillingTransaction,
    fulfilled: {
      order: PublicOrder;
      trackingNumber: string;
      trackingUrl: string;
      fulfilledAt: Date;
      by: null;
    },
    context: BillingHookContext,
  ) => Promise<void>;
  /** Signs digital items' download links (part C); unset, none are sent. */
  downloadSecret?: string;
  /**
   * Opens the courses a paid order granted for its buyer: a bundle's (part
   * D1) and one sold alone (PRD 99, part C1), each with how it came. Their
   * enrolment, inside this transaction. Access itself comes from the
   * order's line, so the enrolment is a record (progress, emails).
   */
  enrolCourses?: (
    tx: BillingTransaction,
    input: {
      userId: string;
      courses: { courseId: string; source: "bundle" | "purchase" }[];
    },
    context: BillingHookContext,
  ) => Promise<void>;
  /**
   * Notes on the order's timeline that the confirmation went, once it has
   * (after the webhook's transaction): unset, nothing is noted.
   */
  db?: Database;
  /**
   * Ends the subscription a bundle started (part D2) when Stripe's refund
   * or lost chargeback takes the whole order back: Stripe's call, after
   * the webhook's transaction. Unset, it's noted for someone to end.
   */
  cancelSubscription?: CancelSubscription | null;
  /**
   * Voids a payment plan's open invoice once Stripe has stopped the plan
   * short (PRD 126), so its pay link can't take money: Stripe's call, after
   * the webhook's transaction. Unset, it's logged.
   */
  voidInvoice?: VoidInvoice | null;
  /**
   * Tickets (PRD 147, part B): a paid order's tickets made valid, or void
   * and refunded when their event filled first, inside this transaction.
   */
  tickets?: TicketOrders;
  /**
   * License keys (PRD 150): a paid order's keys made, one per unit of a
   * product that issues them, and a fully refunded order's revoked, inside
   * this transaction. The confirmation lists them.
   */
  licenses?: LicenseOrders;
  /**
   * Bookings (PRD 153): a paid booking's slot confirmed, or cancelled and
   * refunded when someone took it first, inside this transaction.
   */
  bookings?: BookingOrders;
};

export type VoidInvoice = (input: {
  invoiceId: string;
  idempotencyKey: string;
}) => Promise<void>;

/**
 * The lines of an order whose product has a file to download, with the
 * file: only digital items count, and none a refund took back (part D1).
 */
export async function downloadableItems<
  T extends Pick<OrderItemRow, "productId" | "kind"> & {
    revokedAt?: Date | null;
  },
>(runner: Pick<BillingTransaction, "select">, all: T[]) {
  const items = all.filter((item) => !item.revokedAt);
  const ids = [
    ...new Set(
      items.flatMap((item) =>
        item.kind === "digital" && item.productId ? [item.productId] : [],
      ),
    ),
  ];
  if (!ids.length) return [];
  const files = await runner
    .select({ id: products.id, download: products.download })
    .from(products)
    .where(inArray(products.id, ids));
  const fileOf = new Map(files.map((row) => [row.id, row.download]));
  return items.flatMap((item) => {
    const file = item.productId ? fileOf.get(item.productId) : undefined;
    return item.kind === "digital" && file ? [{ item, file }] : [];
  });
}

/** Signed links for those lines, as an email or Account → Orders shows them. */
export function downloadLinks(
  origin: string,
  secret: string,
  orderId: string,
  lines: { item: Pick<OrderItemRow, "id" | "title" | "variantTitle"> }[],
  now = new Date(),
): DownloadLink[] {
  return lines.map(({ item }) => ({
    title: item.variantTitle
      ? `${item.title} (${item.variantTitle})`
      : item.title,
    ...downloadUrl(origin, secret, { orderId, itemId: item.id }, now),
  }));
}

/** Stripe's address on a session, as an order keeps it. */
function shippingOf(session: Stripe.Checkout.Session) {
  // Before API version 2025-03-31 it sat on the session itself.
  const legacy = session as unknown as {
    shipping_details?: Stripe.Checkout.Session.CollectedInformation.ShippingDetails | null;
  };
  const details =
    session.collected_information?.shipping_details ??
    legacy.shipping_details ??
    null;
  if (!details?.address) return null;
  const address = details.address;
  return {
    name: details.name ?? "",
    line1: address.line1 ?? "",
    line2: address.line2 ?? null,
    city: address.city ?? "",
    state: address.state ?? null,
    postalCode: address.postal_code ?? "",
    country: address.country ?? "",
  } satisfies NonNullable<OrderRow["shippingAddress"]>;
}

/**
 * A business buyer's details on a session (PRD 147, part C3): the name and
 * first tax ID Stripe's tax ID collection took, and the billing address
 * when it has a street (a card's country and postcode alone aren't one).
 */
export function businessOf(session: Stripe.Checkout.Session) {
  const details = session.customer_details;
  const company =
    details?.business_name?.trim() ||
    session.collected_information?.business_name?.trim() ||
    null;
  const id = details?.tax_ids?.find((each) => each.value?.trim());
  const address = details?.address;
  return {
    buyerCompany: company,
    buyerTaxId: id?.value ? { type: id.type, value: id.value.trim() } : null,
    billingAddress: address?.line1
      ? ({
          line1: address.line1,
          line2: address.line2 ?? null,
          city: address.city ?? "",
          state: address.state ?? null,
          postalCode: address.postal_code ?? "",
          country: address.country ?? "",
        } satisfies NonNullable<OrderRow["billingAddress"]>)
      : null,
  };
}

/**
 * The store's listeners on Stripe's webhook. The only code that marks an
 * order paid, failed, expired or refunded.
 */
export function storeOrderHooks(deps: OrderWriterDeps): BillingHooks {
  const logger = deps.logger;

  async function settingsIn(tx: BillingTransaction) {
    const [row] = await tx
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, "store"));
    return (
      (row && storeSettingsSchema.safeParse(row).data) ?? storeSettingsDefaults
    );
  }

  /**
   * The session's discounts as the codes Discounts made: by coupon (what
   * checkout sends), or by promotion code for a session from before.
   */
  async function codesOf(
    tx: BillingTransaction,
    session: Stripe.Checkout.Session,
  ) {
    const applied = (session.discounts ?? []).flatMap((discount) => {
      const coupon = idOf(discount.coupon);
      const promotion = idOf(discount.promotion_code);
      return coupon || promotion ? [{ coupon, promotion }] : [];
    });
    if (!applied.length) return [];
    const coupons = applied.flatMap((each) =>
      each.coupon ? [each.coupon] : [],
    );
    const promotions = applied.flatMap((each) =>
      each.promotion ? [each.promotion] : [],
    );
    const known = await tx
      .select({
        coupon: discounts.stripeCouponId,
        promotion: discounts.stripePromotionCodeId,
        code: discounts.code,
      })
      .from(discounts)
      .where(
        or(
          coupons.length
            ? inArray(discounts.stripeCouponId, coupons)
            : sql`false`,
          promotions.length
            ? inArray(discounts.stripePromotionCodeId, promotions)
            : sql`false`,
        ),
      );
    return applied.map(
      (each) =>
        known.find(
          (row) =>
            (each.coupon && row.coupon === each.coupon) ||
            (each.promotion && row.promotion === each.promotion),
        )?.code ??
        // Not one of the store's: kept for the record, never shown.
        each.promotion ??
        `coupon:${each.coupon}`,
    );
  }

  /**
   * A paid order brought up to date with its payment's refunds: partly or
   * fully refunded. Returns the order as it is now, and whether it changed.
   */
  async function applyRefunds(
    tx: BillingTransaction,
    order: OrderRow,
    ledger: RefundRow,
  ) {
    const back = refundedOf(order, ledger);
    if (
      back.amountRefunded === order.amountRefunded &&
      back.amountDisputed === order.amountDisputed
    )
      return { order, changed: false };
    const [updated] = await tx
      .update(orders)
      .set({
        ...back,
        status:
          back.amountRefunded >= order.total
            ? "refunded"
            : back.amountRefunded > 0
              ? "partially_refunded"
              : order.status,
        refundedAt: ledger.refundedAt,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();
    return { order: updated ?? order, changed: true };
  }

  /** A payment's refunds, or a payment plan's (PRD 126) across its payments. */
  async function ledgerOf(
    tx: BillingTransaction,
    order: OrderRow,
  ): Promise<RefundRow | null> {
    if (order.instalments) return planLedger(tx, order.id);
    if (!order.stripePaymentIntentId) return null;
    const [ledger] = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.paymentIntentId, order.stripePaymentIntentId));
    return ledger ?? null;
  }

  /** A payment plan's order totalled from its paid payments (PRD 126). */
  async function syncPlanTotals(tx: BillingTransaction, order: OrderRow) {
    const totals = await planTotals(tx, order.id);
    if (
      !totals.paid ||
      (totals.paid === order.instalmentsPaid &&
        totals.total === order.total &&
        totals.subtotal === order.subtotal &&
        totals.tax === order.tax)
    )
      return order;
    const [updated] = await tx
      .update(orders)
      .set({
        subtotal: totals.subtotal,
        tax: totals.tax,
        total: totals.total,
        instalmentsPaid: totals.paid,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();
    return updated ?? order;
  }

  /** Whether an order's grants have been taken back: refunded or cancelled. */
  const takenBack = (order: OrderRow) =>
    order.status === "refunded" || !!order.cancelledAt;

  /** A payment plan paused: what it bought closes until it's paid. */
  async function suspendPlan(
    tx: BillingTransaction,
    order: OrderRow,
    at: Date,
    message: string,
  ) {
    const [updated] = await tx
      .update(orders)
      .set({ suspendedAt: at, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    await recordOrderEvent(tx, {
      orderId: order.id,
      kind: "plan",
      message,
      at,
    });
    return updated ?? order;
  }

  /**
   * A failed payment's items back in the cart they left when it started
   * settling, if that cart is still there.
   */
  async function putBack(tx: BillingTransaction, order: OrderRow) {
    if (!order.cartId) return;
    const [cart] = await tx
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.id, order.cartId), gt(carts.expiresAt, sql`now()`)))
      .for("update");
    if (!cart) return;
    const all = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.position));
    const lines = chargedLines(all);
    const back = new Map<
      string,
      { quantity: number; price: number; choices: Record<string, string> }
    >();
    // A bundle's picks, from its items' lines.
    const bundles = await loadBundles(
      tx,
      lines.flatMap((line) =>
        line.kind === "bundle" && line.productId ? [line.productId] : [],
      ),
    );
    const picksIn = (line: OrderItemRow) =>
      picksOf(
        bundles.get(line.productId ?? "") ?? [],
        all.filter((part) => part.bundleLineId === line.id),
      );
    for (const line of lines)
      if (line.variantId)
        back.set(line.variantId, {
          quantity: (back.get(line.variantId)?.quantity ?? 0) + line.quantity,
          price: line.unitPrice,
          choices: line.kind === "bundle" ? picksIn(line) : {},
        });
    if (!back.size) return;
    // The larger quantity when it's in the cart again, as carts join.
    await tx
      .insert(cartItems)
      .values(
        [...back].map(([variantId, line]) => ({
          cartId: cart.id,
          variantId,
          quantity: Math.min(line.quantity, cartLimits.quantity),
          seenPrice: line.price,
          choices: line.choices,
        })),
      )
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.variantId],
        set: {
          quantity: sql`greatest(${cartItems.quantity}, excluded.quantity)`,
        },
      });
    await tx
      .update(carts)
      .set({ updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }

  /** What an order bought, out of the cart it came from. */
  async function takeFromCart(
    tx: BillingTransaction,
    order: OrderRow,
    items: {
      variantId: string | null;
      quantity: number;
      bundleLineId: string | null;
    }[],
  ) {
    if (!order.cartId) return;
    const bought = new Map<string, number>();
    // The cart had the bundle, not its items.
    for (const item of chargedLines(items))
      if (item.variantId)
        bought.set(
          item.variantId,
          (bought.get(item.variantId) ?? 0) + item.quantity,
        );
    for (const [variantId, quantity] of bought) {
      const where = and(
        eq(cartItems.cartId, order.cartId),
        eq(cartItems.variantId, variantId),
      );
      await tx
        .update(cartItems)
        .set({ quantity: sql`${cartItems.quantity} - ${quantity}` })
        .where(where);
      await tx
        .delete(cartItems)
        .where(and(where, sql`${cartItems.quantity} <= 0`));
    }
  }

  async function pay(
    tx: BillingTransaction,
    order: OrderRow,
    event: StoreSessionEvent,
    context: BillingHookContext,
  ) {
    const session = event.session;
    const settings = await settingsIn(tx);
    let items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.position));
    const address = shippingOf(session);
    const shipping = session.shipping_cost?.amount_total ?? 0;
    // The rate's name: the one offered at that price where it ships.
    const zone = order.country
      ? zoneFor(settings.shippingZones, order.country)
      : null;
    const rate =
      address && zone
        ? (shippingRates(zone, order.subtotal).find(
            (each) =>
              each.amount ===
              (session.shipping_cost?.amount_subtotal ?? shipping),
          )?.name ?? null)
        : null;
    // The codes Stripe's coupons say; a ticket order (PRD 147, part B2a)
    // pays with a coupon made for it alone, none of the store's, so the
    // code it was checked against, kept when it was made, stands.
    const stripeCodes = await codesOf(tx, session);
    const typed =
      order.promotionCodes.length &&
      stripeCodes.every((code) => code.startsWith("coupon:"))
        ? order.promotionCodes
        : stripeCodes;
    const [paid] = await tx
      .update(orders)
      .set({
        status: "paid",
        stripeSessionId: session.id,
        // A bundle that started a subscription (part D2) is paid by its
        // first invoice's payment, looked up before the transaction.
        stripePaymentIntentId: event.paymentIntentId,
        stripeSubscriptionId: idOf(session.subscription),
        stripeInvoiceId: idOf(session.invoice),
        subtotal: session.amount_subtotal ?? order.subtotal,
        shipping,
        discount: session.total_details?.amount_discount ?? 0,
        tax: session.total_details?.amount_tax ?? 0,
        total: session.amount_total ?? order.total,
        email: session.customer_details?.email ?? order.email,
        name: session.customer_details?.name ?? address?.name ?? null,
        phone: session.customer_details?.phone ?? null,
        shippingAddress: address,
        shippingRate: rate,
        ...businessOf(session),
        promotionCodes: typed,
        reservedUntil: null,
        stripeEventAt: event.at,
        paidAt: event.at,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();
    if (!paid) return;
    // A payment plan (PRD 126): the checkout paid its first invoice, which
    // is its first payment. Its invoice.paid event may have come first.
    const firstInvoice = idOf(session.invoice);
    if (paid.instalments && firstInvoice)
      await tx
        .insert(instalments)
        .values({
          invoiceId: firstInvoice,
          orderId: paid.id,
          paymentIntentId: event.paymentIntentId,
          status: "paid",
          amount: paid.total,
          subtotal: paid.subtotal,
          tax: paid.tax,
          paidAt: event.at,
          stripeEventAt: event.at,
        })
        .onConflictDoUpdate({
          target: instalments.invoiceId,
          // A card declined inside Checkout recorded this invoice as failed
          // (no tax, no paid time) before another card paid it; its paid
          // event then finds it paid and is skipped, so the paid figures go
          // in here. One its invoice.paid recorded first keeps Stripe's.
          set: {
            status: "paid",
            paymentIntentId: sql`coalesce(${instalments.paymentIntentId}, excluded.payment_intent_id)`,
            amount: sql`case when ${instalments.status} = 'paid' then ${instalments.amount} else excluded.amount end`,
            subtotal: sql`case when ${instalments.status} = 'paid' then ${instalments.subtotal} else excluded.subtotal end`,
            tax: sql`case when ${instalments.status} = 'paid' then ${instalments.tax} else excluded.tax end`,
            paidAt: sql`coalesce(${instalments.paidAt}, excluded.paid_at)`,
          },
        });
    // The stock it took, never below zero. A product deleted since has no
    // variant left to take from. An item that holds stock finding fewer
    // left than it took is an oversell (an admin counted less, or a hold
    // that should have ended didn't): the order is flagged for someone to
    // sort out, rather than the shortfall going unnoticed.
    const taken = new Map<string, { quantity: number; holds: boolean }>();
    for (const item of items)
      if (item.variantId && item.tracked)
        taken.set(item.variantId, {
          quantity: (taken.get(item.variantId)?.quantity ?? 0) + item.quantity,
          holds: (taken.get(item.variantId)?.holds ?? false) || item.holds,
        });
    const shelf = taken.size
      ? await tx
          .select({ id: variants.id, stock: variants.stock })
          .from(variants)
          .where(inArray(variants.id, [...taken.keys()]))
          .orderBy(asc(variants.id))
          .for("update")
      : [];
    const short: { variantId: string; stock: number; quantity: number }[] = [];
    for (const { id, stock } of shelf) {
      const take = taken.get(id);
      if (!take) continue;
      if (take.holds && stock < take.quantity)
        short.push({ variantId: id, stock, quantity: take.quantity });
      await tx
        .update(variants)
        .set({ stock: sql`greatest(${variants.stock} - ${take.quantity}, 0)` })
        .where(eq(variants.id, id));
      // What each line really took, in line order, so cancelling puts back
      // only that (part C): a short shelf gives the first lines theirs.
      let left = Math.min(Math.max(stock, 0), take.quantity);
      for (const item of items) {
        if (item.variantId !== id || !item.tracked) continue;
        const got = Math.min(item.quantity, left);
        left -= got;
        await tx
          .update(orderItems)
          .set({ stockTaken: got })
          .where(eq(orderItems.id, item.id));
      }
    }
    let now: OrderRow = paid.instalments
      ? await syncPlanTotals(tx, paid)
      : paid;
    if (short.length) {
      logger?.warn(
        { orderId: paid.id, number: paid.number, short },
        "A paid order took more stock than was left; it's marked oversold",
      );
      const [flagged] = await tx
        .update(orders)
        .set({ oversold: true })
        .where(eq(orders.id, paid.id))
        .returning();
      now = flagged ?? now;
    }
    // A payment that settled later took its items out already.
    if (order.status === "pending") await takeFromCart(tx, order, items);
    await deps.experiments?.creditOrder(tx, {
      orderId: paid.id,
      visitorId: paid.visitorId,
      userId: paid.userId,
      amountPaid: paid.total,
      tax: paid.tax,
      currency: paid.currency,
      paidAt: event.at,
    });
    // Refunds Stripe sent before this: an order refunded in full before it
    // was paid ends refunded.
    const ledger = await ledgerOf(tx, now);
    if (ledger) {
      now = (await applyRefunds(tx, now, ledger)).order;
      await refundTests(tx, now, ledger);
    }
    // Its courses open for the buyer, a bundle's (part D1) and one sold
    // alone (PRD 99, part C1), unless it's already all come back. A buyer
    // signed out at checkout can't have one: a course needs an account.
    const granted = new Map<string, "bundle" | "purchase">();
    for (const item of items)
      if (item.courseId && !granted.has(item.courseId))
        granted.set(item.courseId, item.bundleLineId ? "bundle" : "purchase");
    if (now.userId && granted.size && now.status !== "refunded")
      await deps.enrolCourses?.(
        tx,
        {
          userId: now.userId,
          courses: [...granted].map(([courseId, source]) => ({
            courseId,
            source,
          })),
        },
        context,
      );
    // Its plan's months go to the workspace checkout named (part D2), one
    // term per line, after any it has running of the same plan.
    if (now.organizationId && now.status !== "refunded")
      for (const item of items) {
        const plan = item.kind === "plan" ? planOf(item) : null;
        if (!plan?.months) continue;
        await grantPlan(tx, {
          organizationId: now.organizationId,
          plan: plan.plan,
          months: plan.months,
          orderId: now.id,
          orderItemId: item.id,
          at: event.at,
        });
      }
    await revokeIfRefunded(tx, now, event.at, context);
    // Tickets: valid now, or void (their lines taken back) when the event
    // filled while this was being paid.
    if (deps.tickets && items.some((item) => item.kind === "ticket")) {
      await deps.tickets.issue(tx, now, context);
      items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id))
        .orderBy(asc(orderItems.position));
    }
    // Bookings (PRD 153): confirmed now, or cancelled (their line taken
    // back) when the slot went while this was being paid.
    if (deps.bookings && items.some((item) => item.kind === "booking")) {
      await deps.bookings.issue(tx, now, context);
      items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id))
        .orderBy(asc(orderItems.position));
    }
    // License keys (PRD 150), one per unit of a product that issues them,
    // unless it's all come back already.
    const licenses =
      deps.licenses && now.status !== "refunded"
        ? await deps.licenses.issue(tx, now, items, event.at)
        : [];
    await recordOrderEvent(tx, {
      orderId: now.id,
      kind: "paid",
      message: `Paid ${formatPrice(now.total, now.currency)} through Stripe`,
      at: event.at,
    });
    // Downloads only, each with its file (and courses, which open now):
    // paying delivers them, so the order is fulfilled now (part C). A
    // bundle's line is what its items are.
    const files = await downloadableItems(tx, items);
    const delivered = new Set(files.map((file) => file.item.id));
    const goods = items.filter(
      (item) =>
        item.kind !== "bundle" &&
        !(
          (item.kind === "ticket" || item.kind === "booking") &&
          item.revokedAt
        ),
    );
    if (
      goods.length &&
      goods.every(
        (item) =>
          isSelfGrantKind(item.kind) ||
          item.kind === "plan" ||
          delivered.has(item.id),
      ) &&
      !now.fulfilledAt
    ) {
      const [fulfilled] = await tx
        .update(orders)
        .set({ fulfilledAt: event.at, updatedAt: new Date() })
        .where(eq(orders.id, now.id))
        .returning();
      now = fulfilled ?? now;
      await recordOrderEvent(tx, {
        orderId: now.id,
        kind: "fulfilled",
        message: fulfilledWords(goods.map((item) => item.kind)),
        at: event.at,
      });
    }
    const shown = publicOrder(
      now,
      items,
      settings.pricesIncludeTax,
      await grantLinks(tx, items),
      await planEnds(tx, items),
    );
    await deps.onPaid?.(
      tx,
      { order: shown, name: now.name, userId: now.userId },
      context,
    );
    if (now.fulfilledAt)
      await deps.onFulfilled?.(
        tx,
        {
          order: shown,
          trackingNumber: "",
          trackingUrl: "",
          fulfilledAt: now.fulfilledAt,
          by: null,
        },
        context,
      );
    const links = deps.downloadSecret
      ? downloadLinks(deps.appOrigin, deps.downloadSecret, now.id, files)
      : [];
    // Bought through a paywall's Buy (PRD 94, part C): that paywall's
    // conversion, with what its products sold for.
    const fromPaywall = paywallSaleConversion(paid, items);
    context.afterCommit(() => {
      void deps.events?.enqueue([
        ...(fromPaywall
          ? [
              {
                name: "paywall_converted",
                source: "server" as const,
                visitorId: paid.visitorId,
                userId: paid.userId,
                sessionId: null,
                path: null,
                referrer: null,
                properties: fromPaywall,
                occurredAt: event.at,
              },
            ]
          : []),
        {
          name: "store.purchased",
          source: "server",
          visitorId: paid.visitorId,
          userId: paid.userId,
          sessionId: null,
          path: null,
          referrer: null,
          properties: {
            order: paid.id,
            amount: paid.total,
            currency: paid.currency,
            items: shown.items.reduce((sum, item) => sum + item.quantity, 0),
          },
          occurredAt: event.at,
        },
      ]);
      void confirm(shown, now, session.id, links, licenses);
    });
  }

  /**
   * An order refunded in full takes back what it granted: its bundles'
   * items (part D1) and a course sold alone (PRD 99, part C1). Courses
   * close and downloads stop; any other grant of the same course (a plan,
   * another order) still opens it. Stock stays, as for its other lines.
   * A plan's months end now, and the subscription it started is ended at
   * Stripe now, not at the period's end: the period was refunded (part D2).
   */
  async function revokeIfRefunded(
    tx: BillingTransaction,
    order: OrderRow,
    at: Date,
    context: BillingHookContext,
  ) {
    if (order.status !== "refunded") return;
    // Its license keys stop working (PRD 150); a partial refund leaves them.
    await deps.licenses?.revoke(tx, order, at, context);
    const { cancel: bundled } = await revokeGrants(tx, {
      orderId: order.id,
      ids: null,
      why: "Refunded in full",
      at,
    });
    // A payment plan refunded in full (PRD 126): its payments still to
    // come are cancelled.
    const cancel =
      bundled ??
      (order.instalments &&
      !order.planEndedAt &&
      order.instalmentsPaid < order.instalments
        ? order.stripeSubscriptionId
        : null);
    if (cancel)
      context.afterCommit(
        () =>
          void endSubscription(
            { cancel: deps.cancelSubscription, db: deps.db, logger },
            order.id,
            cancel,
          ),
      );
  }

  /**
   * Voids a stopped plan's open invoices at Stripe. One it can't void is
   * logged: a payment on it later is kept and flagged to refund.
   */
  async function voidInvoices(orderId: string, invoiceIds: string[]) {
    for (const invoiceId of invoiceIds)
      try {
        if (!deps.voidInvoice) throw new Error("Stripe isn't set up");
        await deps.voidInvoice({
          invoiceId,
          idempotencyKey: `store-plan-void-${invoiceId}`,
        });
      } catch (error) {
        logger?.warn(
          {
            orderId,
            invoiceId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A stopped payment plan's open invoice wasn't voided: void it in Stripe",
        );
      }
  }

  /** Tells the buyer a plan's payment failed for good, so it's paused. */
  async function planPaused(
    row: OrderRow,
    input: { payment: number; amount: number; payUrl: string | null },
  ) {
    if (!row.email) return;
    if (!deps.sendEmail || !deps.emailReady) {
      logger?.info(
        { orderId: row.id, number: row.number },
        "Payment plan email skipped: email isn't set up",
      );
      return;
    }
    const name = row.name?.split(" ")[0] || "there";
    try {
      await deps.sendEmail({
        kind: "order",
        email: row.email,
        name,
        url: orderUrlFor(deps.appOrigin, row),
        ...planPausedEmail(row, input, name),
      });
    } catch (error) {
      logger?.warn(
        {
          orderId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "The payment plan email wasn't sent",
      );
      return;
    }
    await noteEmail(
      row,
      `Emailed ${row.email} that payment ${input.payment} of ${row.instalments} didn't go through`,
    );
  }

  /** A payment's refunds taken out of the tests' revenue, as Stripe's events would. */
  async function refundTests(
    tx: BillingTransaction,
    order: OrderRow,
    ledger: RefundRow,
  ) {
    const common = {
      eventId: ledger.lastEventId,
      amount: order.total,
      currency: ledger.currency,
      refundedAt: ledger.refundedAt,
    };
    if (ledger.refunded > 0 || ledger.fullyRefunded)
      await deps.experiments?.refundOrder(tx, order.id, {
        ...common,
        reason: "refund",
        amountRefunded: ledger.refunded,
        fullyRefunded: ledger.fullyRefunded,
      });
    if (ledger.disputed > 0)
      await deps.experiments?.refundOrder(tx, order.id, {
        ...common,
        reason: "chargeback",
        amountRefunded: ledger.disputed,
        fullyRefunded: false,
      });
  }

  async function confirm(
    order: PublicOrder,
    row: OrderRow,
    sessionId: string,
    links: DownloadLink[],
    licenses: LicenseKeyLine[] = [],
  ) {
    if (!row.email) return;
    if (!deps.sendEmail || !deps.emailReady) {
      logger?.info(
        { orderId: row.id, number: row.number },
        "Order confirmation skipped: email isn't set up",
      );
      return;
    }
    const name = row.name?.split(" ")[0] || "there";
    const email = confirmationEmail(
      order,
      name,
      links,
      !row.userId,
      licenses,
      deps.downloadSecret && invoiceable(row)
        ? invoiceUrl(deps.appOrigin, deps.downloadSecret, row.id)
        : null,
    );
    try {
      await deps.sendEmail({
        kind: "order",
        email: row.email,
        name,
        url: completionUrl(deps.appOrigin, sessionId),
        ...email,
      });
    } catch (error) {
      logger?.warn(
        {
          orderId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "The order confirmation wasn't sent",
      );
      return;
    }
    // Only now is it true that the links went out.
    await noteEmail(
      row,
      links.length
        ? `Emailed the confirmation, with ${links.length === 1 ? "the download link" : `${links.length} download links`}, to ${row.email}`
        : `Emailed the confirmation to ${row.email}`,
    );
  }

  /** An email that went, on the order's timeline; a failure is only logged. */
  async function noteEmail(row: OrderRow, message: string) {
    if (!deps.db) return;
    await recordOrderEvent(deps.db, {
      orderId: row.id,
      kind: "email",
      message,
    }).catch((error: unknown) =>
      logger?.warn(
        {
          orderId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "An order email went but isn't on its timeline",
      ),
    );
  }

  /** Tells the buyer what came back (part C), when the email is set up. */
  async function refunded(row: OrderRow, amount: number) {
    if (!row.email) return;
    if (!deps.sendEmail || !deps.emailReady) {
      logger?.info(
        { orderId: row.id, number: row.number },
        "Refund email skipped: email isn't set up",
      );
      return;
    }
    const name = row.name?.split(" ")[0] || "there";
    try {
      await deps.sendEmail({
        kind: "order",
        email: row.email,
        name,
        url: orderUrlFor(deps.appOrigin, row),
        ...refundedEmail(row, amount, row.amountRefunded, name),
      });
    } catch (error) {
      logger?.warn(
        {
          orderId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "The refund email wasn't sent",
      );
      return;
    }
    await noteEmail(
      row,
      `Emailed ${row.email} that ${formatPrice(amount, row.currency)} was refunded`,
    );
  }

  async function lockedOrder(
    tx: BillingTransaction,
    session: Stripe.Checkout.Session,
  ) {
    const orderId = session.metadata?.storeOrderId ?? "";
    const [order] = await tx
      .select()
      .from(orders)
      .where(or(eq(orders.id, orderId), eq(orders.stripeSessionId, session.id)))
      .for("update")
      .limit(1);
    return order ?? null;
  }

  const close = (status: OrderStatus, at: Date) => ({
    status,
    reservedUntil: null,
    closedAt: at,
    stripeEventAt: at,
    updatedAt: new Date(),
  });

  return {
    storeSession: [
      async (event, tx, context) => {
        await lockPayment(tx, event.paymentIntentId);
        const order = await lockedOrder(tx, event.session);
        if (!order) {
          logger?.warn(
            { eventId: event.eventId, sessionId: event.session.id },
            "Stripe sent a store session for an order that doesn't exist; it was skipped",
          );
          return;
        }
        const status = order.status as OrderStatus;
        // Paid once: a replay, or a late expiry, changes nothing.
        if (orderPaid(status)) return;
        const session = event.session;
        if (
          (event.kind === "completed" &&
            (session.payment_status === "paid" ||
              session.payment_status === "no_payment_required")) ||
          event.kind === "async_payment_succeeded"
        )
          return pay(tx, order, event, context);
        if (event.kind === "completed") {
          // Paid by a method that settles later (a bank debit): it keeps
          // holding its stock until Stripe says how it went, and what it
          // bought leaves the cart now, so it isn't bought twice.
          if (status === "pending") {
            await takeFromCart(
              tx,
              order,
              await tx
                .select({
                  variantId: orderItems.variantId,
                  quantity: orderItems.quantity,
                  bundleLineId: orderItems.bundleLineId,
                })
                .from(orderItems)
                .where(eq(orderItems.orderId, order.id)),
            );
            await tx
              .update(orders)
              .set({
                status: "processing",
                stripeSessionId: session.id,
                stripePaymentIntentId: event.paymentIntentId,
                email: session.customer_details?.email ?? order.email,
                stripeEventAt: event.at,
                updatedAt: new Date(),
              })
              .where(eq(orders.id, order.id));
            // A ticket that needs the host's yes (PRD 147, part B2b): its
            // card is only authorised, so its tickets wait for them.
            await deps.tickets?.authorised?.(
              tx,
              { ...order, stripePaymentIntentId: event.paymentIntentId },
              context,
            );
          }
          return;
        }
        if (event.kind === "async_payment_failed") {
          if (status === "pending" || status === "processing")
            await tx
              .update(orders)
              .set(close("failed", event.at))
              .where(eq(orders.id, order.id));
          // Its items left the cart when it started settling: back they go.
          if (status === "processing") await putBack(tx, order);
          // A bundle that started a subscription (part D2): the
          // subscription goes too, so Stripe's retries can't charge for a
          // bundle that never opened. The key makes a replay a no-op.
          const subscription = idOf(session.subscription);
          if (subscription && (status === "pending" || status === "processing"))
            context.afterCommit(
              () =>
                void endSubscription(
                  { cancel: deps.cancelSubscription, db: deps.db, logger },
                  order.id,
                  subscription,
                ),
            );
          return;
        }
        // Expired: its stock is free again.
        if (status === "pending")
          await tx
            .update(orders)
            .set(close("expired", event.at))
            .where(eq(orders.id, order.id));
      },
    ],
    storeRefunded: [
      async (event: StoreChargeRefunded, tx, context) => {
        // Kept by payment intent first, whatever the order's state: Stripe
        // may send this before the payment, and won't send it again.
        // Refunds are Stripe's running total; a lost chargeback is the
        // amount disputed. The largest seen of each, so a replay or a late
        // event changes nothing.
        await lockPayment(tx, event.paymentIntentId);
        const paidBy = or(
          eq(orders.stripePaymentIntentId, event.paymentIntentId),
          event.invoiceId
            ? eq(orders.stripeInvoiceId, event.invoiceId)
            : undefined,
          // One of a payment plan's later payments (PRD 126).
          inArray(
            orders.id,
            planOrdersPaidBy(tx, event.paymentIntentId, event.invoiceId),
          ),
        );
        // An invoice's payment is a store order's only when a bundle
        // started its subscription (part D2). That order may not be paid
        // yet (Stripe can send the refund before the session completes),
        // so this is kept by payment intent like any other: paying finds
        // it, opens nothing and ends the subscription. For an invoice
        // that's billing's alone, no order ever claims the payment.
        const refund = event.reason === "refund";
        const [ledger] = await tx
          .insert(refunds)
          .values({
            paymentIntentId: event.paymentIntentId,
            refunded: refund ? event.amountRefunded : 0,
            fullyRefunded: refund && event.fullyRefunded,
            disputed: refund ? 0 : event.amountRefunded,
            currency: event.currency.toLowerCase(),
            lastEventId: event.eventId,
            refundedAt: event.refundedAt,
          })
          .onConflictDoUpdate({
            target: refunds.paymentIntentId,
            set: {
              refunded: sql`greatest(${refunds.refunded}, excluded.refunded)`,
              fullyRefunded: sql`${refunds.fullyRefunded} or excluded.fully_refunded`,
              disputed: sql`greatest(${refunds.disputed}, excluded.disputed)`,
              lastEventId: event.eventId,
              refundedAt: sql`greatest(${refunds.refundedAt}, excluded.refunded_at)`,
              updatedAt: new Date(),
            },
          })
          .returning();
        const [order] = await tx
          .select()
          .from(orders)
          .where(paidBy)
          .for("update")
          .limit(1);
        // Not paid yet: paying applies it.
        if (!ledger || !order || !orderPaid(order.status as OrderStatus))
          return;
        // A payment plan's is every payment's (PRD 126). A payment not
        // recorded yet is counted when its invoice.paid comes.
        const owed = order.instalments
          ? await planLedger(tx, order.id)
          : ledger;
        if (!owed) return;
        const { order: now, changed } = await applyRefunds(tx, order, owed);
        if (!changed) return;
        await revokeIfRefunded(tx, now, event.refundedAt, context);
        const money = (amount: number) => formatPrice(amount, now.currency);
        const back = now.amountRefunded - order.amountRefunded;
        await recordOrderEvent(tx, {
          orderId: now.id,
          kind: "refunded",
          message:
            event.reason === "refund"
              ? `Stripe refunded ${money(Math.max(back, 0))}; ${money(now.amountRefunded)} of ${money(now.total)} has come back`
              : `Lost a chargeback of ${money(now.amountDisputed)}`,
          at: event.refundedAt,
        });
        if (event.reason === "refund" && back > 0)
          context.afterCommit(() => void refunded(now, back));
        // Tests were credited a plan's first payment only, so only its
        // refunds come off their revenue.
        if (
          !order.instalments ||
          event.paymentIntentId === order.stripePaymentIntentId
        )
          await deps.experiments?.refundOrder(tx, order.id, {
            eventId: event.eventId,
            reason: event.reason,
            amount: event.amount,
            amountRefunded: event.amountRefunded,
            currency: event.currency,
            fullyRefunded: event.fullyRefunded,
            refundedAt: event.refundedAt,
          });
        await deps.onRefunded?.(
          tx,
          { order: now, reason: event.reason },
          context,
        );
      },
    ],
    // A payment plan's invoice (PRD 126): one of its payments paid, or
    // failed. Its last failure, once Stripe stops retrying, pauses what it
    // bought until it's paid; paying it opens it again.
    storePlanInvoice: [
      async (event: StorePlanInvoice, tx, context) => {
        await lockPayment(tx, event.paymentIntentId);
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, event.orderId))
          .for("update")
          .limit(1);
        if (!order?.instalments) {
          logger?.warn(
            {
              eventId: event.eventId,
              invoiceId: event.invoiceId,
              orderId: event.orderId,
            },
            "Stripe sent a payment plan's invoice for an order that isn't one; it was skipped",
          );
          return;
        }
        const [prior] = await tx
          .select()
          .from(instalments)
          .where(eq(instalments.invoiceId, event.invoiceId))
          .limit(1);
        // Paid once: a replay, or a late failure, changes nothing; nor does
        // a failure older than the one recorded.
        const paid = event.kind === "paid";
        if (
          prior?.status === "paid" ||
          (prior && !paid && prior.stripeEventAt > event.at)
        )
          return;
        // A failure on a plan already paid in full: Stripe shouldn't be
        // charging it at all (its schedule and cancel both failed), so
        // nothing pauses and no one's emailed. It's cancelled again.
        if (
          !paid &&
          orderPaid(order.status as OrderStatus) &&
          order.instalmentsPaid >= order.instalments
        ) {
          logger?.warn(
            {
              eventId: event.eventId,
              invoiceId: event.invoiceId,
              orderId: order.id,
            },
            "Stripe tried to charge a payment plan that's paid in full; it was ignored and the subscription cancelled again",
          );
          const subscription = order.stripeSubscriptionId;
          if (subscription && !order.planEndedAt)
            context.afterCommit(
              () =>
                void endSubscription(
                  { cancel: deps.cancelSubscription, db: deps.db, logger },
                  order.id,
                  subscription,
                  event.invoiceId,
                ),
            );
          return;
        }
        const row = {
          paymentIntentId: event.paymentIntentId ?? prior?.paymentIntentId,
          status: event.kind,
          amount: event.amount,
          subtotal: event.subtotal,
          tax: event.tax,
          hostedInvoiceUrl: event.hostedInvoiceUrl ?? prior?.hostedInvoiceUrl,
          paidAt: paid ? event.at : null,
          failedAt: paid ? (prior?.failedAt ?? null) : event.at,
          stripeEventAt: event.at,
        };
        await tx
          .insert(instalments)
          .values({ invoiceId: event.invoiceId, orderId: order.id, ...row })
          .onConflictDoUpdate({ target: instalments.invoiceId, set: row });
        // Not paid yet: paying records its first payment and counts these.
        if (!orderPaid(order.status as OrderStatus)) return;
        const money = (amount: number) => formatPrice(amount, order.currency);
        const payments = order.instalments;
        if (!paid) {
          const number = order.instalmentsPaid + 1;
          const what = `Payment ${number} of ${payments} (${money(event.amount)}) failed`;
          if (event.nextAttemptAt) {
            await recordOrderEvent(tx, {
              orderId: order.id,
              kind: "plan",
              message: `${what}; Stripe tries again on ${event.nextAttemptAt.toISOString().slice(0, 10)}`,
              at: event.at,
            });
            return;
          }
          if (takenBack(order)) return;
          // Stopped already (Stripe cancelled the subscription first):
          // paying can't bring the plan back, so no link to pay is sent.
          if (order.planEndedAt) {
            await recordOrderEvent(tx, {
              orderId: order.id,
              kind: "plan",
              message: `${what} and Stripe has stopped retrying. The plan had stopped, so no link to pay it was sent`,
              at: event.at,
            });
            return;
          }
          await suspendPlan(
            tx,
            order,
            order.suspendedAt ?? event.at,
            `${what} and Stripe has stopped retrying: what it bought is paused until it's paid`,
          );
          // While Stripe still holds the subscription (past due or unpaid),
          // paying the invoice resumes it. Should Stripe cancel it after
          // all, its open invoices are voided, so this link can't take
          // money for nothing.
          context.afterCommit(
            () =>
              void planPaused(order, {
                payment: number,
                amount: event.amount,
                payUrl: event.hostedInvoiceUrl,
              }),
          );
          return;
        }
        let now = await syncPlanTotals(tx, order);
        // Open again once nothing's owed: no failed payment left, and the
        // plan not stopped short. A plan Stripe stopped short stays closed:
        // a payment that lands after the stop (an old invoice's link) is
        // kept, flagged to refund, and opens nothing, unless it's the one
        // that pays the plan in full.
        const late = !!now.planEndedAt && now.instalmentsPaid < payments;
        const [failed] = await tx
          .select({ id: instalments.invoiceId })
          .from(instalments)
          .where(
            and(
              eq(instalments.orderId, order.id),
              eq(instalments.status, "failed"),
            ),
          )
          .limit(1);
        const reopen = !!now.suspendedAt && !failed && !takenBack(now) && !late;
        if (reopen) {
          const [open] = await tx
            .update(orders)
            .set({ suspendedAt: null, updatedAt: new Date() })
            .where(eq(orders.id, order.id))
            .returning();
          now = open ?? now;
        }
        // Past the plan's last payment: the schedule should have ended it,
        // so this one is flagged for a refund.
        const over = now.instalmentsPaid > payments;
        if (over || late)
          logger?.warn(
            { orderId: order.id, invoiceId: event.invoiceId },
            over
              ? "A payment plan took a payment past its last; refund it"
              : "A payment plan took a payment after it stopped; refund it",
          );
        await recordOrderEvent(tx, {
          orderId: order.id,
          kind: "plan",
          message: over
            ? `Payment ${now.instalmentsPaid} of ${payments} was taken after the plan's last: ${money(event.amount)}. Refund it`
            : late
              ? `Paid after the plan stopped: ${now.instalmentsPaid} of ${payments} paid, ${money(event.amount)} this time. Refund it`
              : `Payment ${now.instalmentsPaid} of ${payments} paid: ${money(event.amount)}${now.instalmentsPaid >= payments ? ". Paid in full" : ""}${reopen ? ". What it bought is open again" : ""}`,
          at: event.at,
        });
        // Paid in full: no more are taken. The schedule ends the
        // subscription after the last payment; cancelling it now makes sure
        // of it, should the schedule not have been set. Each payment asks
        // under its own key, so one past the last tries again rather than
        // getting Stripe's first answer back.
        const subscription = now.stripeSubscriptionId;
        if (
          now.instalmentsPaid >= payments &&
          !now.planEndedAt &&
          subscription &&
          !takenBack(now)
        )
          context.afterCommit(
            () =>
              void endSubscription(
                { cancel: deps.cancelSubscription, db: deps.db, logger },
                now.id,
                subscription,
                event.invoiceId,
              ),
          );
        // A refund Stripe sent before this payment's event.
        const ledger = await planLedger(tx, now.id);
        if (ledger) {
          const applied = await applyRefunds(tx, now, ledger);
          if (applied.changed)
            await revokeIfRefunded(tx, applied.order, event.at, context);
        }
      },
    ],
    // A payment plan's subscription (PRD 126). Ended before its last
    // payment, the plan stops and what it bought closes; marked unpaid, it
    // pauses until the missed payment is paid.
    storePlanSubscription: [
      async (event: StorePlanSubscription, tx, context) => {
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, event.orderId))
          .for("update")
          .limit(1);
        if (!order?.instalments || !orderPaid(order.status as OrderStatus))
          return;
        const short = order.instalmentsPaid < order.instalments;
        // The payments that failed and are still owed: Stripe's open
        // invoices for the plan.
        const owed = await tx
          .select({ id: instalments.invoiceId })
          .from(instalments)
          .where(
            and(
              eq(instalments.orderId, order.id),
              eq(instalments.status, "failed"),
            ),
          );
        if (event.kind === "deleted") {
          if (order.planEndedAt) return;
          // Ended short, its open invoices are voided after the commit, so
          // a pay link already sent can't take money for a plan that won't
          // come back.
          if (short && owed.length)
            context.afterCommit(
              () =>
                void voidInvoices(
                  order.id,
                  owed.map((each) => each.id),
                ),
            );
          const stop = short && !takenBack(order);
          await tx
            .update(orders)
            .set({
              planEndedAt: event.at,
              suspendedAt: stop
                ? (order.suspendedAt ?? event.at)
                : order.suspendedAt,
              updatedAt: new Date(),
            })
            .where(eq(orders.id, order.id));
          if (stop)
            await recordOrderEvent(tx, {
              orderId: order.id,
              kind: "plan",
              message: `The payment plan stopped after ${order.instalmentsPaid} of ${order.instalments} payments: what it bought is closed`,
              at: event.at,
            });
          return;
        }
        // Stopped already, or taken back: a late update changes nothing.
        if (order.planEndedAt || takenBack(order)) return;
        // Marked unpaid, it pauses, but only while a payment is still owed:
        // a late or resent event after the buyer paid changes nothing.
        if (
          event.status === "unpaid" &&
          short &&
          owed.length &&
          !order.suspendedAt
        )
          await suspendPlan(
            tx,
            order,
            event.at,
            "Stripe marked the plan unpaid: what it bought is paused until the missed payment is paid",
          );
        // Active again with nothing owed: open again, should the paid
        // invoice's own event not have done it.
        if (event.status === "active" && !owed.length && order.suspendedAt) {
          await tx
            .update(orders)
            .set({ suspendedAt: null, updatedAt: new Date() })
            .where(eq(orders.id, order.id));
          await recordOrderEvent(tx, {
            orderId: order.id,
            kind: "plan",
            message:
              "Stripe has the plan running again with nothing owed: what it bought is open again",
            at: event.at,
          });
        }
      },
    ],
  };
}
