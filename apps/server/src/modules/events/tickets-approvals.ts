/**
 * Ticket approval requests (PRD 147, part B2b):
 * host yes/no decisions (`decide`), card hold capture and release, request
 * locking/voiding, unanswered request expiry, and late-capture warnings.
 */
import { type TicketDecision, ticketLimits } from "@repo/contracts";
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { recordOrderEvent } from "../store/timeline.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  chargeLate,
  type EventRow,
  type Executor,
  fail,
  hour,
  type OrderRow,
  placesFit,
  type RequestEnd,
  releaseKeys,
  type TicketsRuntime,
} from "./tickets-shared.js";
import type { TicketWaitlistService } from "./tickets-waitlist.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  storeOrders: orders,
} = schema;

export function createTicketApprovals(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "mailTickets" | "mailDeclined">,
  waitlistService: Pick<TicketWaitlistService, "offerPlaces">,
) {
  const { db, now, logger, gateway } = runtime;

  /**
   * A request's tickets still waiting (and `where`), held: its order's row
   * first, as Stripe's webhook holds them, then the tickets.
   */
  async function lockRequest(tx: Executor, requestId: string, where: SQL[]) {
    const [first] = await tx
      .select({ orderId: tickets.orderId })
      .from(tickets)
      .where(eq(tickets.requestId, requestId))
      .limit(1);
    const order = first?.orderId
      ? await tx
          .select()
          .from(orders)
          .where(eq(orders.id, first.orderId))
          .for("update")
          .then(([row]) => row ?? null)
      : null;
    const list = await tx
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.requestId, requestId),
          eq(tickets.status, "pending"),
          ...where,
        ),
      )
      .for("update");
    return { order, list };
  }

  /** Voids a request's tickets: declined, unanswered, or its event cancelled. */
  async function voidRequest(
    tx: Executor,
    ids: string[],
    order: OrderRow | null,
    reason: RequestEnd,
    at: Date,
  ) {
    await tx
      .update(tickets)
      .set({
        status: "void",
        voidReason: reason,
        voidedAt: at,
        approvalUntil: null,
        updatedAt: at,
      })
      .where(inArray(tickets.id, ids));
    if (order)
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message:
          reason === "declined"
            ? "Declined: asked Stripe to release the card's hold"
            : reason === "unanswered"
              ? `Not answered in ${ticketLimits.approvalDays} days: asked Stripe to release the card's hold`
              : "The event was cancelled: asked Stripe to release the card's hold",
        at,
      });
  }

  /** Releases an authorised payment; Stripe's webhook closes the order. */
  async function releaseHold(order: OrderRow, key: string) {
    const stripe = gateway();
    if (!order.stripePaymentIntentId) return;
    try {
      if (!stripe?.cancelPayment) throw new Error("Stripe isn't set up");
      await stripe.cancelPayment({
        paymentIntentId: order.stripePaymentIntentId,
        idempotencyKey: `${key}-${order.id}`,
      });
    } catch (error) {
      logger?.warn(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Releasing a ticket's card hold failed; Stripe releases it after 7 days",
      );
      await recordOrderEvent(db, {
        orderId: order.id,
        kind: "note",
        message:
          "Releasing the card's hold failed: Stripe releases it by itself after 7 days, or cancel the payment in Stripe",
        at: new Date(),
      }).catch(() => undefined);
    }
  }

  /**
   * Ends a request without a yes: its tickets voided, the card's hold
   * released and the buyer told. False when none was still waiting.
   */
  async function endRequest(
    event: EventRow | undefined,
    requestId: string,
    reason: RequestEnd,
    where: SQL[] = [],
  ) {
    const done = await db.transaction(async (tx) => {
      const locked = await lockRequest(tx, requestId, where);
      if (locked.list.length)
        await voidRequest(
          tx,
          locked.list.map((row) => row.id),
          locked.order,
          reason,
          now(),
        );
      return locked;
    });
    if (!done.list.length) return false;
    if (done.order) await releaseHold(done.order, releaseKeys[reason]);
    if (event)
      await emails
        .mailDeclined(event, done.list, reason, done.order?.name)
        .catch(() => undefined);
    return true;
  }

  /**
   * The host answers a request: yes makes free tickets valid (and emails
   * them) or asks Stripe to take an authorised payment (its webhook then
   * pays the order, which makes them valid); no voids them and releases
   * the card's hold. The order's row (if any) is held before its tickets,
   * as Stripe's webhook holds them.
   */
  async function decide(
    eventId: string,
    requestId: string,
    approve: boolean,
  ): Promise<TicketDecision> {
    const at = now();
    const waiting = [
      eq(tickets.eventId, eventId),
      isNotNull(tickets.approvalUntil),
    ];
    const gone = "That request isn't waiting for an answer any more";
    if (!approve) {
      const [event] = await db
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (!(await endRequest(event, requestId, "declined", waiting)))
        throw fail(404, gone);
      await waitlistService.offerPlaces(eventId).catch(() => undefined);
      return { result: "declined", capturing: false };
    }
    const done = await db.transaction(async (tx) => {
      const { order, list } = await lockRequest(tx, requestId, waiting);
      if (!list.length) throw fail(404, gone);
      // The event's row after the request's, as Stripe's webhook holds them.
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) throw fail(404, "That event isn't here any more");
      if (event.cancelledAt)
        throw fail(
          409,
          "This event has been cancelled, so its requests can't be approved",
        );
      const ids = list.map((row) => row.id);
      if (!order) {
        await tx
          .update(tickets)
          .set({
            status: "valid",
            approvalUntil: null,
            issuedAt: sql`coalesce(${tickets.issuedAt}, ${at.toISOString()}::timestamptz)`,
            updatedAt: at,
          })
          .where(inArray(tickets.id, ids));
        return { list, order };
      }
      if (["failed", "expired", "cancelled"].includes(order.status))
        throw fail(
          409,
          "The card's hold has been released, so this payment can't be taken any more",
        );
      if (!order.stripePaymentIntentId || order.status !== "processing")
        throw fail(
          409,
          "Stripe hasn't confirmed this card yet. Try again in a minute.",
        );
      // Not charged only to be refunded as sold out: fewer places now than
      // when it came in refuse it here.
      if (!(await placesFit(tx, event, list, order.id)))
        throw fail(
          409,
          "There aren't enough places left for this request now. Add places, or decline it.",
        );
      // Being charged: shown as such until Stripe's webhook pays the order.
      await tx
        .update(tickets)
        .set({ approvalUntil: null, approvedAt: at, updatedAt: at })
        .where(inArray(tickets.id, ids));
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: "Approved: asked Stripe to take the payment",
        at,
      });
      return { list, order };
    });
    if (!done.order) {
      await emails
        .mailTickets({ ids: done.list.map((row) => row.id) })
        .catch(() => undefined);
      return { result: "approved", capturing: false };
    }
    const stripe = gateway();
    const paymentIntentId = done.order.stripePaymentIntentId ?? "";
    try {
      if (!stripe?.capturePayment) throw new Error("Stripe isn't set up");
      // A key per yes: Stripe replays a failed call's answer for its key
      // for a day, so a second try needs its own.
      await stripe.capturePayment({
        paymentIntentId,
        idempotencyKey: `ticket-approve-${done.order.id}-${at.getTime()}`,
      });
    } catch (error) {
      // Back on the list, to try again or decline.
      await db
        .update(tickets)
        .set({
          approvalUntil: new Date(
            done.list[0]?.approvalUntil?.getTime() ?? at.getTime() + hour,
          ),
          approvedAt: null,
        })
        .where(
          and(
            inArray(
              tickets.id,
              done.list.map((row) => row.id),
            ),
            eq(tickets.status, "pending"),
          ),
        );
      logger?.warn(
        {
          orderId: done.order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Taking an approved ticket's payment failed",
      );
      await recordOrderEvent(db, {
        orderId: done.order.id,
        kind: "note",
        message:
          "Stripe didn't take the approved payment: the card's hold may have been released",
        at: new Date(),
      }).catch(() => undefined);
      throw fail(
        503,
        "Stripe didn't take the payment. The card's hold may have been released: check the order in Admin → Store → Orders.",
      );
    }
    return { result: "approved", capturing: true };
  }

  /** Requests the host didn't answer in time: released, and the buyer told. */
  async function lapseRequests() {
    const due = await db
      .selectDistinct({
        requestId: tickets.requestId,
        eventId: tickets.eventId,
      })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          eq(tickets.status, "pending"),
          or(
            lte(tickets.approvalUntil, now()),
            // One its event's cancel missed ends now, as a cancel ends it.
            and(
              isNotNull(tickets.approvalUntil),
              isNotNull(events.cancelledAt),
            ),
          ),
        ),
      )
      .limit(50);
    for (const { requestId, eventId } of due) {
      if (!requestId) continue;
      const [event] = await db
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (event?.cancelledAt)
        await endRequest(event, requestId, "event_cancelled", [
          isNotNull(tickets.approvalUntil),
        ]);
      else
        await endRequest(event, requestId, "unanswered", [
          lte(tickets.approvalUntil, now()),
        ]);
    }
  }

  /**
   * Approved requests Stripe hasn't confirmed the payment of in half an
   * hour, logged once each while the server runs: the host sees them in
   * Admin → Events too. Stripe's webhook is the only writer of an order's
   * payment, so they're left for it.
   */
  const warnedCharges = new Set<string>();
  async function warnUnconfirmedCharges() {
    const late = await db
      .selectDistinct({ orderId: tickets.orderId, eventId: tickets.eventId })
      .from(tickets)
      .where(
        and(
          eq(tickets.status, "pending"),
          isNull(tickets.approvalUntil),
          lte(tickets.approvedAt, new Date(now().getTime() - chargeLate)),
          isNotNull(tickets.orderId),
        ),
      )
      .limit(50);
    for (const { orderId, eventId } of late) {
      if (!orderId || warnedCharges.has(orderId)) continue;
      warnedCharges.add(orderId);
      logger?.warn(
        { orderId, eventId },
        "Stripe hasn't confirmed an approved ticket payment after 30 minutes: check the payment in Stripe, and that the webhook endpoint sends payment_intent.succeeded and payment_intent.canceled",
      );
    }
  }

  return {
    decide,
    endRequest,
    voidRequest,
    releaseHold,
    lapseRequests,
    warnUnconfirmedCharges,
  };
}

export type TicketApprovals = ReturnType<typeof createTicketApprovals>;
