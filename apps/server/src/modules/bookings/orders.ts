/*
 * Stripe webhook order issuance, lapsed checkout expiration, package credit
 * issuance/lapsing, and booking refunds with idempotent retries (PRD 153,
 * parts A and B2).
 */
import { bookingClashes, formatPrice } from "@repo/contracts";
import { and, eq, gt, inArray, isNotNull, lte, sql } from "@repo/db";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import { revokeGrants } from "../store/bundles.js";
import {
  confirmedRefunds,
  recordOrderEvent,
  recordRefundRequest,
} from "../store/timeline.js";
import type { BookingEmails } from "./emails.js";
import type { BookingSchedule } from "./schedule.js";
import {
  askAgain,
  type BookingOrders,
  type BookingsRuntime,
  bookings,
  type CancelReason,
  credits,
  hour,
  leftOf,
  type OrderRow,
  orders,
  refundAskTakes,
  refundInFlight,
  refundRetry,
  refundRetryFor,
  refundWhy,
  sentence,
} from "./shared.js";

export function createBookingOrders(
  runtime: BookingsRuntime,
  schedule: BookingSchedule,
  emails: BookingEmails,
) {
  const { db, now, logger, gateway, lockSettings, expireLapsed, owedOn } =
    runtime;

  /* Refunds ----------------------------------------------------------------- */

  /**
   * Asks Stripe to refund what's left of a booking's order (a booking is
   * its order's only line), noted on its timeline. `refunded` with what
   * Stripe took, or, when nothing was left (an ask whose answer was lost
   * went through, and its webhook came), what the order has had refunded;
   * `retry` when Stripe didn't answer, after the SDK's own retries, or
   * turned it away as one too many, so the same key can be asked again
   * without refunding twice; `manual` when Stripe answered no, or
   * isn't set up, and the timeline says to refund it by hand. Stripe
   * replays an answer, error or not, to the same key for a day, so asking
   * again after one is pointless.
   */
  async function refund(
    orderId: string,
    words: { key: string; why: string },
  ): Promise<
    | { status: "refunded"; amount: number }
    | { status: "retry" }
    | { status: "manual" }
  > {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return { status: "refunded", amount: 0 };
    const { pending, owed } = await owedOn(order);
    if (owed <= 0)
      return {
        status: "refunded",
        amount: confirmedRefunds(order) + pending,
      };
    const money = formatPrice(owed, order.currency);
    const byHand = async (message: string) => {
      await recordOrderEvent(db, {
        orderId,
        kind: "note",
        message: `${message}: refund it here`,
        at: new Date(),
      }).catch(() => undefined);
      return { status: "manual" as const };
    };
    const stripe = gateway();
    if (!stripe || !order.stripePaymentIntentId)
      return byHand(`This order is owed ${money} (${words.why})`);
    try {
      const made = await stripe.refund({
        paymentIntentId: order.stripePaymentIntentId,
        amount: owed,
        currency: order.currency,
        orderId,
        reason: "requested_by_customer",
        idempotencyKey: words.key,
      });
      await recordRefundRequest(db, {
        orderId,
        refundId: made.id,
        amount: made.amount,
        refundedAfter: confirmedRefunds(order) + pending + made.amount,
        message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ${words.why}`,
      }).catch(() => undefined);
      return { status: "refunded", amount: made.amount };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "Error";
      if (askAgain(error)) {
        logger?.warn(
          { orderId, errorName },
          "Stripe didn't take a booking's refund this time; it's asked again with the same key",
        );
        return { status: "retry" };
      }
      logger?.warn(
        { orderId, errorName },
        "Stripe refused a booking's refund; refund it from Admin → Store → Orders",
      );
      return byHand(`Stripe refused to refund ${money} (${words.why})`);
    }
  }

  /**
   * Asks for a cancelled booking's refund with the key it was given when
   * it was cancelled, and records the outcome: the key goes once Stripe
   * has answered (or nothing was left to refund). A refund that needs
   * doing by hand after its cancellation's emails went (Stripe answered no
   * on a later ask) gets the host its own email.
   */
  async function settleRefund(id: string) {
    const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!row?.orderId || !row.refundKey || !refundInFlight(row.refundState))
      return;
    const reason = (row.cancelReason ?? "host") as CancelReason;
    const outcome = await refund(row.orderId, {
      key: row.refundKey,
      why: refundWhy[reason === "refunded" ? "host" : reason],
    });
    const mine = and(
      eq(bookings.id, row.id),
      eq(bookings.refundKey, row.refundKey),
    );
    if (outcome.status === "retry") {
      await db.update(bookings).set({ refundState: "retrying" }).where(mine);
      return;
    }
    const [done] = await db
      .update(bookings)
      .set(
        outcome.status === "refunded"
          ? {
              refundState: "refunded",
              refundKey: null,
              refunded: outcome.amount,
            }
          : { refundState: "manual", refundKey: null },
      )
      .where(mine)
      .returning();
    // Its cancellation's emails went while it was asked again: the host
    // hears now. Emails still to go say it themselves.
    if (outcome.status === "manual" && done && !done.mailPending)
      await emails.refundByHandMail(done);
  }

  /**
   * Refunds Stripe never answered, asked for again with the same key every
   * 10 minutes, and a first ask that never finished (the server stopped).
   * Past 23 hours, inside the life of Stripe's idempotency key, they're
   * left to the host.
   */
  async function retryRefunds() {
    const at = now();
    const tooOld = new Date(at.getTime() - refundRetryFor);
    // An ask still out (on this server or another) is left to finish: it
    // may yet be taken, and the host would be told to refund it for nothing.
    const notOut = lte(
      bookings.refundTriedAt,
      new Date(at.getTime() - refundAskTakes),
    );
    const stale = await db
      .select({ id: bookings.id, state: bookings.refundState })
      .from(bookings)
      .where(
        and(
          inArray(bookings.refundState, ["asking", "retrying"]),
          lte(bookings.cancelledAt, tooOld),
          notOut,
        ),
      )
      .limit(20);
    for (const item of stale) {
      const [row] = await db
        .update(bookings)
        .set({ refundState: "manual", refundKey: null })
        .where(
          and(
            eq(bookings.id, item.id),
            eq(bookings.refundState, item.state ?? ""),
            notOut,
          ),
        )
        .returning();
      if (!row?.orderId) continue;
      await recordOrderEvent(db, {
        orderId: row.orderId,
        kind: "note",
        message:
          "Stripe couldn't take this booking's refund for a day: refund it here",
        at: new Date(),
      }).catch(() => undefined);
      if (!row.mailPending) await emails.refundByHandMail(row);
    }
    const lastAsked = new Date(at.getTime() - refundRetry);
    const due = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          inArray(bookings.refundState, ["asking", "retrying"]),
          lte(bookings.refundTriedAt, lastAsked),
          gt(bookings.cancelledAt, tooOld),
        ),
      )
      .limit(20);
    let settled = 0;
    for (const item of due) {
      // Claimed first, so two servers never ask at once.
      const [claimed] = await db
        .update(bookings)
        .set({ refundTriedAt: at })
        .where(
          and(
            eq(bookings.id, item.id),
            inArray(bookings.refundState, ["asking", "retrying"]),
            lte(bookings.refundTriedAt, lastAsked),
            gt(bookings.cancelledAt, tooOld),
          ),
        )
        .returning({ id: bookings.id });
      if (!claimed) continue;
      await settleRefund(claimed.id);
      settled += 1;
    }
    return settled;
  }

  /* The webhook ------------------------------------------------------------- */

  /**
   * Stripe's webhook paid a package's order: its credits are on, their
   * time to run out counted from the payment, and the buyer is emailed.
   * Refunded in full before this came, they're cancelled instead.
   */
  async function issueCredits(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
  ) {
    const waiting = await tx
      .select()
      .from(credits)
      .where(
        and(
          eq(credits.orderId, order.id),
          inArray(credits.status, ["pending", "lapsed"]),
        ),
      )
      .for("update");
    if (!waiting.length) return;
    const at = now();
    const paidAt = order.paidAt ?? at;
    const issued: string[] = [];
    for (const row of waiting) {
      if (order.status === "refunded") {
        await tx
          .update(credits)
          .set({
            status: "refunded",
            paidAt,
            voided: leftOf(row),
            updatedAt: at,
          })
          .where(eq(credits.id, row.id));
        continue;
      }
      await tx
        .update(credits)
        .set({
          status: "active",
          paidAt,
          expiresAt: row.expiryDays
            ? new Date(paidAt.getTime() + row.expiryDays * 24 * hour)
            : null,
          mailPending: "bought",
          updatedAt: at,
        })
        .where(eq(credits.id, row.id));
      issued.push(row.id);
      context.afterCommit(() => {
        runtime.deps.analytics?.capture(
          "booking.package_purchased",
          row.userId ?? `package:${row.id}`,
          {
            ...(row.packageId ? { package: row.packageId } : {}),
            amount: order.total,
            currency: order.currency,
          },
        );
      });
    }
    if (issued.length)
      context.afterCommit(
        () => void emails.mailCredits(issued).catch(() => undefined),
      );
  }

  const orderSide: BookingOrders = {
    async issue(tx, order, context) {
      await issueCredits(tx, order, context);
      const own = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.orderId, order.id));
      if (!own.length) return;
      const at = now();
      if (order.status === "refunded") {
        await tx
          .update(bookings)
          .set({
            status: "cancelled",
            cancelledAt: at,
            cancelReason: "refunded",
            updatedAt: at,
          })
          .where(
            and(
              eq(bookings.orderId, order.id),
              inArray(bookings.status, ["held", "confirmed"]),
            ),
          );
        return;
      }
      const waiting = own.filter(
        (row) => row.status === "held" || row.status === "expired",
      );
      if (!waiting.length) return;
      await lockSettings(tx);
      for (const row of waiting) {
        // Its slot, unless someone took it while this was paid for.
        await expireLapsed(tx, row.id);
        const busy = await schedule.busyOf(tx, row.id);
        const free = !bookingClashes(busy, {
          start: row.startsAt.getTime(),
          end: row.endsAt.getTime(),
          bufferMinutes: row.bufferMinutes,
        });
        if (free) {
          await tx
            .update(bookings)
            .set({
              status: "confirmed",
              mailPending: "confirmed",
              updatedAt: at,
            })
            .where(eq(bookings.id, row.id));
          context.afterCommit(() => {
            runtime.deps.analytics?.capture(
              "booking.booked",
              row.userId ?? `booking:${row.id}`,
              {
                ...(row.typeId ? { type: row.typeId } : {}),
                amount: row.price,
                currency: order.currency,
              },
            );
            void emails.mailDue([row.id]).catch(() => undefined);
          });
          continue;
        }
        await tx
          .update(bookings)
          .set({
            status: "cancelled",
            cancelledAt: at,
            cancelReason: "taken",
            mailPending: "cancelled",
            refundState: "asking",
            refundKey: `booking-taken-${row.id}`,
            refundTriedAt: at,
            updatedAt: at,
          })
          .where(eq(bookings.id, row.id));
        if (row.orderItemId)
          await revokeGrants(tx, {
            orderId: order.id,
            ids: [row.orderItemId],
            why: sentence(refundWhy.taken),
            at,
          });
        context.afterCommit(() => {
          void settleRefund(row.id)
            .then(() => emails.mailDue([row.id]))
            .catch(() => undefined);
        });
      }
    },
  };

  /* Ticker hold cleanup ----------------------------------------------------- */

  /** Ends open booking checkouts past their 15-minute hold at Stripe. */
  async function expireCheckouts() {
    const stripe = gateway();
    if (!stripe) return;
    const lapsed = await db
      .selectDistinct({ id: orders.id, session: orders.stripeSessionId })
      .from(orders)
      .innerJoin(bookings, eq(bookings.orderId, orders.id))
      .where(
        and(
          eq(orders.status, "pending"),
          lte(orders.reservedUntil, sql`now()`),
          isNotNull(orders.stripeSessionId),
          eq(bookings.status, "held"),
        ),
      )
      .limit(50);
    for (const order of lapsed) {
      if (!order.session) continue;
      try {
        if ((await stripe.expireSession(order.session)) === "complete") {
          // Paid just in time: its slot stays held until the webhook
          // confirms it (Stripe retries that for days).
          await db
            .update(orders)
            .set({
              reservedUntil: new Date(now().getTime() + 24 * hour),
              updatedAt: new Date(),
            })
            .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
          continue;
        }
        await db
          .update(orders)
          .set({ reservedUntil: null, updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
      } catch {
        logger?.warn(
          { orderId: order.id },
          "Ending a lapsed booking checkout failed",
        );
      }
    }
  }

  /** Lapses pending package credits whose checkout closed unpaid (part B2). */
  async function lapseCredits() {
    await db
      .update(credits)
      .set({ status: "lapsed", updatedAt: now() })
      .where(
        and(
          eq(credits.status, "pending"),
          sql`exists (select 1 from ${orders} where ${orders.id} = ${credits.orderId} and ${orders.status} in ('expired', 'failed', 'cancelled'))`,
        ),
      );
  }

  return {
    settleRefund,
    retryRefunds,
    orderSide,
    expireCheckouts,
    lapseCredits,
  };
}

export type BookingOrdersService = ReturnType<typeof createBookingOrders>;
