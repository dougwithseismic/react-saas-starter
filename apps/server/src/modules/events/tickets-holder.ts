/**
 * Ticket holder self-service & page (PRD 147, parts B1, B2a):
 * signed-link ticket view (`ticket`), email QR GIF (`qrImage`), attendee
 * edits (`editTicket`), passing tickets on (`transferTicket`), and
 * self-serve cancellation with partial Stripe refunds (`cancelTicket`).
 */
import {
  type EventPlace,
  eventCalendar,
  eventPath,
  formatPrice,
  joinOpensAt,
  type PublicTicket,
  placeHasVenue,
  placeIsOnline,
  type TicketCancel,
  type TicketSettings,
  type TicketStatus,
  type TicketTransfer,
  ticketAnswers,
  ticketEditInputSchema,
  ticketPassedOnMessage,
  ticketPath,
  ticketTransferInputSchema,
  ticketVoidWords,
} from "@repo/contracts";
import { and, eq, inArray, ne, schema, sql } from "@repo/db";
import { locationOf, statusOf } from "../community/events.js";
import { readStoreSettings } from "../store/service.js";
import { recordOrderEvent, refundPending } from "../store/timeline.js";
import { ticketLinkOf } from "./ticket-links.js";
import { ticketQrGif, ticketQrSvg } from "./ticket-qr.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  askRefund,
  cancelUntil,
  type EventRow,
  type Executor,
  fail,
  newCode,
  qrContent,
  settingsOf,
  type TicketRow,
  type TicketsRuntime,
} from "./tickets-shared.js";
import type { TicketWaitlistService } from "./tickets-waitlist.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  storeOrders: orders,
} = schema;

export function createTicketHolder(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "mailTickets">,
  waitlistService: Pick<TicketWaitlistService, "offerPlaces">,
) {
  const { db, deps, origin, now, secret, fieldsOf } = runtime;

  async function ticketById(id: string) {
    const [row] = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(eq(tickets.id, id));
    return row ?? null;
  }

  /** The ticket a link opens: null for none, refused once it was passed on. */
  async function byLink(token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) return null;
    const found = await ticketById(link.id);
    if (!found) return null;
    if (found.ticket.version !== link.version)
      throw fail(410, ticketPassedOnMessage);
    return found;
  }

  async function ticket(token: string): Promise<PublicTicket | null> {
    const found = await byLink(token);
    if (!found) return null;
    const { ticket: row, event } = found;
    const at = now();
    const [settings, options] = await Promise.all([
      readStoreSettings(db),
      settingsOf(db, event.id),
    ]);
    // Changes stop when it starts, or once it's void or cancelled.
    const open =
      row.status === "valid" &&
      !event.cancelledAt &&
      at.getTime() < event.startsAt.getTime();
    const until = cancelUntil(event, options);
    const slug = event.slug ?? "";
    const url = `${origin}${eventPath(slug)}`;
    const place = event.place as EventPlace;
    const opens = joinOpensAt(event.startsAt).getTime();
    const join =
      row.status === "valid" &&
      !event.cancelledAt &&
      placeIsOnline(place) &&
      event.meetingUrl &&
      at.getTime() >= opens &&
      at.getTime() < event.endsAt.getTime()
        ? event.meetingUrl
        : null;
    return {
      id: row.id,
      code: row.code,
      status: row.status as TicketStatus,
      voidReason:
        row.status === "void"
          ? (ticketVoidWords[row.voidReason ?? ""] ??
            "This ticket isn't valid.")
          : null,
      name: row.name,
      email: row.email,
      tier: row.tierName,
      price: row.price,
      currency: settings.currency,
      event: {
        title: event.title,
        slug,
        href: eventPath(slug),
        startsAt: event.startsAt.toISOString(),
        endsAt: event.endsAt.toISOString(),
        timeZone: event.timeZone,
        status: statusOf(event, at),
        place,
        venue: placeHasVenue(place)
          ? {
              name: event.venueName,
              address: event.address,
              mapUrl: event.mapUrl,
            }
          : null,
        doorsOpenAt: event.doorsOpenAt?.toISOString() ?? null,
        refundPolicy: event.refundPolicy,
        calendar: eventCalendar(origin, {
          id: event.id,
          title: event.title,
          description: event.summary || event.description,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          location: locationOf(event, url),
          slug,
        }),
      },
      join,
      qr: ticketQrSvg(qrContent(origin, secret, row.id, row.version)),
      href: ticketPath(token),
      fee: row.fee,
      answers: options.questions.flatMap((question) => {
        const value = row.answers[question.id];
        return value ? [{ id: question.id, label: question.label, value }] : [];
      }),
      questions: options.questions.filter(
        (question) => question.per === "ticket",
      ),
      editable: open,
      transferable: open && options.transfers,
      cancellation:
        open && until && at.getTime() < until.getTime()
          ? { until: until.toISOString(), refund: row.orderId ? row.price : 0 }
          : null,
      cancelHours: options.cancellation?.hoursBefore ?? null,
      approvalUntil:
        row.status === "pending"
          ? (row.approvalUntil?.toISOString() ?? null)
          : null,
    };
  }

  /** A ticket's QR code as a GIF, for its email; null for a bad token. */
  async function qrImage(token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) return null;
    const found = await ticketById(link.id);
    if (!found || found.ticket.version !== link.version) return null;
    return ticketQrGif(qrContent(origin, secret, link.id, link.version));
  }

  /**
   * A ticket its link's holder is changing, its row held: good, the link
   * its latest, and its event neither cancelled nor started.
   */
  async function forChange(tx: Executor, token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) throw fail(404, "That ticket isn't here");
    const [found] = await tx
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(eq(tickets.id, link.id))
      .for("update", { of: tickets });
    if (!found) throw fail(404, "That ticket isn't here");
    const { ticket: row, event } = found;
    if (row.version !== link.version) throw fail(410, ticketPassedOnMessage);
    if (row.status !== "valid")
      throw fail(409, "This ticket isn't valid any more");
    // Admitted at the door (part C1): it's been used.
    if (row.checkedInAt)
      throw fail(409, "This ticket was used at the door, so it can't change");
    if (event.cancelledAt) throw fail(409, "This event is cancelled");
    if (now().getTime() >= event.startsAt.getTime())
      throw fail(409, "This event has started, so its tickets can't change");
    return { row, event, options: await settingsOf(tx, event.id) };
  }

  /** The order's answers on a ticket, which its holder doesn't change. */
  const orderAnswersOf = (row: TicketRow, options: TicketSettings) =>
    Object.fromEntries(
      Object.entries(row.answers).filter(([id]) =>
        options.questions.some(
          (question) => question.id === id && question.per === "order",
        ),
      ),
    );

  /** Its holder fixes the attendee's name and their answers. */
  async function editTicket(token: string, raw: unknown) {
    const input = ticketEditInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const { row, options } = await forChange(tx, token);
      const own = ticketAnswers(options.questions, input.answers, "ticket");
      if (own.issue) throw fail(400, own.issue);
      await tx
        .update(tickets)
        .set({
          name: input.name,
          answers: { ...orderAnswersOf(row, options), ...own.answers },
          updatedAt: now(),
        })
        .where(eq(tickets.id, row.id));
    });
    return ticket(token);
  }

  /**
   * Passes a ticket on: it's the new attendee's, its link moves on (the
   * old one stops working), it gets a new door code (the old holder's
   * email no longer matches it), and they get it by email. Their answers
   * are theirs to give; the order's stay.
   */
  async function transferTicket(
    token: string,
    raw: unknown,
  ): Promise<TicketTransfer> {
    const input = ticketTransferInputSchema.parse(raw);
    if (!deps.sendEmail || !deps.emailReady)
      throw fail(
        503,
        "Tickets can't be passed on while this site can't send email",
      );
    const moved = await db.transaction(async (tx) => {
      const { row, event, options } = await forChange(tx, token);
      if (!options.transfers)
        throw fail(409, "This event's tickets can't be passed on");
      if (input.email === row.email.toLowerCase())
        throw fail(400, "It's already theirs: change the name on it instead");
      const [next] = await tx
        .update(tickets)
        .set({
          name: input.name,
          email: input.email,
          answers: orderAnswersOf(row, options),
          version: row.version + 1,
          code: newCode(),
          emailedAt: null,
          updatedAt: now(),
        })
        .where(and(eq(tickets.id, row.id), eq(tickets.version, row.version)))
        .returning();
      if (!next) throw fail(409, "This ticket just changed. Reload to see it.");
      return { row, next, event };
    });
    // Theirs now: a failed send is retried by the tick.
    await emails
      .mailTickets({
        ids: [moved.next.id],
        passedOnBy: moved.row.name,
      })
      .catch(() => undefined);
    // Its last holder hears it went, in case the link was someone else's.
    await deps
      .sendEmail(
        {
          kind: "ticket",
          email: moved.row.email,
          name: moved.row.name.split(" ")[0] || "there",
          subject: `Your ticket for ${moved.event.title} was passed on`,
          body: `Your ${moved.row.tierName} ticket for ${moved.event.title} is now ${moved.next.name}'s, and they've been emailed it. Its old link doesn't open it any more, and its old code (${moved.row.code}) doesn't get in.`,
          title: "See the event",
          url: `${origin}${eventPath(moved.event.slug ?? "")}`,
        },
        {
          idempotencyKey: `ticket-passed-on-${moved.next.id}-${moved.next.version}`,
          fields: fieldsOf(moved.event),
        },
      )
      .catch(() => undefined);
    return { sentTo: moved.next.email };
  }

  /**
   * What a cancelled ticket's order owes it, its row held: its price, up
   * to what's left to refund; nothing when that would refund the order in
   * full while another of its tickets stands. With the note that says so.
   */
  async function owedFor(tx: Executor, row: TicketRow) {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, row.orderId ?? ""))
      .for("update");
    if (!order) return null;
    const money = (amount: number) => formatPrice(amount, order.currency);
    const who = `Ticket ${row.code} (${row.name}) was cancelled from its page`;
    const left = order.total - order.amountRefunded;
    const amount = Math.min(row.price, left);
    if (amount <= 0) return { order, refund: 0, message: who };
    const [standing] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(tickets)
      .where(
        and(
          eq(tickets.orderId, order.id),
          ne(tickets.id, row.id),
          inArray(tickets.status, ["valid", "held", "pending"]),
        ),
      );
    if (amount >= left && Number(standing?.n ?? 0) > 0)
      return {
        order,
        refund: 0,
        message: `${who} and is owed ${money(row.price)}, but only ${money(left)} of this order is left to refund and its other tickets stand: refunding it would refund the order in full and void them, so it wasn't refunded. Check this order's refunds`,
      };
    return {
      order,
      refund: amount,
      message: `${who} and is owed ${money(amount)}: asking Stripe to refund it`,
    };
  }

  /**
   * Refunds a cancelled ticket what its order owes it through Stripe:
   * what Stripe was asked for, or 0 when it can't be (noted to do here).
   */
  async function refundTicket(
    row: TicketRow,
    event: EventRow,
    order: typeof orders.$inferSelect,
    amount: number,
  ): Promise<number> {
    const money = formatPrice(amount, order.currency);
    return askRefund(runtime, order, amount, await refundPending(db, order), {
      key: `ticket-cancel-${row.id}`,
      why: `ticket ${row.code} for ${event.title} was cancelled from its page`,
      owed: `Ticket ${row.code} was cancelled and is owed ${money}`,
      failed: `Ticket ${row.code} was cancelled and its refund of ${money} failed`,
      log: "Refunding a cancelled ticket failed; refund it from Admin → Store → Orders",
    });
  }

  /**
   * Its holder cancels a ticket, when the event's policy allows it and
   * before its cut-off: void at once (the place is free), and a paid one
   * refunded its price through Stripe (the booking fee isn't). What it's
   * owed is worked out and noted on the order in the same transaction as
   * the void, with the order's row held, so a refund that never reaches
   * Stripe still shows there. One that would refund the order in full
   * while its other tickets stand (after a refund by amount) isn't made:
   * a refund in full takes back every ticket on it, so it's left to the
   * shop, noted.
   */
  async function cancelTicket(token: string): Promise<TicketCancel> {
    const at = now();
    const done = await db.transaction(async (tx) => {
      // Its order's row is held before the ticket's, as Stripe's webhook
      // holds them, so the two can't wait on each other.
      const link = ticketLinkOf(secret, token);
      const [peek] = link
        ? await tx
            .select({ orderId: tickets.orderId })
            .from(tickets)
            .where(eq(tickets.id, link.id))
        : [];
      if (peek?.orderId)
        await tx
          .select({ id: orders.id })
          .from(orders)
          .where(eq(orders.id, peek.orderId))
          .for("update");
      const { row, event, options } = await forChange(tx, token);
      const until = cancelUntil(event, options);
      if (!until)
        throw fail(
          409,
          "This event's tickets can't be cancelled here: ask its host",
        );
      if (at.getTime() >= until.getTime())
        throw fail(
          409,
          `Tickets can be cancelled until ${options.cancellation?.hoursBefore ?? 0} hours before it starts, so this one can't be now`,
        );
      await tx
        .update(tickets)
        .set({
          status: "void",
          voidReason: "cancelled",
          voidedAt: at,
          updatedAt: at,
        })
        .where(eq(tickets.id, row.id));
      const owed = row.orderId ? await owedFor(tx, row) : null;
      if (owed)
        await recordOrderEvent(tx, {
          orderId: owed.order.id,
          kind: "note",
          message: owed.message,
          at,
        });
      return { row, event, owed };
    });
    const settings = await readStoreSettings(db);
    const refunded = done.owed?.refund
      ? await refundTicket(
          done.row,
          done.event,
          done.owed.order,
          done.owed.refund,
        )
      : 0;
    // A paid ticket's refund is in its order's currency.
    const currency = done.owed?.order.currency ?? settings.currency;
    if (deps.sendEmail && deps.emailReady)
      await deps
        .sendEmail(
          {
            kind: "ticket",
            email: done.row.email,
            name: done.row.name.split(" ")[0] || "there",
            subject: `Your ticket for ${done.event.title} is cancelled`,
            body: `Your ${done.row.tierName} ticket for ${done.event.title} is cancelled, and its place has gone back.${refunded > 0 ? ` We've refunded ${formatPrice(refunded, currency)}: it shows on your statement in 5 to 10 days.` : ""}`,
            title: "See the event",
            url: `${origin}${eventPath(done.event.slug ?? "")}`,
          },
          {
            idempotencyKey: `ticket-cancelled-${done.row.id}`,
            fields: fieldsOf(done.event),
          },
        )
        .catch(() => undefined);
    await waitlistService.offerPlaces(done.event.id).catch(() => undefined);
    return { refund: refunded, currency };
  }

  return {
    ticket,
    qrImage,
    editTicket,
    transferTicket,
    cancelTicket,
  };
}

export type TicketHolder = ReturnType<typeof createTicketHolder>;
