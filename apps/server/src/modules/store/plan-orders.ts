/*
 * A payment plan's order (PRD 126), from its payments. Each of the plan's
 * Stripe invoices is a row in store_order_instalments, written only by the
 * store's webhook listeners (orders.ts). The order's subtotal, tax and
 * total are what its paid payments add up to, so a refund is measured
 * against what was paid; instalments_paid is how many there are. Refunds
 * are kept per payment intent, like any store payment's, and an order's
 * ledger is the sum of its payments'.
 */
import {
  escapeHtml,
  formatPrice,
  type OrderPlan,
  orderPlanState,
} from "@repo/contracts";
import { and, desc, eq, schema, sql } from "@repo/db";
import type { BillingTransaction } from "../billing/hooks.js";

const {
  storeOrders: orders,
  storeOrderInstalments: instalments,
  storePaymentRefunds: refunds,
} = schema;
type OrderRow = typeof orders.$inferSelect;
type RefundRow = typeof refunds.$inferSelect;
type Reader = Pick<BillingTransaction, "select">;

/** The orders a payment or invoice of a plan paid, as a subquery. */
export const planOrdersPaidBy = (
  reader: Reader,
  paymentIntentId: string,
  invoiceId: string | null,
) =>
  reader
    .select({ id: instalments.orderId })
    .from(instalments)
    .where(
      invoiceId
        ? sql`${instalments.paymentIntentId} = ${paymentIntentId} or ${instalments.invoiceId} = ${invoiceId}`
        : eq(instalments.paymentIntentId, paymentIntentId),
    );

/** What a plan's paid payments add up to, and how many there are. */
export async function planTotals(reader: Reader, orderId: string) {
  const [row] = await reader
    .select({
      paid: sql<number>`count(*)::int`,
      subtotal: sql<number>`coalesce(sum(${instalments.subtotal}), 0)::int`,
      tax: sql<number>`coalesce(sum(${instalments.tax}), 0)::int`,
      total: sql<number>`coalesce(sum(${instalments.amount}), 0)::int`,
    })
    .from(instalments)
    .where(
      and(eq(instalments.orderId, orderId), eq(instalments.status, "paid")),
    );
  return row ?? { paid: 0, subtotal: 0, tax: 0, total: 0 };
}

/**
 * A plan's refunds as one ledger: each paid payment's, never more than it
 * paid (a payment Stripe calls fully refunded gives back all of it). Null
 * when none of them has any.
 */
export async function planLedger(
  reader: Reader,
  orderId: string,
): Promise<RefundRow | null> {
  const rows = await reader
    .select({ ledger: refunds, amount: instalments.amount })
    .from(refunds)
    .innerJoin(
      instalments,
      eq(instalments.paymentIntentId, refunds.paymentIntentId),
    )
    .where(
      and(eq(instalments.orderId, orderId), eq(instalments.status, "paid")),
    );
  const [first] = rows;
  if (!first) return null;
  let refunded = 0;
  let disputed = 0;
  let latest = first.ledger;
  for (const { ledger, amount } of rows) {
    const lost = Math.min(amount, ledger.disputed);
    const back = Math.min(
      amount,
      (ledger.fullyRefunded ? amount : ledger.refunded) + ledger.disputed,
    );
    refunded += back - lost;
    disputed += lost;
    if (ledger.refundedAt > latest.refundedAt) latest = ledger;
  }
  return { ...latest, refunded, disputed, fullyRefunded: false };
}

/** The page Stripe hosts to pay a plan's missed payment, if one is unpaid. */
export async function planPayUrl(reader: Reader, orderId: string) {
  const [row] = await reader
    .select({ url: instalments.hostedInvoiceUrl })
    .from(instalments)
    .where(
      and(eq(instalments.orderId, orderId), eq(instalments.status, "failed")),
    )
    .orderBy(desc(instalments.createdAt))
    .limit(1);
  return row?.url ?? null;
}

/** An order's plan, as its buyer and Admin see it; undefined for none. */
export function orderPlan(
  order: Pick<
    OrderRow,
    | "instalments"
    | "instalmentAmount"
    | "instalmentsPaid"
    | "suspendedAt"
    | "planEndedAt"
  >,
  payUrl: string | null,
): OrderPlan | undefined {
  if (!order.instalments) return undefined;
  const state = orderPlanState({ ...order, instalments: order.instalments });
  return {
    payments: order.instalments,
    paid: order.instalmentsPaid,
    amount: order.instalmentAmount ?? 0,
    state,
    payUrl: state === "paused" ? payUrl : null,
  };
}

/** "Payment 2 of 3 for order #1042 didn't go through": access is paused. */
export function planPausedEmail(
  order: Pick<OrderRow, "number" | "currency" | "instalments">,
  input: { payment: number; amount: number; payUrl: string | null },
  name: string,
) {
  const money = formatPrice(input.amount, order.currency);
  const line = `Payment ${input.payment} of ${order.instalments} for order #${order.number} (${money}) didn't go through, and the card was tried again without luck. What you bought is paused until it's paid.`;
  const next = input.payUrl
    ? "Pay it here and it opens again straight away:"
    : "Update your card with your bank, then reply to this email and we'll sort it out.";
  return {
    subject: `Payment ${input.payment} of ${order.instalments} for order #${order.number} didn't go through`,
    body: [
      `Hi ${name},`,
      "",
      line,
      next,
      ...(input.payUrl ? [input.payUrl] : []),
    ].join("\n"),
    html: [
      `<p>Hi ${escapeHtml(name)},</p>`,
      `<p>${escapeHtml(line)}</p>`,
      input.payUrl
        ? `<p>${escapeHtml(next)} <a href="${escapeHtml(input.payUrl)}">pay ${escapeHtml(money)}</a></p>`
        : `<p>${escapeHtml(next)}</p>`,
    ].join(""),
  };
}
