/**
 * Ticket email builders and senders (PRD 147, parts B1, B2b, C2):
 * delivery of issued tickets, holder reminder/change/follow-up notices,
 * host approval request/outcome notices, and waitlist join/offer emails.
 */
import {
  type EmailBlock,
  type EventPlace,
  eventCalendar,
  eventClock,
  eventDay,
  eventPath,
  eventWhenWords,
  eventZoneName,
  formatPrice,
  placeHasVenue,
  placeIsOnline,
  type TicketEmailReason,
  ticketLimits,
  ticketPath,
} from "@repo/contracts";
import { and, asc, eq, gt, inArray, isNull, schema, sql } from "@repo/db";
import { locationOf } from "../community/events.js";
import { ticketHref, ticketToken } from "./ticket-links.js";
import { offerHref } from "./tickets-access.js";
import {
  type EventRow,
  mailBatch,
  mailFresh,
  type RequestEnd,
  type TicketRow,
  type TicketsRuntime,
  type WaiterRow,
} from "./tickets-shared.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  eventTicketNotices: holderNotices,
  eventTicketWaitlist: waitlist,
} = schema;

export function createTicketEmails(runtime: TicketsRuntime) {
  const { db, deps, origin, now, secret, logger, fieldsOf } = runtime;

  function whereWords(event: EventRow) {
    const place = event.place as EventPlace;
    const venue = placeHasVenue(place)
      ? [event.venueName, event.address].filter(Boolean).join(", ")
      : "";
    if (place === "hybrid") return `${venue || "In person"}, or online`;
    return venue || "Online";
  }

  /** When and where, as the top of a ticket email. */
  const eventTable = (event: EventRow): EmailBlock => ({
    type: "table",
    rows: [
      ["When", eventWhenWords(event)],
      ["Where", whereWords(event)],
    ],
    strong: 0,
  });

  /** Each ticket in an email: its tier and name, QR code and code. */
  function ticketLines(list: TicketRow[]): EmailBlock[] {
    return list.flatMap((ticket): EmailBlock[] => {
      const token = ticketToken(secret, ticket.id, ticket.version);
      return [
        { type: "heading", text: `${ticket.tierName} · ${ticket.name}` },
        {
          type: "image",
          src: `${origin}/api/tickets/${encodeURIComponent(token)}/qr.gif`,
          alt: `Ticket ${ticket.code}`,
          width: 180,
        },
        { type: "paragraph", text: `Ticket ${ticket.code}`, quiet: true },
        ...(list.length > 1
          ? [
              {
                type: "link" as const,
                href: `${origin}${ticketPath(token)}`,
                label: "Open this ticket",
              },
            ]
          : []),
      ];
    });
  }

  function calendarLinks(event: EventRow): EmailBlock[] {
    const slug = event.slug ?? "";
    const url = `${origin}${eventPath(slug)}`;
    const calendar = eventCalendar(origin, {
      id: event.id,
      title: event.title,
      description: event.summary || event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      location: locationOf(event, url),
      slug,
    });
    return [
      {
        type: "link",
        href: `${origin}${calendar.ics}`,
        label: "Add to your calendar",
      },
      { type: "link", href: calendar.google, label: "Add to Google Calendar" },
    ];
  }

  /** Several tickets in the buyer's own name: some are to be named later. */
  const namedLater = (list: TicketRow[]) =>
    list.length > 1 &&
    list.filter((row) => row.email === row.buyerEmail).length > 1;

  /**
   * Emails tickets not yet sent (or only these), one email per attendee
   * with all their tickets for the event. Each is claimed first, so two
   * servers never send one; a failure puts them back for the next tick.
   */
  async function mailTickets({
    ids,
    passedOnBy,
  }: {
    ids?: string[];
    passedOnBy?: string;
  } = {}) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          isNull(tickets.emailedAt),
          eq(tickets.status, "valid"),
          // Fresh: made valid, or passed on, lately.
          gt(tickets.updatedAt, new Date(at.getTime() - mailFresh)),
          ids ? inArray(tickets.id, ids) : undefined,
        ),
      )
      .orderBy(asc(tickets.createdAt), asc(tickets.code))
      .limit(mailBatch);
    const groups = new Map<string, { event: EventRow; list: TicketRow[] }>();
    for (const { ticket, event } of due) {
      const key = `${event.id}:${ticket.email.toLowerCase()}`;
      const group = groups.get(key) ?? { event, list: [] };
      group.list.push(ticket);
      groups.set(key, group);
    }
    let sent = 0;
    let failed = 0;
    for (const { event, list } of groups.values()) {
      const claimed = await db
        .update(tickets)
        .set({ emailedAt: now() })
        .where(
          and(
            inArray(
              tickets.id,
              list.map((row) => row.id),
            ),
            isNull(tickets.emailedAt),
          ),
        )
        .returning({ id: tickets.id });
      const mine = list.filter((row) =>
        claimed.some((one) => one.id === row.id),
      );
      if (!mine.length || event.cancelledAt) continue;
      const first = mine[0] as TicketRow;
      const blocks: EmailBlock[] = [
        eventTable(event),
        ...ticketLines(mine),
        ...calendarLinks(event),
      ];
      const many = mine.length > 1;
      try {
        await deps.sendEmail(
          {
            kind: "ticket",
            email: first.email,
            name: first.name.split(" ")[0] || "there",
            subject: passedOnBy
              ? `${passedOnBy} passed you a ticket for ${event.title}`
              : many
                ? `Your ${mine.length} tickets for ${event.title}`
                : `Your ticket for ${event.title}`,
            body: `${passedOnBy ? `${passedOnBy} passed you ${many ? `${mine.length} tickets` : "their ticket"}` : many ? `Here are your ${mine.length} tickets` : "Here's your ticket"} for ${event.title}. Show ${many ? "each" : "its"} QR code at the door, on your phone or printed.${placeIsOnline(event.place as EventPlace) ? " The online link is on your ticket's page from 15 minutes before it starts." : ""}${namedLater(mine) ? " Passing one on? Open it to put the attendee's name on it, or send it to them from its page." : ""}`,
            title: many ? "Open your first ticket" : "Open your ticket",
            blocks,
            url: `${origin}${ticketHref(secret, first.id, first.version)}`,
          },
          {
            idempotencyKey: `event-tickets-${mine
              .map((row) => (row.version ? `${row.id}~${row.version}` : row.id))
              .join(".")}`.slice(0, 255),
            fields: fieldsOf(event),
          },
        );
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A ticket email failed; the next run retries",
        );
        await db
          .update(tickets)
          .set({ emailedAt: null })
          .where(
            inArray(
              tickets.id,
              mine.map((row) => row.id),
            ),
          );
      }
    }
    return { sent, failed };
  }

  /**
   * The notices to ticket holders that are due (part C2): a reminder a day
   * and an hour before, a new time, and the email after the event. One
   * email per address with its tickets; claimed first, so two servers
   * never send one, and put back when it fails. A reminder or new time
   * is old news once the event has started, and nothing goes once every
   * ticket the address held is gone (refunded or passed on).
   */
  async function mailHolderNotices() {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({ notice: holderNotices, event: events })
      .from(holderNotices)
      .innerJoin(events, eq(events.id, holderNotices.eventId))
      .where(
        and(
          isNull(holderNotices.emailedAt),
          gt(holderNotices.createdAt, new Date(at.getTime() - mailFresh)),
        ),
      )
      .orderBy(asc(holderNotices.createdAt))
      .limit(mailBatch);
    let sent = 0;
    let failed = 0;
    for (const { notice, event } of due) {
      const [claimed] = await db
        .update(holderNotices)
        .set({ emailedAt: now() })
        .where(
          and(eq(holderNotices.id, notice.id), isNull(holderNotices.emailedAt)),
        )
        .returning({ id: holderNotices.id });
      if (!claimed) continue;
      const started = event.startsAt.getTime() <= at.getTime();
      if (
        !event.publishedAt ||
        event.cancelledAt ||
        (notice.kind !== "thanks" && started)
      )
        continue;
      const held = await db
        .select()
        .from(tickets)
        .where(
          and(
            eq(tickets.eventId, event.id),
            eq(tickets.status, "valid"),
            sql`lower(${tickets.email}) = ${notice.email}`,
          ),
        )
        .orderBy(asc(tickets.createdAt), asc(tickets.code));
      const first = held[0];
      if (!first) continue;
      try {
        if (notice.kind === "thanks") {
          if (!deps.followUp) continue;
          await deps.sendEmail(
            await deps.followUp.email(
              event,
              { email: first.email, name: first.name },
              held.some((ticket) => !!ticket.checkedInAt),
            ),
            {
              idempotencyKey: `event-holder-notice-${notice.id}`,
              fields: fieldsOf(event),
            },
          );
        } else {
          const title = event.title;
          const when = eventWhenWords(event);
          const many = held.length > 1;
          const place = event.place as EventPlace;
          const door = placeHasVenue(place)
            ? ` Show ${many ? "each ticket's" : "your ticket's"} QR code at the door.`
            : "";
          const online = placeIsOnline(place)
            ? " The online link is on your ticket's page from 15 minutes before it starts."
            : "";
          const words =
            notice.kind === "day"
              ? {
                  subject: `Reminder: ${title}, ${when}`,
                  body: `${title} starts within a day.${door}${online}`,
                }
              : notice.kind === "hour"
                ? {
                    subject: `Starting soon: ${title}`,
                    body: `${title} starts within the hour.${door}${online}`,
                  }
                : {
                    subject: `New time for ${title}`,
                    body: `${title} has a new time: ${when}. ${many ? "Your tickets still work" : "Your ticket still works"}.${online}`,
                  };
          await deps.sendEmail(
            {
              kind: "ticket",
              email: first.email,
              name: first.name.split(" ")[0] || "there",
              ...words,
              title: many ? "Open your first ticket" : "Open your ticket",
              blocks: [
                eventTable(event),
                // At a venue, the codes to show; online, the page has the link.
                ...(placeHasVenue(place) ? ticketLines(held) : []),
                ...(notice.kind === "hour" ? [] : calendarLinks(event)),
              ],
              url: `${origin}${ticketHref(secret, first.id, first.version)}`,
            },
            {
              idempotencyKey: `event-holder-notice-${notice.id}`,
              fields: fieldsOf(event),
            },
          );
        }
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "An email to a ticket holder failed; the next run retries",
        );
        await db
          .update(holderNotices)
          .set({ emailedAt: null })
          .where(eq(holderNotices.id, notice.id));
      }
    }
    return { sent, failed };
  }

  /** "Thu 14 Jan 2027, 18:30 GMT", in the event's zone. */
  const dayWords = (date: Date, { timeZone }: EventRow) =>
    `${eventDay(date, timeZone)}, ${eventClock(date, timeZone)} ${eventZoneName(date, timeZone)}`;

  /**
   * A ticket email about an event, to someone by their first name, with
   * a link to the event unless `words` give another.
   */
  async function ticketMail(
    event: EventRow,
    to: { email: string; name: string },
    words: {
      subject: string;
      body: string;
      title?: string;
      url?: string;
      /** The footer's why: tickets bought for them unless they asked or queued. */
      ticketReason?: TicketEmailReason;
    },
    idempotencyKey: string,
  ) {
    if (!deps.sendEmail || !deps.emailReady) return;
    await deps.sendEmail(
      {
        kind: "ticket",
        email: to.email,
        name: to.name.split(" ")[0] || "there",
        title: "See the event",
        url: `${origin}${eventPath(event.slug ?? "")}`,
        ...words,
      },
      { idempotencyKey, fields: fieldsOf(event) },
    );
  }

  /** A request is with the host: the buyer hears what happens next. */
  async function mailRequested(
    event: EventRow,
    list: TicketRow[],
    buyer: { name: string | null; total: number; currency?: string },
  ) {
    const { total, currency } = buyer;
    const first = list[0];
    if (!deps.sendEmail || !deps.emailReady || !first?.approvalUntil) return;
    const by = dayWords(first.approvalUntil, event);
    const many = list.length > 1;
    const money = total > 0 ? formatPrice(total, currency ?? "GBP") : "";
    await ticketMail(
      event,
      { email: first.buyerEmail, name: buyer.name || first.name },
      {
        subject: `Your request for ${event.title} is with the host`,
        ticketReason: "request",
        body:
          total > 0
            ? `Thanks: your request for ${many ? `${list.length} tickets` : "a ticket"} to ${event.title} is with the host. Your card is authorised for ${money} but not charged. If they say yes, it's charged and ${many ? "the tickets are" : "the ticket is"} emailed to you; if they say no, or haven't answered by ${by}, the hold is released and nothing is taken.`
            : `Thanks: your request for ${many ? `${list.length} places` : "a place"} at ${event.title} is with the host. If they say yes, we'll email ${many ? "the tickets" : "your ticket"}; if they haven't answered by ${by}, the request lapses.`,
      },
      `ticket-requested-${first.requestId ?? first.id}`,
    );
  }

  /** A request that won't go ahead: declined, unanswered, or cancelled. */
  async function mailDeclined(
    event: EventRow,
    list: TicketRow[],
    reason: RequestEnd,
    /** The buyer's name: a paid request's order has it. */
    buyerName?: string | null,
  ) {
    const first = list[0];
    if (!first) return;
    const paid = !!first.orderId;
    const card = paid
      ? " The hold on your card is released: nothing was taken."
      : "";
    const words = {
      declined: {
        subject: `Your request for ${event.title} wasn't accepted`,
        body: `The host couldn't offer you a place at ${event.title} this time.${card}`,
      },
      unanswered: {
        subject: `Your request for ${event.title} lapsed`,
        body: `The host didn't answer your request for ${event.title} in time, so it lapsed.${card}`,
      },
      event_cancelled: {
        subject: `${event.title} is cancelled`,
        body: `${event.title} is cancelled, so your request is too.${card}`,
      },
    }[reason];
    await ticketMail(
      event,
      { email: first.buyerEmail, name: buyerName || first.name },
      { ...words, ticketReason: "request" },
      `ticket-${reason}-${first.requestId ?? first.id}`,
    );
  }

  /** Someone joined the waitlist: what happens next, and how to leave it. */
  async function mailWaitlisted(event: EventRow, row: WaiterRow) {
    await ticketMail(
      event,
      row,
      {
        subject: `You're on the waitlist for ${event.title}`,
        body: `${event.title} is sold out, so you're on its waitlist. If a place frees up, we'll email you and keep it for you for ${ticketLimits.offerHours} hours. Changed your mind? Leave the waitlist from the link below.`,
        title: "Your place in line",
        url: `${origin}${offerHref(secret, event, row.id)}`,
        ticketReason: "waitlist",
      },
      `ticket-waitlist-${row.id}`,
    );
  }

  /**
   * Emails offers not yet sent (or only these): a place is kept for them,
   * and their link buys it. Each is claimed first, so it goes once.
   */
  async function mailOffers({ ids }: { ids?: string[] } = {}) {
    if (!deps.sendEmail || !deps.emailReady) return;
    const at = now();
    const due = await db
      .select({ row: waitlist, event: events })
      .from(waitlist)
      .innerJoin(events, eq(events.id, waitlist.eventId))
      .where(
        and(
          eq(waitlist.status, "offered"),
          isNull(waitlist.emailedAt),
          gt(waitlist.offerUntil, at),
          ids ? inArray(waitlist.id, ids) : undefined,
        ),
      )
      .limit(mailBatch);
    for (const { row, event } of due) {
      const [claimed] = await db
        .update(waitlist)
        .set({ emailedAt: now() })
        .where(and(eq(waitlist.id, row.id), isNull(waitlist.emailedAt)))
        .returning({ id: waitlist.id });
      if (!claimed || !row.offerUntil) continue;
      try {
        await ticketMail(
          event,
          row,
          {
            subject: `A place at ${event.title} is yours for ${ticketLimits.offerHours} hours`,
            body: `A place at ${event.title} has freed up, and it's kept for you until ${dayWords(row.offerUntil, event)}. Buy it from the link below before then; after that it goes to the next in line. Not going? Pass it on from the same page.`,
            title: "Buy your place",
            url: `${origin}${offerHref(secret, event, row.id)}`,
            ticketReason: "waitlist",
          },
          `ticket-offer-${row.id}-${row.offeredAt?.getTime() ?? 0}`,
        );
      } catch {
        logger?.warn(
          { eventId: event.id },
          "A waitlist offer's email failed; the tick retries",
        );
        await db
          .update(waitlist)
          .set({ emailedAt: null })
          .where(eq(waitlist.id, row.id));
      }
    }
  }

  return {
    ticketMail,
    mailTickets,
    mailHolderNotices,
    mailRequested,
    mailDeclined,
    mailWaitlisted,
    mailOffers,
  };
}

export type TicketEmails = ReturnType<typeof createTicketEmails>;
