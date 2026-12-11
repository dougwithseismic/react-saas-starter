/**
 * Store order & Stripe webhook side for tickets (PRD 147, parts B1, B2b):
 * issuing tickets on payment confirmation, authorising manual-capture
 * approval holds, refunding sold-out/unissued late payments, and expiring
 * lapsed checkout holds on the tick.
 */
import { eventPath, formatPrice } from "@repo/contracts";
import { and, eq, inArray, isNotNull, lte, ne, schema, sql } from "@repo/db";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import { revokeGrants } from "../store/bundles.js";
import { recordOrderEvent, refundPending } from "../store/timeline.js";
import { ticketCodeUses } from "./tickets-access.js";
import type { TicketApprovals } from "./tickets-approvals.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  approvalFor,
  askRefund,
  type EventRow,
  type OrderRow,
  placesFit,
  releaseKeys,
  requestEnds,
  type TicketOrders,
  type TicketsRuntime,
} from "./tickets-shared.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
  storeDiscounts: discounts,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

export function createTicketOrders(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "mailTickets" | "mailRequested">,
  approvals: Pick<TicketApprovals, "voidRequest" | "releaseHold">,
) {
  const { db, deps, origin, now, logger, gateway, fieldsOf } = runtime;

  /**
   * A code paid for past its limit (a buyer whose hold lapsed paid after
   * another took the last use): the sale stands, and the order says so.
   */
  async function noteOverLimit(
    tx: BillingTransaction,
    order: typeof orders.$inferSelect,
    at: Date,
  ) {
    for (const code of order.promotionCodes) {
      const [row] = await tx
        .select()
        .from(discounts)
        .where(eq(discounts.code, code));
      if (!row?.eventId || row.maxRedemptions === null) continue;
      const used = await ticketCodeUses(tx, code);
      if (used <= row.maxRedemptions) continue;
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: `${code} has been used ${used} times, past its limit of ${row.maxRedemptions}: this order was paid after its checkout's hold lapsed, so the sale stands`,
        at,
      });
    }
  }

  async function refundUnissued(orderId: string, why: string) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return;
    const pending = await refundPending(db, order);
    const owed = order.total - order.amountRefunded - pending;
    if (owed <= 0) return;
    const money = formatPrice(owed, order.currency);
    await askRefund(runtime, order, owed, pending, {
      key: `ticket-unissued-${order.id}`,
      why: `no tickets were issued: ${why}`,
      owed: `No tickets were issued (${why}) and this order is owed ${money}`,
      failed: `No tickets were issued (${why}) and refunding this order's ${money} failed`,
      log: "Refunding a ticket order nothing was issued for failed; refund it from Admin → Store → Orders",
    });
  }

  /**
   * A paid ticket order nothing was issued for: its lines' grants taken
   * back, and once it commits, Stripe asked to refund what's left.
   */
  async function giveBack(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
    why: string,
    at: Date,
  ) {
    const lines = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(
        and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ticket")),
      );
    await revokeGrants(tx, {
      orderId: order.id,
      ids: lines.map((line) => line.id),
      why,
      at,
    });
    context.afterCommit(() => void refundUnissued(order.id, why));
  }

  /** Refunds an order whose event filled first, and tells its buyer. */
  async function refundSoldOut(orderId: string, event: EventRow) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return;
    const stripe = gateway();
    const amount = order.total - order.amountRefunded;
    if (stripe && order.stripePaymentIntentId && amount > 0) {
      try {
        const made = await stripe.refund({
          paymentIntentId: order.stripePaymentIntentId,
          amount,
          orderId,
          reason: "requested_by_customer",
          idempotencyKey: `ticket-sold-out-${orderId}`,
        });
        await db
          .insert(schema.storeOrderEvents)
          .values({
            id: crypto.randomUUID(),
            orderId,
            kind: "refund_requested",
            message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ${event.title} sold out before the payment went through`,
            stripeRefundId: made.id,
            amount: made.amount,
            refundedAfter: order.amountRefunded + made.amount,
          })
          .onConflictDoNothing()
          .catch(() => undefined);
      } catch (error) {
        logger?.warn(
          { orderId, errorName: error instanceof Error ? error.name : "Error" },
          "Refunding a ticket order whose event sold out failed; refund it from Admin → Store → Orders",
        );
        await recordOrderEvent(db, {
          orderId,
          kind: "note",
          message: `${event.title} sold out before the payment went through, and the refund failed: refund it here`,
          at: new Date(),
        }).catch(() => undefined);
        return;
      }
    }
    if (!deps.sendEmail || !deps.emailReady || !order.email) return;
    try {
      await deps.sendEmail(
        {
          kind: "ticket",
          email: order.email,
          name: order.name?.split(" ")[0] || "there",
          subject: `${event.title} sold out: your payment is coming back`,
          body: `${event.title} sold out while you were paying, so we couldn't issue your tickets. We've refunded your ${formatPrice(amount, order.currency)} in full: it shows on your statement in 5 to 10 days. Sorry about that.`,
          title: "See the event",
          url: `${origin}${eventPath(event.slug ?? "")}`,
        },
        {
          idempotencyKey: `ticket-sold-out-${orderId}`,
          fields: fieldsOf(event),
        },
      );
    } catch {
      logger?.warn({ orderId }, "The sold-out ticket email failed");
    }
  }

  /**
   * A paid ticket order, inside Stripe's webhook transaction: its tickets
   * are counted again with the event's row held. They fit: valid, and
   * emailed once it commits. They don't (a lapsed hold that was taken):
   * void, the lines taken back, and Stripe asked to refund the order.
   */
  const orderSide: TicketOrders = {
    async issue(tx, order, context) {
      const own = await tx
        .select()
        .from(tickets)
        .where(eq(tickets.orderId, order.id));
      if (!own.length) return;
      const at = new Date();
      if (order.status === "refunded") {
        await tx
          .update(tickets)
          .set({
            status: "void",
            voidReason: "refunded",
            voidedAt: at,
            updatedAt: at,
          })
          .where(
            and(eq(tickets.orderId, order.id), ne(tickets.status, "void")),
          );
        return;
      }
      const waiting = own.filter(
        (row) =>
          row.status === "held" ||
          // Charged once the host said yes (part B2b).
          row.status === "pending" ||
          (row.status === "void" && row.voidReason === "expired"),
      );
      if (!waiting.length) {
        // Charged after its request ended (part B2b): a capture that went
        // through as the event was cancelled, or one that seemed to fail
        // and then lapsed. Nothing to issue, so it all goes back.
        if (
          own.some(
            (row) =>
              row.status === "void" && requestEnds.has(row.voidReason ?? ""),
          )
        )
          await giveBack(
            tx,
            order,
            context,
            "its request had ended before the payment went through",
            at,
          );
        return;
      }
      // A waitlist offer this order bought (part B2b) is done.
      await tx
        .update(waitlist)
        .set({ status: "bought", updatedAt: at })
        .where(eq(waitlist.orderId, order.id));
      const eventId = waiting[0]?.eventId ?? "";
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) return;
      // Paid after its event was cancelled (a checkout still open then):
      // nothing to go to, so it all goes back.
      if (event.cancelledAt) {
        await tx
          .update(tickets)
          .set({
            status: "void",
            voidReason: "event_cancelled",
            voidedAt: at,
            approvalUntil: null,
            updatedAt: at,
          })
          .where(
            inArray(
              tickets.id,
              waiting.map((row) => row.id),
            ),
          );
        await giveBack(
          tx,
          order,
          context,
          `${event.title} was cancelled before the payment went through`,
          at,
        );
        return;
      }
      const fits = await placesFit(tx, event, waiting, order.id);
      const ids = waiting.map((row) => row.id);
      if (fits) {
        await tx
          .update(tickets)
          .set({
            status: "valid",
            voidReason: null,
            voidedAt: null,
            approvalUntil: null,
            issuedAt: sql`coalesce(${tickets.issuedAt}, ${at.toISOString()}::timestamptz)`,
            updatedAt: at,
          })
          .where(inArray(tickets.id, ids));
        await noteOverLimit(tx, order, at);
        context.afterCommit(() => {
          runtime.deps.analytics?.capture(
            "event.ticket_purchased",
            order.userId ?? `event:${event.id}`,
            {
              event: event.id,
              order: order.id,
              amount: order.total,
              currency: order.currency,
              quantity: ids.length,
            },
          );
          void emails.mailTickets({ ids }).catch(() => undefined);
        });
        return;
      }
      await tx
        .update(tickets)
        .set({
          status: "void",
          voidReason: "sold_out",
          voidedAt: at,
          updatedAt: at,
        })
        .where(inArray(tickets.id, ids));
      const lines = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(
          and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ticket")),
        );
      await revokeGrants(tx, {
        orderId: order.id,
        ids: lines.map((line) => line.id),
        why: `${event.title} sold out before the payment went through`,
        at,
      });
      context.afterCommit(() => void refundSoldOut(order.id, event));
    },
    async authorised(tx, order, context) {
      // Its tickets checkout asked the host's yes for, still held: by the
      // request it gave them, whatever the tier says now.
      const own = await tx
        .select({ ticket: tickets })
        .from(tickets)
        .where(
          and(
            eq(tickets.orderId, order.id),
            eq(tickets.status, "held"),
            isNotNull(tickets.requestId),
          ),
        );
      if (!own.length) return;
      const at = new Date();
      const eventId = own[0]?.ticket.eventId ?? "";
      // Held, so a cancel can't land between this read and the request
      // being made: either it's seen here, or it waits and finds the
      // request to end.
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      // Its event was cancelled while they paid: released, not asked.
      if (event?.cancelledAt) {
        await approvals.voidRequest(
          tx,
          own.map((row) => row.ticket.id),
          order,
          "event_cancelled",
          at,
        );
        context.afterCommit(
          () => void approvals.releaseHold(order, releaseKeys.event_cancelled),
        );
        return;
      }
      const until = new Date(at.getTime() + approvalFor);
      await tx
        .update(tickets)
        .set({
          status: "pending",
          requestId: order.id,
          approvalUntil: until,
          updatedAt: at,
        })
        .where(
          inArray(
            tickets.id,
            own.map((row) => row.ticket.id),
          ),
        );
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: `The card is authorised, not charged: these tickets need your yes in Admin → Events by ${until.toUTCString()}, or the hold is released`,
        at,
      });
      context.afterCommit(() => {
        if (event)
          void emails
            .mailRequested(
              event,
              own.map((row) => ({ ...row.ticket, approvalUntil: until })),
              {
                name: order.name,
                total: order.total,
                currency: order.currency,
              },
            )
            .catch(() => undefined);
      });
    },
  };

  /**
   * Ends the checkouts whose 15-minute hold lapsed, so they can't be paid
   * for places someone else may take (Stripe's session lasts 30 minutes at
   * least). Their held tickets stop counting at once; the webhook checks
   * again should one be paid before Stripe ends it.
   */
  async function expireHolds() {
    const stripe = gateway();
    const lapsed = await db
      .selectDistinct({ id: orders.id, session: orders.stripeSessionId })
      .from(orders)
      .innerJoin(tickets, eq(tickets.orderId, orders.id))
      .where(
        and(
          eq(orders.status, "pending"),
          lte(orders.reservedUntil, sql`now()`),
          isNotNull(orders.stripeSessionId),
          eq(tickets.status, "held"),
        ),
      )
      .limit(50);
    for (const order of lapsed) {
      if (!stripe || !order.session) break;
      try {
        if ((await stripe.expireSession(order.session)) === "complete")
          continue;
        // Asked once: the webhook closes the order.
        await db
          .update(orders)
          .set({ reservedUntil: null, updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
      } catch {
        logger?.warn(
          { orderId: order.id },
          "Ending a lapsed ticket checkout failed",
        );
      }
    }
    // Held tickets of an order that's closed unpaid are void, and pending
    // ones whose card hold went (Stripe releases it after 7 days).
    const at = now();
    await db
      .update(tickets)
      .set({
        status: "void",
        voidReason: "expired",
        voidedAt: at,
        approvalUntil: null,
        updatedAt: at,
      })
      .where(
        and(
          inArray(tickets.status, ["held", "pending"]),
          isNotNull(tickets.orderId),
          inArray(
            tickets.orderId,
            db
              .select({ id: orders.id })
              .from(orders)
              .where(
                inArray(orders.status, ["expired", "failed", "cancelled"]),
              ),
          ),
        ),
      );
  }

  return {
    orderSide,
    expireHolds,
  };
}

export type TicketOrdersService = ReturnType<typeof createTicketOrders>;
