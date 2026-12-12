/*
 * Events' public side (PRD 147, part A). An event for anyone is listed on
 * /events; an unlisted one is reached by its link. Both have a page at
 * /events/<slug> that the site's `events/event` system page draws, and
 * take free registrations: a name and an email, no account. The event
 * itself (its fields, series, reminders and admin) is the community's
 * events service; this reads it and keeps the registrations.
 *
 * A registration's page is the event's with its signed token
 * (`?registration=`): the token is its id and an HMAC of it with the
 * server's secret, so nothing to look up is stored and every email ever
 * sent keeps working. The online link shows there, from 15 minutes before
 * until the end, and never on the event's page or in a calendar file.
 *
 * Registering again with the same email doesn't make a second one, and
 * doesn't hand its page to whoever asked: its link goes to that email
 * again (at most once in ten minutes). A signed-in member registering
 * with their account's email is linked, so points, automations and their
 * calendar feed count it.
 *
 * Every email (the confirmation, reminders, a waitlist place, a
 * cancellation, a new time) is a row in event_registration_notices,
 * claimed on a unique (registration, key) and marked when sent. The
 * confirmation goes straight after registering; the tick sends the rest
 * and retries any that failed.
 */
import {
  calendarFile,
  communityEventLimits,
  type EmailBlock,
  type EventAudience,
  type EventCard,
  type EventPlace,
  type EventPreview,
  type EventRegisterResult,
  type EventRegistration,
  type EventRepeat,
  type EventsList,
  eventCalendar,
  eventEmailValues,
  eventMonth,
  eventPageSlugs,
  eventPath,
  eventRegistrationInputSchema,
  eventsQuerySchema,
  eventWhenWords,
  isPublicAudience,
  joinOpensAt,
  type PublicEvent,
  pagePath,
  placeHasVenue,
  placeIsOnline,
  registrationHref,
  type SiteEvents,
  seriesLabel,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { SendEmail } from "../auth/email.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import {
  coverOf,
  goingCount,
  goneMessage,
  locationOf,
  partsOf,
  promoteGuests,
  statusOf,
  venueOf,
} from "../community/events.js";
import { signatureMatches, signatureOf } from "../community/signature.js";
import type { Transport } from "../email/transport.js";
import { pageSeoFlags } from "../pages/designs.js";
import { createEventDesigns } from "./designs.js";
import { createDoor } from "./door.js";
import { createFollowUp } from "./follow-up.js";
import { createEventMessages } from "./messages.js";
import { createTickets, looksAutomated, sellsTickets } from "./tickets.js";

const {
  communityEvents: events,
  communityEventSeries: seriesTable,
  eventRegistrations: registrations,
  eventRegistrationNotices: notices,
  eventTickets: ticketRows,
  courseLessons,
  pages,
} = schema;

type EventRow = typeof events.$inferSelect;
type RegistrationRow = typeof registrations.$inferSelect;
/**
 * Who's signed in. Their email matches a registration only once they've
 * verified it: anyone can sign up with an address they don't own.
 */
type Viewer = { id: string; email: string; emailVerified: boolean } | null;
export type EventsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

const fail = (status: 400 | 404 | 409, message: string) =>
  new HTTPException(status, { message });
const day = 24 * 60 * 60_000;
/** Registering again sends its link at most this often. */
const resendEvery = 10 * 60_000;
/** A notice older than this isn't sent late. */
const noticeFresh = 2 * day;
const noticeBatch = 50;
const publicAudiences: EventAudience[] = ["anyone", "unlisted"];
const placeOf = (row: EventRow) => row.place as EventPlace;
/** Listed on /events, the sitemap and search: published, for anyone. */
const listed = and(
  eq(events.audience, "anyone"),
  isNotNull(events.publishedAt),
  isNotNull(events.slug),
);
/** What a calendar shows of it, at its page's address `url`. */
const calendarEntry = (row: EventRow, url: string) => ({
  id: row.id,
  title: row.title,
  description: row.summary || row.description,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  location: locationOf(row, url),
});

/** Why it can't be registered for now, if it can't. */
function closedReason(row: EventRow, at: Date) {
  if (!row.publishedAt) return "This event isn't published yet";
  const status = statusOf(row, at);
  if (status === "cancelled") return "This event is cancelled";
  if (status === "ended") return "This event is over";
  return null;
}

export function createEvents(
  db: Database,
  {
    origin: givenOrigin,
    siteName = "",
    secret,
    sendEmail,
    emailReady = false,
    subscribe,
    logger,
    now = () => new Date(),
    gateway,
    publishableKey,
    hostedCheckout,
    siteTitle,
    opensSpace,
    newsletter,
    analytics,
  }: {
    /** The site's address, for links in emails and calendars. */
    origin: string;
    siteName?: string;
    /** Signs registrations' links (BETTER_AUTH_SECRET). */
    secret: string;
    sendEmail?: SendEmail;
    /** Whether email is set up; without it notices wait unsent. */
    emailReady?: boolean;
    /** The newsletter's double opt-in, for a ticked box. */
    subscribe?: (input: {
      email: string;
      consent: string;
      source: string;
    }) => Promise<unknown>;
    logger?: EventsLogger;
    now?: () => Date;
    /** The store's Stripe calls, for paid tickets (part B); unset, only free ones sell. */
    gateway?: () => StoreCheckoutGateway | null | undefined;
    publishableKey?: string;
    /** True when using a hosted MoR provider (Paddle, Lemon Squeezy, Whop). */
    hostedCheckout?: boolean;
    /** The site's name as saved, at the top of Stripe's form. */
    siteTitle?: () => Promise<string>;
    /** Whether someone can read a space, for a members' tier (part B2b). */
    opensSpace?: (userId: string, spaceId: string) => Promise<boolean>;
    /**
     * The newsletter's provider and its pause, which messages to an
     * event's attendees go through (part C2); unset, none send.
     */
    newsletter?: {
      transport: () => Transport | null;
      block: () => Promise<string | null>;
    };
    analytics?: AnalyticsSink;
  },
) {
  const origin = givenOrigin.replace(/\/+$/, "");
  // An event's fields in its emails (PRD 155, part E), read only for an
  // email whose design holds one. A reminder to everyone reads them once:
  // they're kept a few seconds, and only while the event is unchanged.
  const fieldsKept = new Map<
    string,
    { until: number; values: Promise<Record<string, string>> }
  >();
  function emailFields(row: EventRow) {
    const key = `${row.id}:${row.updatedAt.getTime()}`;
    const at = Date.now();
    const kept = fieldsKept.get(key);
    if (kept && kept.until > at) return kept.values;
    for (const [each, entry] of fieldsKept)
      if (entry.until <= at) fieldsKept.delete(each);
    const values = viewOf(row).then((event) => eventEmailValues(event, origin));
    fieldsKept.set(key, { until: at + 10_000, values });
    values.catch(() => fieldsKept.delete(key));
    return values;
  }
  // After an event (part C2): its email and the feedback it asks for.
  const followUp = createFollowUp(db, { origin, secret, now });
  // Messages to an event's attendees (part C2), by the newsletter's sending.
  const messages = createEventMessages(db, {
    origin,
    siteName,
    secret,
    transport: () => newsletter?.transport() ?? null,
    block: () =>
      newsletter?.block() ??
      Promise.resolve("No sending provider is set up for the newsletter."),
    logger,
    now,
    emailFields,
  });
  // Tickets (part B): tiers, checkout, the tickets and their emails.
  const tickets = createTickets(db, {
    origin,
    secret,
    sendEmail,
    emailReady,
    emailFields,
    logger,
    now,
    gateway,
    publishableKey,
    hostedCheckout,
    siteName: siteTitle ?? (async () => siteName),
    opensSpace,
    followUp,
    analytics,
  });
  // Designs (PRD 155, part C): which page each event is drawn with.
  const designs = createEventDesigns(db);
  // The door (part C1): check-in and sales at the event.
  const door = createDoor(db, {
    secret,
    now,
    mailTickets: tickets.mailTickets,
    analytics,
  });

  /* Tokens ---------------------------------------------------------------- */

  const tokenOf = (id: string) =>
    `${id}.${signatureOf(secret, "event-registration", id)}`;
  /** The registration a token is for, checked against its signature. */
  function idOf(token: string) {
    const [id, given, extra] = token.split(".");
    if (!id || !given || extra !== undefined) return null;
    return signatureMatches(
      given,
      signatureOf(secret, "event-registration", id),
    )
      ? id
      : null;
  }

  /* Reading --------------------------------------------------------------- */

  /** Whether a draft is at this address (an admin's preview, not kept). */
  async function hidden(slug: string) {
    const [row] = await db
      .select({ publishedAt: events.publishedAt })
      .from(events)
      .where(
        and(eq(events.slug, slug), inArray(events.audience, publicAudiences)),
      );
    return !!row && !row.publishedAt;
  }

  /** An event for anyone (or unlisted) by its address; a draft for an admin. */
  async function publicRow(slug: string, { admin = false } = {}) {
    const [row] = await db
      .select()
      .from(events)
      .where(
        and(eq(events.slug, slug), inArray(events.audience, publicAudiences)),
      );
    if (!row || (!row.publishedAt && !admin)) throw fail(404, goneMessage);
    return row;
  }

  async function goingOf(ids: string[]) {
    const out = new Map<string, number>();
    if (!ids.length) return out;
    const [rows, sold] = await Promise.all([
      db
        .select({ eventId: registrations.eventId, n: count() })
        .from(registrations)
        .where(
          and(
            inArray(registrations.eventId, ids),
            eq(registrations.status, "going"),
          ),
        )
        .groupBy(registrations.eventId),
      // Valid tickets (part B) are people going too.
      db
        .select({ eventId: ticketRows.eventId, n: count() })
        .from(ticketRows)
        .where(
          and(inArray(ticketRows.eventId, ids), eq(ticketRows.status, "valid")),
        )
        .groupBy(ticketRows.eventId),
    ]);
    for (const row of [...rows, ...sold])
      out.set(row.eventId, (out.get(row.eventId) ?? 0) + Number(row.n));
    return out;
  }

  function cardOf(row: EventRow, going: number, at: Date): EventCard {
    const slug = row.slug ?? "";
    const venue = placeHasVenue(placeOf(row));
    return {
      id: row.id,
      slug,
      title: row.title,
      summary: row.summary,
      cover: coverOf(row),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      timeZone: row.timeZone,
      status: statusOf(row, at),
      place: placeOf(row),
      where: venue ? row.venueName || row.address : "",
      category: row.category,
      tags: partsOf(row).tags,
      full: row.capacity !== null && going >= row.capacity,
      href: eventPath(slug),
    };
  }

  async function viewOf(row: EventRow): Promise<PublicEvent> {
    const at = now();
    const slug = row.slug ?? "";
    const [going, replay, series, sale, held] = await Promise.all([
      goingCount(db, row.id),
      row.replayLessonId
        ? db
            .select({ title: pages.title, slug: pages.slug })
            .from(courseLessons)
            .innerJoin(pages, eq(pages.id, courseLessons.pageId))
            .where(eq(courseLessons.id, row.replayLessonId))
            .then(([found]) =>
              found ? { title: found.title, href: pagePath(found.slug) } : null,
            )
        : null,
      row.seriesId
        ? db
            .select()
            .from(seriesTable)
            .where(eq(seriesTable.id, row.seriesId))
            .then(([found]) => found ?? null)
        : null,
      tickets.forEvent(row),
      row.capacity === null ? 0 : tickets.heldCount(row.id),
    ]);
    const place = placeOf(row);
    // Places in an open ticket checkout are taken until its hold lapses.
    const taken = going + held;
    const url = `${origin}${eventPath(slug)}`;
    const reason = closedReason(row, at);
    const { hosts, agenda, faqs } = partsOf(row);
    return {
      ...cardOf(row, taken, at),
      audience: row.audience as EventAudience,
      description: row.description,
      doorsOpenAt: row.doorsOpenAt?.toISOString() ?? null,
      venue: venueOf(row),
      online: placeIsOnline(place)
        ? {
            opensAt: joinOpensAt(row.startsAt).toISOString(),
            link: !!row.meetingUrl,
            stream: !!row.streamUrl,
          }
        : null,
      hosts,
      agenda,
      faqs,
      refundPolicy: row.refundPolicy,
      capacity: row.capacity,
      going,
      placesLeft:
        row.capacity === null ? null : Math.max(0, row.capacity - taken),
      // One that sells tickets takes no free registrations.
      registration: { open: !reason && !sale, reason },
      tickets: sale,
      replay,
      repeats: series
        ? seriesLabel({
            every: series.every as EventRepeat,
            anchorAt: series.anchorAt,
            timeZone: series.timeZone,
          })
        : null,
      calendar: eventCalendar(origin, { ...calendarEntry(row, url), slug }),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * The address's month as a window on the start, a day wider each side so
   * every zone's month falls inside it (`inMonth` then keeps the exact ones).
   * In SQL, so the list's limit counts that month's events only.
   */
  const monthWindow = (month: string | undefined) => {
    if (!month) return undefined;
    const [year = 0, number = 1] = month.split("-").map(Number);
    return and(
      gte(events.startsAt, new Date(Date.UTC(year, number - 1, 0))),
      lt(events.startsAt, new Date(Date.UTC(year, number, 2))),
    );
  };

  async function registrationRow(id: string) {
    const [row] = await db
      .select({ registration: registrations, event: events })
      .from(registrations)
      .innerJoin(events, eq(events.id, registrations.eventId))
      .where(eq(registrations.id, id));
    if (!row || !isPublicAudience(row.event.audience as EventAudience))
      throw fail(404, "That registration isn't here any more");
    return row;
  }

  async function positionOf(row: RegistrationRow) {
    if (row.status !== "waitlist") return null;
    const [ahead] = await db
      .select({ n: count() })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, row.eventId),
          eq(registrations.status, "waitlist"),
          sql`(${registrations.updatedAt}, ${registrations.id}) <= (${row.updatedAt.toISOString()}::timestamptz, ${row.id})`,
        ),
      );
    return Number(ahead?.n ?? 1);
  }

  async function registrationView(id: string): Promise<EventRegistration> {
    const { registration: row, event } = await registrationRow(id);
    const [position, shown] = await Promise.all([
      positionOf(row),
      viewOf(event),
    ]);
    const at = now();
    const status = statusOf(event, at);
    const going = row.status === "going";
    const online = placeIsOnline(placeOf(event));
    const joinable =
      (status === "upcoming" || status === "live") &&
      at.getTime() >= joinOpensAt(event.startsAt).getTime();
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      status: row.status as EventRegistration["status"],
      position,
      join:
        going && online && joinable && event.meetingUrl
          ? event.meetingUrl
          : null,
      stream: going && online && event.streamUrl ? event.streamUrl : null,
      event: shown,
      canCancel:
        row.status !== "cancelled" &&
        (status === "upcoming" || status === "live"),
      href: registrationHref(event.slug ?? "", tokenOf(row.id)),
    };
  }

  /* Emails ---------------------------------------------------------------- */

  const words = (
    kind: string,
    row: RegistrationRow,
    event: EventRow,
  ): { subject: string; body: string } => {
    const title = event.title;
    const when = eventWhenWords(event);
    const online = placeIsOnline(placeOf(event))
      ? " The link to join shows there 15 minutes before it starts."
      : "";
    switch (kind) {
      case "confirmed":
        return row.status === "waitlist"
          ? {
              subject: `You're on the waitlist for ${title}`,
              body: `${title} is full, so you're on the waitlist. If a place opens up, it's yours and we'll email you.`,
            }
          : {
              subject: `You're going to ${title}`,
              body: `You're registered for ${title}. Your registration's page has everything.${online} If your plans change, cancel there so someone else can have your place.`,
            };
      case "day":
        return {
          subject: `Reminder: ${title}, ${when}`,
          body: `${title} starts within a day.${online}`,
        };
      case "hour":
        return {
          subject: `Starting soon: ${title}`,
          body: `${title} starts within the hour.${online}`,
        };
      case "promoted":
        return {
          subject: `You're going to ${title}`,
          body: `A place opened up at ${title}, and it's yours: you're going.${online}`,
        };
      case "cancelled":
        return {
          subject: `Cancelled: ${title}`,
          body: `${title} is cancelled. Sorry for the change of plans.`,
        };
      default:
        return {
          subject: `New time for ${title}`,
          body: `${title} has a new time: ${when}.`,
        };
    }
  };

  function blocksOf(kind: string, event: EventRow): EmailBlock[] {
    const url = `${origin}${eventPath(event.slug ?? "")}`;
    const where = placeHasVenue(placeOf(event))
      ? [event.venueName, event.address].filter(Boolean).join(", ")
      : "Online";
    const rows = [
      ["When", eventWhenWords(event)],
      [
        "Where",
        placeOf(event) === "hybrid" ? `${where}, or online` : where || "Online",
      ],
    ];
    if (kind === "cancelled") return [{ type: "table", rows, strong: 0 }];
    const calendar = eventCalendar(origin, {
      ...calendarEntry(event, url),
      slug: event.slug ?? "",
    });
    return [
      { type: "table", rows, strong: 0 },
      ...(event.directions && placeHasVenue(placeOf(event))
        ? [{ type: "paragraph" as const, text: event.directions, quiet: true }]
        : []),
      {
        type: "link",
        href: `${origin}${calendar.ics}`,
        label: "Add to your calendar",
      },
      { type: "link", href: calendar.google, label: "Add to Google Calendar" },
    ];
  }

  /**
   * Sends the notices due (or only one registration's, straight after it
   * registered). Each is claimed first, so two servers never send one; a
   * failure puts it back for the next tick. Answers how many went.
   */
  async function mailDue({ only }: { only?: string } = {}) {
    if (!sendEmail || !emailReady) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({ notice: notices, registration: registrations, event: events })
      .from(notices)
      .innerJoin(registrations, eq(registrations.id, notices.registrationId))
      .innerJoin(events, eq(events.id, registrations.eventId))
      .where(
        and(
          isNull(notices.emailedAt),
          gt(notices.createdAt, new Date(at.getTime() - noticeFresh)),
          only ? eq(notices.registrationId, only) : undefined,
        ),
      )
      .orderBy(asc(notices.createdAt))
      .limit(noticeBatch);
    let sent = 0;
    let failed = 0;
    for (const { notice, registration, event } of due) {
      const [claimed] = await db
        .update(notices)
        .set({ emailedAt: now() })
        .where(and(eq(notices.id, notice.id), isNull(notices.emailedAt)))
        .returning({ id: notices.id });
      if (!claimed) continue;
      const started = event.startsAt.getTime() <= at.getTime();
      // A reminder or new time is old news once it's started or cancelled,
      // and nothing goes to someone who cancelled.
      const stale =
        registration.status === "cancelled" ||
        !event.publishedAt ||
        (notice.kind !== "cancelled" &&
          (!!event.cancelledAt ||
            (["day", "hour", "moved"].includes(notice.kind) && started)));
      if (stale) continue;
      try {
        if (notice.kind === "thanks") {
          // After the event (part C2): a registration isn't scanned in.
          await sendEmail(
            await followUp.email(
              event,
              { email: registration.email, name: registration.name },
              null,
            ),
            {
              idempotencyKey: `event-notice-${notice.id}`,
              fields: () => emailFields(event),
            },
          );
          sent += 1;
          continue;
        }
        const { subject, body } = words(notice.kind, registration, event);
        await sendEmail(
          {
            kind: "event",
            email: registration.email,
            name: registration.name,
            subject,
            body,
            title: event.title,
            blocks: blocksOf(notice.kind, event),
            url: `${origin}${registrationHref(event.slug ?? "", tokenOf(registration.id))}`,
          },
          {
            idempotencyKey: `event-notice-${notice.id}`,
            fields: () => emailFields(event),
          },
        );
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "An event email failed; the next run retries",
        );
        await db
          .update(notices)
          .set({ emailedAt: null })
          .where(eq(notices.id, notice.id));
      }
    }
    return { sent, failed };
  }

  return {
    tokenOf,
    tickets,
    door,
    followUp,
    messages,
    designs,

    /**
     * An event's tickets for its page (part B): with an access code typed,
     * a waitlist link's place, and whether the viewer is a member.
     */
    async ticketsFor(
      slug: string,
      options: {
        code?: string;
        offer?: string;
        viewer?: { id: string } | null;
      } = {},
    ) {
      const row = await publicRow(slug);
      return tickets.forEvent(row, options);
    },

    /** /events: what's coming up and what's past, filtered by the address. */
    async list(raw: unknown = {}): Promise<EventsList> {
      const query = eventsQuerySchema.parse(raw);
      const at = now();
      const where = and(
        listed,
        query.category ? eq(events.category, query.category) : undefined,
        query.format
          ? inArray(events.place, [query.format, "hybrid"])
          : undefined,
        monthWindow(query.month),
      );
      const [upcoming, past, categories] = await Promise.all([
        db
          .select()
          .from(events)
          .where(and(where, gt(events.endsAt, at)))
          .orderBy(asc(events.startsAt), asc(events.id))
          .limit(communityEventLimits.upcoming),
        db
          .select()
          .from(events)
          .where(and(where, lte(events.endsAt, at), isNull(events.cancelledAt)))
          .orderBy(desc(events.startsAt), asc(events.id))
          .limit(24),
        db
          .selectDistinct({ category: events.category })
          .from(events)
          .where(
            and(listed, gt(events.endsAt, at), sql`${events.category} <> ''`),
          )
          .orderBy(asc(events.category)),
      ]);
      const inMonth = (row: EventRow) =>
        !query.month || eventMonth(row.startsAt, row.timeZone) === query.month;
      const coming = upcoming.filter(inMonth);
      const gone = past.filter(inMonth);
      const going = await goingOf([...coming, ...gone].map((row) => row.id));
      const card = (row: EventRow) => cardOf(row, going.get(row.id) ?? 0, at);
      return {
        upcoming: coming.map(card),
        past: gone.map(card),
        categories: categories.map((row) => row.category),
      };
    },

    /**
     * An event's page, as its system page shows it; a draft for an admin
     * (asked only for a draft, so a published page needs no session).
     */
    async page(
      slug: string,
      { admin = async () => false }: { admin?: () => Promise<boolean> } = {},
    ): Promise<Extract<SiteEvents, { kind: "event" }>> {
      const row = await publicRow(slug, { admin: true });
      if (!row.publishedAt && !(await admin())) throw fail(404, goneMessage);
      return {
        kind: "event",
        event: await viewOf(row),
        preview: !row.publishedAt,
      };
    },

    /**
     * What the page editor previews the Event page with (PRD 155): events
     * with a page, drafts too when `drafts` (the next 100 upcoming,
     * soonest first, then the latest 100 past or cancelled), and the one
     * asked for (a draft only with `drafts`), else the soonest upcoming
     * published one, else the latest.
     */
    async preview(
      slug: string | undefined,
      { drafts }: { drafts: boolean },
    ): Promise<EventPreview> {
      const at = now();
      const columns = {
        slug: events.slug,
        title: events.title,
        startsAt: events.startsAt,
        timeZone: events.timeZone,
        publishedAt: events.publishedAt,
        cancelledAt: events.cancelledAt,
      };
      const withPage = and(
        inArray(events.audience, publicAudiences),
        isNotNull(events.slug),
        drafts ? undefined : isNotNull(events.publishedAt),
      );
      const [ahead, behind, asked] = await Promise.all([
        db
          .select(columns)
          .from(events)
          .where(
            and(withPage, isNull(events.cancelledAt), gt(events.endsAt, at)),
          )
          .orderBy(asc(events.startsAt), asc(events.id))
          .limit(100),
        db
          .select(columns)
          .from(events)
          .where(
            and(
              withPage,
              or(isNotNull(events.cancelledAt), lte(events.endsAt, at)),
            ),
          )
          .orderBy(desc(events.startsAt), asc(events.id))
          .limit(100),
        // Any event with a page, past the lists' 100s too.
        slug ? publicRow(slug, { admin: drafts }).catch(() => null) : null,
      ]);
      // When the asked-for event exists as a draft that this caller can't
      // read, mark it hidden so a block pinned to it says it can't be shown
      // here instead of claiming it's gone (without leaking any draft field).
      const hiddenDraft =
        !drafts && slug && !asked ? await hidden(slug) : false;
      const item = (past: boolean) => (row: (typeof ahead)[number]) => ({
        slug: row.slug ?? "",
        title: row.title,
        startsAt: row.startsAt.toISOString(),
        timeZone: row.timeZone,
        published: row.publishedAt !== null,
        cancelled: row.cancelledAt !== null,
        past,
      });
      const upcoming = ahead.map(item(false));
      const past = behind.map(item(true));
      const pick =
        upcoming.find((each) => each.published) ??
        past.find((each) => each.published) ??
        upcoming[0] ??
        past[0];
      const row =
        asked ?? (pick ? await publicRow(pick.slug, { admin: drafts }) : null);
      return {
        events: [...upcoming, ...past],
        shown: row
          ? { event: await viewOf(row), preview: !row.publishedAt }
          : null,
        ...(hiddenDraft ? { hidden: true } : {}),
      };
    },

    hidden,

    /**
     * Registers someone. Their place is worked out where the event's row is
     * held, so two people can't take the last one at once.
     */
    async register(
      slug: string,
      raw: unknown,
      viewer: Viewer = null,
    ): Promise<EventRegisterResult> {
      const input = eventRegistrationInputSchema.parse(raw);
      // A form bots fill in: answered like any, and nothing kept.
      if (looksAutomated(input))
        return { result: "already", registration: null };
      const at = now();
      const done = await db.transaction(async (tx) => {
        const [held] = await tx
          .select()
          .from(events)
          .where(
            and(
              eq(events.slug, slug),
              inArray(events.audience, publicAudiences),
            ),
          )
          .for("update");
        if (!held?.publishedAt) throw fail(404, goneMessage);
        const reason = closedReason(held, at);
        if (reason) throw fail(409, reason);
        // An event that sells tickets (part B) takes no free registrations.
        if (await sellsTickets(tx, held.id))
          throw fail(409, "This event sells tickets: choose one on its page");
        const [own] = await tx
          .select()
          .from(registrations)
          .where(
            and(
              eq(registrations.eventId, held.id),
              eq(registrations.email, input.email),
            ),
          );
        const mine =
          viewer?.emailVerified && viewer.email.toLowerCase() === input.email
            ? viewer.id
            : null;
        if (own && own.status !== "cancelled") {
          if (mine && !own.userId)
            await tx
              .update(registrations)
              .set({ userId: mine })
              .where(eq(registrations.id, own.id));
          await tx
            .insert(notices)
            .values({
              id: crypto.randomUUID(),
              registrationId: own.id,
              kind: "confirmed",
              key: `confirmed@${Math.floor(at.getTime() / resendEvery)}`,
              createdAt: at,
            })
            .onConflictDoNothing();
          return { result: "already" as const, id: own.id };
        }
        const status =
          held.capacity !== null &&
          (await goingCount(tx, held.id)) +
            (await tickets.heldCount(held.id)) >=
            held.capacity
            ? "waitlist"
            : "going";
        const id = own?.id ?? crypto.randomUUID();
        await tx
          .insert(registrations)
          .values({
            id,
            eventId: held.id,
            userId: mine,
            name: input.name,
            email: input.email,
            status,
            newsletter: input.newsletter,
            createdAt: at,
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [registrations.eventId, registrations.email],
            set: {
              name: input.name,
              status,
              newsletter: input.newsletter,
              userId: mine ?? own?.userId ?? null,
              updatedAt: at,
              cancelledAt: null,
            },
          });
        await tx
          .insert(notices)
          .values({
            id: crypto.randomUUID(),
            registrationId: id,
            kind: "confirmed",
            key: `confirmed@${at.getTime()}`,
            createdAt: at,
          })
          .onConflictDoNothing();
        return { result: "registered" as const, id, eventId: held.id };
      });
      if (input.newsletter && subscribe)
        await subscribe({
          email: input.email,
          consent:
            input.consent || "Send me the newsletter (ticked when registering)",
          source: "event",
        }).catch((error: unknown) =>
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Signing an event's registrant up for the newsletter failed",
          ),
        );
      await mailDue({ only: done.id }).catch(() => undefined);
      if (done.result === "registered") {
        analytics?.capture(
          "event.registered",
          viewer?.id ?? `event:${done.eventId}`,
          {
            event: done.eventId,
            kind: "rsvp",
          },
        );
      }
      return {
        result: done.result,
        registration:
          done.result === "registered" ? await registrationView(done.id) : null,
      };
    },

    /** A registration by its signed token; null for a token that isn't one. */
    async registration(token: string) {
      const id = idOf(token);
      return id ? registrationView(id) : null;
    },

    /** A signed-in member's own registration, matched by their verified email. */
    async mine(slug: string, viewer: Viewer) {
      if (!viewer) return null;
      const row = await publicRow(slug);
      const [own] = await db
        .select({ id: registrations.id })
        .from(registrations)
        .where(
          and(
            eq(registrations.eventId, row.id),
            viewer.emailVerified
              ? or(
                  eq(registrations.userId, viewer.id),
                  eq(registrations.email, viewer.email.toLowerCase()),
                )
              : eq(registrations.userId, viewer.id),
          ),
        )
        .orderBy(desc(registrations.updatedAt))
        .limit(1);
      return own ? registrationView(own.id) : null;
    },

    /**
     * Cancels a registration by its token: its place goes to the next on
     * the waitlist, who's told. Null for a token that isn't one.
     */
    async cancel(token: string) {
      const id = idOf(token);
      if (!id) return null;
      const at = now();
      await db.transaction(async (tx) => {
        const [found] = await tx
          .select({ eventId: registrations.eventId })
          .from(registrations)
          .where(eq(registrations.id, id));
        if (!found) throw fail(404, "That registration isn't here any more");
        // The event's row first, then the registration, as registering does.
        const [held] = await tx
          .select()
          .from(events)
          .where(eq(events.id, found.eventId))
          .for("update");
        const [row] = await tx
          .select()
          .from(registrations)
          .where(eq(registrations.id, id))
          .for("update");
        if (!held || !row)
          throw fail(404, "That registration isn't here any more");
        if (row.status === "cancelled") return;
        const status = statusOf(held, at);
        if (status === "ended") throw fail(409, "This event is over");
        await tx
          .update(registrations)
          .set({ status: "cancelled", cancelledAt: at, updatedAt: at })
          .where(eq(registrations.id, id));
        if (row.status === "going" && !held.cancelledAt)
          await promoteGuests(
            tx,
            held.id,
            held.capacity === null
              ? null
              : held.capacity - (await goingCount(tx, held.id)),
            at,
          );
      });
      void mailDue().catch(() => undefined);
      return registrationView(id);
    },

    /** An event as a calendar file: never its online link. */
    async ics(slug: string) {
      const row = await publicRow(slug);
      const url = `${origin}${eventPath(slug)}`;
      return calendarFile(
        [
          {
            ...calendarEntry(row, url),
            url,
            cancelled: !!row.cancelledAt,
            updatedAt: row.updatedAt,
          },
        ],
        {
          name: [siteName, row.title].filter(Boolean).join(" · "),
          host: new URL(origin || "https://example.com").host,
          now: now(),
        },
      );
    },

    /**
     * What has a live page, for the sitemap, search and admin status: the
     * Events list page (`/events`) with its visibility flags (or null when
     * unpublished), each event with a live design (by id, with its winning
     * design's flags), and whether the default Event design is live.
     */
    async livePages() {
      const [[listRow], liveEvents, defaultEvent] = await Promise.all([
        db
          .select({
            published: pages.published,
            passwordHash: pages.passwordHash,
          })
          .from(pages)
          .where(
            and(
              eq(pages.slug, eventPageSlugs.list),
              isNotNull(pages.publishedAt),
              isNotNull(pages.published),
            ),
          )
          .limit(1),
        designs.withLivePage(),
        designs.defaultLive(),
      ]);
      return {
        list: listRow ? pageSeoFlags(listRow) : null,
        events: liveEvents,
        defaultEvent,
      };
    },

    /** Every published event for anyone, for the sitemap and search. */
    async catalogue() {
      return db
        .select()
        .from(events)
        .where(listed)
        .orderBy(desc(events.startsAt))
        .limit(1_000);
    },

    /**
     * Emails the registrations' notices that are due, ends lapsed ticket
     * checkouts and sends the ticket emails due (the email tick).
     */
    async tick() {
      // The after-event emails due (part C2), written before they're sent.
      await followUp
        .thank()
        .catch((error: unknown) =>
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Writing the after-event emails failed; the next run retries",
          ),
        );
      const [notices, sent, delivered] = await Promise.all([
        mailDue(),
        tickets.tick(),
        messages.deliver().catch((error: unknown) => {
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Sending messages to attendees failed; the next run retries",
          );
          return { sent: 0, failed: 0 };
        }),
      ]);
      return {
        sent: notices.sent + sent.sent + delivered.sent,
        failed: notices.failed + sent.failed + delivered.failed,
      };
    },
  };
}

export type Events = ReturnType<typeof createEvents>;
