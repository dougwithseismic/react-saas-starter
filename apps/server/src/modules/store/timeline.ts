/*
 * An order's timeline (PRD 93, part C): one row per thing that happened to
 * it, written beside the change itself (in the webhook's transaction for
 * payments and refunds, in the admin's for the rest).
 */
import type { OrderEventKind } from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
import type { BillingTransaction } from "../billing/hooks.js";

export function recordOrderEvent(
  runner: Database | BillingTransaction,
  event: {
    orderId: string;
    kind: OrderEventKind;
    message: string;
    actorId?: string | null;
    at?: Date;
  },
) {
  return runner.insert(schema.storeOrderEvents).values({
    id: crypto.randomUUID(),
    orderId: event.orderId,
    kind: event.kind,
    message: event.message,
    actorId: event.actorId ?? null,
    ...(event.at ? { createdAt: event.at } : {}),
  });
}

/**
 * A refund asked of Stripe, with Stripe's refund id: the same refund again
 * (Stripe returns it for a repeated request) adds nothing. Says whether it
 * was added.
 */
export async function recordRefundRequest(
  runner: Database | BillingTransaction,
  refund: {
    orderId: string;
    refundId: string;
    amount: number;
    /** What Stripe's refunds on the payment add up to once this lands. */
    refundedAfter: number;
    message: string;
    /** Who asked; none for the site itself (a cancelled event's refunds). */
    actorId?: string | null;
    at?: Date;
  },
) {
  const added = await runner
    .insert(schema.storeOrderEvents)
    .values({
      id: crypto.randomUUID(),
      orderId: refund.orderId,
      kind: "refund_requested",
      message: refund.message,
      actorId: refund.actorId ?? null,
      stripeRefundId: refund.refundId,
      amount: refund.amount,
      refundedAfter: refund.refundedAfter,
      ...(refund.at ? { createdAt: refund.at } : {}),
    })
    .onConflictDoNothing({
      target: [
        schema.storeOrderEvents.orderId,
        schema.storeOrderEvents.stripeRefundId,
      ],
    })
    .returning({ id: schema.storeOrderEvents.id });
  return added.length > 0;
}

/** What Stripe's refunds on the payment add up to, chargebacks left out. */
export const confirmedRefunds = (row: {
  amountRefunded: number;
  amountDisputed: number;
}) => Math.max(row.amountRefunded - row.amountDisputed, 0);

/**
 * What's been asked of Stripe and not yet confirmed: refunds on their way
 * back, which nothing should ask for again.
 */
export async function refundPending(
  runner: Database | BillingTransaction,
  order: {
    id: string;
    total: number;
    amountRefunded: number;
    amountDisputed: number;
  },
) {
  const [asked] = await runner
    .select({
      after: sql<number | null>`max(${schema.storeOrderEvents.refundedAfter})`,
    })
    .from(schema.storeOrderEvents)
    .where(
      and(
        eq(schema.storeOrderEvents.orderId, order.id),
        eq(schema.storeOrderEvents.kind, "refund_requested"),
      ),
    );
  const owed = Number(asked?.after ?? 0) - confirmedRefunds(order);
  return Math.min(
    Math.max(owed, 0),
    Math.max(order.total - order.amountRefunded, 0),
  );
}
