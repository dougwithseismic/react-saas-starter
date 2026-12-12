/**
 * Event tickets service coordinator and public facade (PRD 147, parts B1,
 * B2a, B2b, C2, C3).
 *
 * Composes the domain sub-modules (`tickets-shared`, `tickets-emails`,
 * `tickets-waitlist`, `tickets-tiers`, `tickets-checkout`,
 * `tickets-approvals`, `tickets-cancellations`, `tickets-orders`,
 * `tickets-holder`) and re-exports every public helper and type so external
 * callers depend only on `modules/events/tickets.js`.
 */
import type { Database } from "@repo/db";
import { createTicketApprovals } from "./tickets-approvals.js";
import { createTicketCancellations } from "./tickets-cancellations.js";
import { createTicketCheckout } from "./tickets-checkout.js";
import { createTicketEmails } from "./tickets-emails.js";
import { createTicketHolder } from "./tickets-holder.js";
import { createTicketOrders } from "./tickets-orders.js";
import {
  type EventRow,
  sellsTickets,
  type TicketsDeps,
  type TicketsRuntime,
} from "./tickets-shared.js";
import { createTicketTiers } from "./tickets-tiers.js";
import { createTicketWaitlist } from "./tickets-waitlist.js";

export { ticketCodeUses } from "./tickets-access.js";
export {
  countsOf,
  eventLeftOf,
  looksAutomated,
  newCode,
  productOf,
  remainingOf,
  sellsTickets,
  type TicketOrders,
  type TicketsDeps,
  type TicketsLogger,
  type TicketVisitor,
  tiersOf,
} from "./tickets-shared.js";

export function createTickets(db: Database, deps: TicketsDeps) {
  const origin = deps.origin.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const { secret, logger } = deps;
  const gateway = () => deps.gateway?.() ?? null;
  const checkoutOn = () =>
    !!gateway() && (!!deps.publishableKey || !!deps.hostedCheckout);
  /** An event's fields, for a ticket email whose design holds one. */
  const fieldsOf = (event: EventRow) => async () =>
    (await deps.emailFields?.(event)) ?? {};

  const runtime: TicketsRuntime = {
    db,
    deps,
    origin,
    now,
    secret,
    logger,
    gateway,
    checkoutOn,
    fieldsOf,
  };

  const emails = createTicketEmails(runtime);
  const waitlist = createTicketWaitlist(runtime, emails);
  const tiers = createTicketTiers(runtime);
  const checkout = createTicketCheckout(runtime, emails);
  const approvals = createTicketApprovals(runtime, emails, waitlist);
  const cancellations = createTicketCancellations(runtime, emails, approvals);
  const orders = createTicketOrders(runtime, emails, approvals);
  const holder = createTicketHolder(runtime, emails, waitlist);

  return {
    forEvent: tiers.forEvent,
    heldCount: tiers.heldCount,
    adminView: tiers.adminView,
    save: tiers.save,
    checkout: checkout.checkout,
    ticket: holder.ticket,
    qrImage: holder.qrImage,
    editTicket: holder.editTicket,
    transferTicket: holder.transferTicket,
    cancelTicket: holder.cancelTicket,
    orderSide: orders.orderSide,
    mailTickets: emails.mailTickets,
    decide: approvals.decide,
    joinWaitlist: waitlist.joinWaitlist,
    leaveWaitlist: waitlist.leaveWaitlist,
    eventCancelled: cancellations.eventCancelled,
    refundEveryone: cancellations.refundEveryone,
    /**
     * Ends lapsed checkouts, lapses requests and offers, offers freed
     * places, tells late cancellations and sends the emails due (the tick).
     */
    async tick() {
      const step = (work: () => Promise<unknown>, words: string) =>
        work().catch((error: unknown) =>
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            words,
          ),
        );
      await step(orders.expireHolds, "Ending lapsed ticket checkouts failed");
      await step(
        approvals.lapseRequests,
        "Lapsing unanswered ticket requests failed",
      );
      await step(
        approvals.warnUnconfirmedCharges,
        "Checking approved ticket payments failed",
      );
      await step(waitlist.tendWaitlists, "Offering waitlist places failed");
      await step(() => emails.mailOffers(), "Sending waitlist offers failed");
      await step(
        cancellations.tellLateCancels,
        "Telling a cancelled event's holders failed",
      );
      const notices = await emails
        .mailHolderNotices()
        .catch((error: unknown) => {
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Sending ticket holders' reminders failed",
          );
          return { sent: 0, failed: 0 };
        });
      const sent = await emails.mailTickets();
      return {
        sent: sent.sent + notices.sent,
        failed: sent.failed + notices.failed,
      };
    },
    sellsTickets: (eventId: string) => sellsTickets(db, eventId),
  };
}

export type Tickets = ReturnType<typeof createTickets>;
