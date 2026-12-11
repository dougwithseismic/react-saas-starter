/**
 * Cancelled event handling and bulk refunds (PRD 147, part B2b):
 * releasing pending requests, closing waitlists, refunding every paid order
 * ("Refund everyone"), and notifying ticket holders (with tick retries).
 */
import {
  eventWhenWords,
  formatPrice,
  type TicketRefundAll,
} from "@repo/contracts";
import { and, eq, gt, inArray, isNull, lte, or, schema, sql } from "@repo/db";
import { readStoreSettings } from "../store/service.js";
import { refundPending } from "../store/timeline.js";
import type { TicketApprovals } from "./tickets-approvals.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  askRefund,
  cancelGrace,
  type EventRow,
  fail,
  mailBatch,
  mailFresh,
  refundableOrders,
  type TicketRow,
  type TicketsRuntime,
} from "./tickets-shared.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
} = schema;

export function createTicketCancellations(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "ticketMail">,
  approvals: Pick<TicketApprovals, "endRequest">,
) {
  const { db, deps, now, logger } = runtime;

  /** Refunds a cancelled event's paid orders what's left: see refundEveryone. */
  async function refundOrders(event: EventRow) {
    const settings = await readStoreSettings(db);
    const asked = new Set<string>();
    let refunded = 0;
    let failed = 0;
    let amount = 0;
    for (const order of await refundableOrders(db, event.id)) {
      // What's left once refunds already on their way land.
      const pending = await refundPending(db, order);
      const owed = order.total - order.amountRefunded - pending;
      if (owed <= 0) continue;
      const money = formatPrice(owed, order.currency);
      const made = await askRefund(runtime, order, owed, pending, {
        key: `event-cancelled-${order.id}-${order.amountRefunded + pending}`,
        why: `${event.title} was cancelled`,
        owed: `${event.title} was cancelled and this order is owed ${money}`,
        failed: `${event.title} was cancelled and refunding this order's ${money} failed`,
        log: "Refunding a cancelled event's order failed; refund it from Admin → Store → Orders",
      });
      if (!made) {
        failed += 1;
        continue;
      }
      refunded += 1;
      amount += made;
      asked.add(order.id);
    }
    return {
      refunded,
      failed,
      amount,
      currency: settings.currency,
      asked,
    } satisfies TicketRefundAll & { asked: Set<string> };
  }

  /**
   * Tells a cancelled event's ticket holders, one email each, once (each
   * ticket's claimed first). `ids`: these tickets (whatever's happened to
   * them since); none: those of events cancelled a while ago that weren't
   * told (the tick, after a crash).
   */
  async function tellCancelled(
    event: EventRow,
    { ids, asked = new Set<string>() }: { ids: string[]; asked?: Set<string> },
  ) {
    if (!deps.sendEmail || !deps.emailReady || !ids.length) return;
    const claimed = await db
      .update(tickets)
      .set({ cancelToldAt: now() })
      .where(and(inArray(tickets.id, ids), isNull(tickets.cancelToldAt)))
      .returning();
    const byEmail = new Map<string, TicketRow[]>();
    for (const row of claimed) {
      const key = row.email.toLowerCase();
      byEmail.set(key, [...(byEmail.get(key) ?? []), row]);
    }
    for (const list of byEmail.values()) {
      const first = list[0] as TicketRow;
      const back = list.some((row) => row.orderId && asked.has(row.orderId));
      try {
        await emails.ticketMail(
          event,
          first,
          {
            subject: `${event.title} is cancelled`,
            body: `${event.title} (${eventWhenWords(event)}) is cancelled, so ${list.length > 1 ? "your tickets aren't" : "your ticket isn't"} needed. Sorry for the change of plans.${back ? " Every ticket is being refunded in full to whoever paid for it: it shows on their statement in 5 to 10 days." : ""}`,
          },
          `ticket-event-cancelled-${list.map((row) => row.id).join(".")}`.slice(
            0,
            255,
          ),
        );
      } catch {
        logger?.warn(
          { eventId: event.id },
          "A cancelled event's ticket email failed; the tick retries",
        );
        await db
          .update(tickets)
          .set({ cancelToldAt: null })
          .where(
            inArray(
              tickets.id,
              list.map((row) => row.id),
            ),
          );
      }
    }
  }

  /** One cancelled date's tickets: see eventCancelled. */
  async function cancelDate(eventId: string, refund: boolean) {
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event?.cancelledAt) return;
    const requests = await db
      .selectDistinct({ requestId: tickets.requestId })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "pending")));
    for (const { requestId } of requests)
      if (requestId)
        await approvals.endRequest(event, requestId, "event_cancelled");
    await db
      .update(waitlist)
      .set({ status: "closed", updatedAt: new Date() })
      .where(
        and(
          eq(waitlist.eventId, eventId),
          inArray(waitlist.status, ["waiting", "offered"]),
        ),
      );
    // Who holds a ticket now: told after the refunds are asked for,
    // which void their tickets once Stripe confirms them.
    const holders = await db
      .select({ id: tickets.id })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "valid")));
    const asked = refund
      ? (await refundOrders(event)).asked
      : new Set<string>();
    await tellCancelled(event, {
      ids: holders.map((row) => row.id),
      asked,
    });
  }

  /**
   * After an event (or some dates of a series) is cancelled: requests
   * waiting for a yes are released, the waitlist closes, every paid order
   * is refunded in full when the host asked, and each ticket holder is
   * told, once.
   */
  async function eventCancelled(
    eventIds: string[],
    { refund }: { refund: boolean },
  ) {
    // Only dates with tickets or a waitlist have anything to do.
    const [sold, lined] = await Promise.all([
      db
        .selectDistinct({ id: tickets.eventId })
        .from(tickets)
        .where(inArray(tickets.eventId, eventIds)),
      db
        .selectDistinct({ id: waitlist.eventId })
        .from(waitlist)
        .where(inArray(waitlist.eventId, eventIds)),
    ]);
    const due = new Set([...sold, ...lined].map((row) => row.id));
    for (const eventId of eventIds) {
      if (!due.has(eventId)) continue;
      await cancelDate(eventId, refund).catch((error: unknown) =>
        logger?.warn(
          {
            eventId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Handling a cancelled event's tickets failed; the tick tells its holders, and Refund everyone refunds them",
        ),
      );
    }
  }

  /**
   * Refund everyone: asks Stripe to refund every paid order of a
   * cancelled event in full, booking fees included (Stripe's
   * `charge.refunded` then voids their tickets, and the store emails each
   * buyer). The same order is never refunded twice: the key carries what
   * it had refunded before. One that can't be is noted on its order.
   */
  async function refundEveryone(eventId: string): Promise<TicketRefundAll> {
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw fail(404, "That event isn't here any more");
    if (!event.cancelledAt)
      throw fail(
        409,
        "Cancel the event first: refunding everyone is for a cancelled event",
      );
    const { asked: _, ...done } = await refundOrders(event);
    return done;
  }

  /** Holders of events cancelled a while ago who weren't told (a crash). */
  async function tellLateCancels() {
    const due = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          isNull(tickets.cancelToldAt),
          lte(events.cancelledAt, new Date(now().getTime() - cancelGrace)),
          // Not weeks late: an event cancelled long ago (before its holders
          // were told at all) isn't news to send now.
          gt(events.cancelledAt, new Date(now().getTime() - mailFresh)),
          gt(events.endsAt, now()),
          or(
            eq(tickets.status, "valid"),
            and(
              eq(tickets.status, "void"),
              eq(tickets.voidReason, "refunded"),
              sql`${tickets.voidedAt} >= ${events.cancelledAt}`,
            ),
          ),
        ),
      )
      .limit(mailBatch);
    const byEvent = new Map<string, { event: EventRow; ids: string[] }>();
    for (const { ticket, event } of due) {
      const group = byEvent.get(event.id) ?? { event, ids: [] };
      group.ids.push(ticket.id);
      byEvent.set(event.id, group);
    }
    for (const { event, ids } of byEvent.values())
      await tellCancelled(event, { ids });
  }

  return {
    eventCancelled,
    refundEveryone,
    tellLateCancels,
  };
}

export type TicketCancellations = ReturnType<typeof createTicketCancellations>;
