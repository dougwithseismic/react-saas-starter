/*
 * The community's events (PRD 102, part B). An event sits in a space and
 * takes its rule: whoever can read the space sees the event, and nobody
 * else (a ban closes every one). Members answer going, maybe or not; when
 * a capacity is set, "going" past it joins a waitlist in the order people
 * asked, and a place that opens goes to the next in line, who's told.
 *
 * The meeting's link shows to who's going, the host and the space's
 * moderators from 15 minutes before until the end, never in a calendar
 * file or an email. A stream's link shows to anyone who sees the event.
 *
 * Reminders a day and an hour before, a cancellation, a new time and a
 * waitlist place are rows in community_event_notices, claimed on a unique
 * (user, key): the bell reads them beside the community's notifications,
 * and the email tick (mail.ts) sends them to whoever wants event emails.
 * A moved event's key carries its new start, so it's reminded again.
 *
 * After an event ends, an admin turns its recording into a lesson in a
 * course's module: a Video block and the notes, published, and the event
 * links to it.
 *
 * A repeating event (part E) is a series and its dates. Each date is an
 * event row with its own id, answers, reminders and notices, made from the
 * series' template eight dates ahead (`extendSeries`, on the email tick);
 * `last_index` is the furthest date made or passed over, so a date that
 * was deleted isn't made again. A member's answer for the whole series is
 * a row of its own that each new date starts with. Where a change takes
 * the series' row and its dates, the series' row is held first and its
 * dates in order, so two changes can't wait on each other.
 *
 * PRD 147: an event has an audience. A space's event is all of the above;
 * one for anyone (listed on /events) or unlisted (by its link) has no
 * space, and its answers are free registrations by email
 * (`event_registrations`, the events module). The counts, the waitlist,
 * reminders, cancellations and new times here take both: a registrant's
 * notices go to `event_registration_notices`, which that module emails.
 */
import { randomBytes } from "node:crypto";
import {
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type CalendarEvent,
  type CommunityEvent,
  type CommunityEventAttendees,
  type CommunityEventEdit,
  type CommunityEventInput,
  type CommunityEvents,
  calendarFile,
  communityEventEditSchema,
  communityEventInputSchema,
  communityEventLimits,
  communityHref,
  courseImageSchema,
  type EventChangeScope,
  type EventRepeat,
  type EventSeriesTemplate,
  eventAgendaItemSchema,
  eventCancelInputSchema,
  eventFaqSchema,
  eventHostSchema,
  eventPath,
  eventReminderMinutes,
  eventReplayInputSchema,
  eventScopeInputSchema,
  eventSeriesTemplateSchema,
  eventSlugFrom,
  eventStatus,
  eventWhen,
  isDoorPayment,
  isPublicAudience,
  joinOpensAt,
  pagePath,
  placeHasVenue,
  placeIsOnline,
  type RsvpChoice,
  type RsvpState,
  recordingPlays,
  replayMarkdown,
  rsvpInputSchema,
  seriesDateAt,
  seriesDateSlug,
  seriesLabel,
  seriesUntilAt,
  seriesUntilDay,
} from "@repo/contracts";
import {
  alias,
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
  like,
  lte,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import { importedLessonContent } from "../courses/imports.js";
import { type Courses, freeSlug } from "../courses/service.js";
import type { Pages } from "../pages/service.js";
import { communityEventsView } from "./privacy.js";
import { roomSummaryOf } from "./room.js";
import {
  type Community,
  type CommunityPerson,
  type CommunityScope,
  lockOf,
} from "./service.js";
import { signatureMatches, signatureOf } from "./signature.js";

const {
  communityEvents: events,
  communityEventRsvps: rsvps,
  communityEventSeries: seriesTable,
  communityEventSeriesRsvps: seriesRsvps,
  communityEventNotices: notices,
  communityEventPresence: presence,
  eventRegistrations: registrations,
  eventRegistrationNotices: guestNotices,
  eventTickets: tickets,
  eventTicketNotices: ticketNotices,
  communityMemberSettings,
  communityModerators,
  courses,
  courseModules,
  courseLessons,
  pages,
  user: users,
} = schema;

type EventRow = typeof events.$inferSelect;
/** A space's event, as `readable` answers it. */
type SpaceEventRow = EventRow & { spaceId: string };
type SeriesRow = typeof seriesTable.$inferSelect;
type Counts = { going: number; maybe: number; waitlist: number };
type Mine = { status: RsvpState; position: number | null };
type Host = { id: string; name: string; image: string | null };
type Replay = { title: string; href: string };
/** What every event in one answer is shown with, read once. */
type Shown = {
  scope: CommunityScope;
  path: string;
  at: Date;
  counts: Map<string, Counts>;
  mine: Map<string, Mine>;
  hosts: Map<string, Host>;
  replays: Map<string, Replay>;
  /** The series these dates are in, as members read them. */
  series: Map<string, Omit<NonNullable<CommunityEvent["series"]>, "rsvp">>;
  /** This member's answers for whole series. */
  seriesMine: Map<string, RsvpChoice>;
};

const fail = (status: 400 | 401 | 403 | 404 | 409, message: string) =>
  new HTTPException(status, { message });
export const goneMessage = "That event isn't here any more";
const day = 24 * 60 * 60_000;
// A day's reminder goes only while more than this is left; nearer the
// start, the hour's reminder is the one.
const dayReminderFloor = 2 * 60 * 60_000;
const none: Counts = { going: 0, maybe: 0, waitlist: 0 };
const iso = (value: Date | null) => value?.toISOString() ?? null;
/** The answers that count: who's going, maybe, or waiting for a place. */
const answered = ["going", "maybe", "waitlist"] as const;
export const statusOf = (row: EventRow, at: Date) =>
  eventStatus(
    {
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      cancelled: !!row.cancelledAt,
    },
    at,
  );
export const coverOf = (row: EventRow) =>
  courseImageSchema.safeParse(row.cover).data ?? null;
const hostsSchema = z.array(eventHostSchema);
const agendaSchema = z.array(eventAgendaItemSchema);
const faqsSchema = z.array(eventFaqSchema);
const tagsSchema = z.array(z.string());
/** Its page's parts, as saved (anything that no longer reads is left out). */
export const partsOf = (row: EventRow) => ({
  hosts: hostsSchema.safeParse(row.hosts).data ?? [],
  agenda: agendaSchema.safeParse(row.agenda).data ?? [],
  faqs: faqsSchema.safeParse(row.faqs).data ?? [],
  tags: tagsSchema.safeParse(row.tags).data ?? [],
});
/** In person or hybrid: the venue; else null. */
export const venueOf = (row: EventRow) =>
  placeHasVenue(row.place as CommunityEvent["place"])
    ? {
        name: row.venueName,
        address: row.address,
        mapUrl: row.mapUrl,
        directions: row.directions,
        accessibility: row.accessibility,
      }
    : null;
/** Where a calendar says it is: the venue, or its page's address. */
export const locationOf = (row: EventRow, url: string) =>
  placeHasVenue(row.place as CommunityEvent["place"])
    ? [row.venueName, row.address].filter(Boolean).join(", ")
    : url;
/** Minutes the doors open before it starts; null when it doesn't say. */
const doorsMinutesOf = (startsAt: Date, doorsOpenAt: Date | null) =>
  doorsOpenAt
    ? Math.round((startsAt.getTime() - doorsOpenAt.getTime()) / 60_000)
    : null;
/**
 * What an event's form sets on its row; a place keeps only its own fields
 * (a venue in person, links online, both when hybrid), and only a space's
 * event keeps its space.
 */
const columnsOf = (input: ParsedEvent) => {
  const online = placeIsOnline(input.place);
  const venue = placeHasVenue(input.place);
  return {
    audience: input.audience,
    spaceId: input.audience === "space" ? input.spaceId : null,
    slug: input.slug,
    title: input.title,
    summary: input.summary,
    description: input.description,
    cover: input.cover,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    doorsOpenAt: input.doorsOpenAt ? new Date(input.doorsOpenAt) : null,
    timeZone: input.timeZone,
    place: input.place,
    meetingUrl: online ? input.meetingUrl : "",
    streamUrl: online ? input.streamUrl : "",
    venueName: venue ? input.venueName : "",
    address: venue ? input.address : "",
    mapUrl: venue ? input.mapUrl : "",
    directions: venue ? input.directions : "",
    accessibility: venue ? input.accessibility : "",
    hostId: input.hostId,
    hosts: input.hosts,
    agenda: input.agenda,
    faqs: input.faqs,
    refundPolicy: input.refundPolicy,
    category: input.category,
    tags: input.tags,
    capacity: input.capacity,
    notes: input.notes,
    chatSummary: input.chatSummary,
    recording: input.recording,
  };
};
type Tx = Pick<Database, "select" | "update" | "insert">;
type ParsedEvent = ReturnType<typeof communityEventInputSchema.parse>;
/** What a series' new dates start as: an event's form, less its time. */
const templateOf = (input: ParsedEvent): EventSeriesTemplate => {
  const columns = columnsOf(input);
  return eventSeriesTemplateSchema.parse({
    ...columns,
    published: input.published,
    doorsMinutes: doorsMinutesOf(columns.startsAt, columns.doorsOpenAt),
  });
};
const ruleOf = (
  one: Pick<SeriesRow, "every" | "anchorAt" | "anchorIndex" | "timeZone">,
) => ({
  every: one.every as EventRepeat,
  anchorAt: one.anchorAt,
  anchorIndex: one.anchorIndex,
  timeZone: one.timeZone,
});
/**
 * A date's row, from its series and its parsed template. Its id is a
 * UUID, as an event's address needs.
 */
function dateRow(
  one: SeriesRow,
  { published, doorsMinutes, slug, ...fields }: EventSeriesTemplate,
  index: number,
  at: Date,
) {
  const startsAt = seriesDateAt(ruleOf(one), index);
  return {
    ...fields,
    id: crypto.randomUUID(),
    spaceId: fields.audience === "space" ? one.spaceId : null,
    // Each date has its own address: the series' and its day.
    slug: slug ? seriesDateSlug(slug, startsAt, one.timeZone) : null,
    doorsOpenAt:
      doorsMinutes === null
        ? null
        : new Date(startsAt.getTime() - doorsMinutes * 60_000),
    seriesId: one.id,
    seriesIndex: index,
    // The series' event design (PRD 155, part C), or the default.
    designId: one.designId,
    startsAt,
    endsAt: new Date(startsAt.getTime() + one.minutes * 60_000),
    timeZone: one.timeZone,
    hostId: one.hostId,
    publishedAt: published ? at : null,
    createdBy: one.createdBy,
    createdAt: at,
    updatedAt: at,
  };
}
// However long a series was left without a tick, it looks this many dates
// past its last for the next ones.
const seriesLookahead = 1_000;
// Rows per insert, well inside Postgres' limit on parameters.
const insertChunk = 1_000;

/**
 * New dates start with the answers members gave the whole series, in the
 * order they gave them: "going" past the capacity joins the waitlist.
 */
async function carryAnswers(
  tx: Tx,
  seriesId: string,
  made: ReturnType<typeof dateRow>[],
) {
  const given = await tx
    .select()
    .from(seriesRsvps)
    .where(eq(seriesRsvps.seriesId, seriesId))
    .orderBy(asc(seriesRsvps.updatedAt), asc(seriesRsvps.userId));
  if (!given.length) return;
  const values = made.flatMap((row) => {
    let going = 0;
    return given.map((answer) => {
      let status: RsvpState = answer.status as RsvpChoice;
      if (status === "going" && row.capacity !== null && going >= row.capacity)
        status = "waitlist";
      if (status === "going") going += 1;
      return {
        eventId: row.id,
        userId: answer.userId,
        status,
        createdAt: answer.updatedAt,
        updatedAt: answer.updatedAt,
      };
    });
  });
  for (let from = 0; from < values.length; from += insertChunk)
    await tx
      .insert(rsvps)
      .values(values.slice(from, from + insertChunk))
      .onConflictDoNothing();
}

/**
 * Makes a series' next dates until eight are still to come (or its last
 * day is reached). A date that passed while nothing ticked isn't made
 * late. Answers how many it made.
 */
export async function extendSeriesIn(tx: Tx, seriesId: string, at: Date) {
  const [one] = await tx
    .select()
    .from(seriesTable)
    .where(eq(seriesTable.id, seriesId))
    .for("update");
  if (!one) return 0;
  const [ahead] = await tx
    .select({ n: count() })
    .from(events)
    .where(and(eq(events.seriesId, one.id), gt(events.startsAt, at)));
  let upcoming = Number(ahead?.n ?? 0);
  let last = one.lastIndex;
  const made: ReturnType<typeof dateRow>[] = [];
  const template = eventSeriesTemplateSchema.parse(one.template);
  for (
    let index = one.lastIndex + 1;
    upcoming < communityEventLimits.seriesAhead &&
    index <= one.lastIndex + seriesLookahead;
    index += 1
  ) {
    const row = dateRow(one, template, index, at);
    if (one.until && row.startsAt.getTime() > one.until.getTime()) break;
    last = index;
    if (row.startsAt.getTime() <= at.getTime()) continue;
    made.push(row);
    upcoming += 1;
  }
  if (last === one.lastIndex) return 0;
  if (made.length) {
    await freeDateSlugs(tx, made);
    // Two ticks can't make the same date: the series' row is held, and
    // (series, number) is unique besides.
    const kept = await tx
      .insert(events)
      .values(made)
      .onConflictDoNothing()
      .returning({ id: events.id });
    const ids = new Set(kept.map((row) => row.id));
    await carryAnswers(
      tx,
      one.id,
      made.filter((row) => ids.has(row.id)),
    );
  }
  await tx
    .update(seriesTable)
    .set({ lastIndex: last, updatedAt: at })
    .where(eq(seriesTable.id, one.id));
  return made.length;
}
/**
 * New dates whose address another event has already take one of their own
 * (a date's address is its series' and its day, so this is rare).
 */
async function freeDateSlugs(
  tx: Pick<Database, "select">,
  made: { id: string; slug: string | null }[],
) {
  const wanted = made.flatMap((row) => (row.slug ? [row.slug] : []));
  if (!wanted.length) return;
  const taken = new Set(
    (
      await tx
        .select({ slug: events.slug })
        .from(events)
        .where(inArray(events.slug, wanted))
    ).map((row) => row.slug),
  );
  for (const row of made)
    if (row.slug && taken.has(row.slug))
      row.slug = `${row.slug}-${row.id.slice(0, 6)}`;
}

/** The event's row, held (`for update`) until the transaction ends. */
async function heldRow(tx: Pick<Database, "select">, id: string) {
  const [row] = await tx
    .select()
    .from(events)
    .where(eq(events.id, id))
    .for("update");
  if (!row) throw fail(404, goneMessage);
  return row;
}
/**
 * Who's going: members' answers and, for an event anyone can come to,
 * registrations and valid tickets (PRD 147, part B).
 */
export async function goingCount(
  tx: Pick<Database, "select">,
  eventId: string,
) {
  const [members, guests, ticketed] = await Promise.all([
    tx
      .select({ n: count() })
      .from(rsvps)
      .where(and(eq(rsvps.eventId, eventId), eq(rsvps.status, "going"))),
    tx
      .select({ n: count() })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, eventId),
          eq(registrations.status, "going"),
        ),
      ),
    tx
      .select({ n: count() })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "valid"))),
  ]);
  return (
    Number(members[0]?.n ?? 0) +
    Number(guests[0]?.n ?? 0) +
    Number(ticketed[0]?.n ?? 0)
  );
}

/** Registrants on the waitlist given the `free` places, oldest first. */
export async function promoteGuests(
  tx: Tx,
  eventId: string,
  free: number | null,
  at: Date,
) {
  if (free !== null && free <= 0) return;
  const waiting = tx
    .select({ id: registrations.id })
    .from(registrations)
    .where(
      and(
        eq(registrations.eventId, eventId),
        eq(registrations.status, "waitlist"),
      ),
    )
    .orderBy(asc(registrations.updatedAt), asc(registrations.id));
  const next = free === null ? await waiting : await waiting.limit(free);
  if (!next.length) return;
  const ids = next.map((row) => row.id);
  await tx
    .update(registrations)
    .set({ status: "going", updatedAt: at })
    .where(inArray(registrations.id, ids));
  await tx
    .insert(guestNotices)
    .values(
      ids.map((registrationId) => ({
        id: crypto.randomUUID(),
        registrationId,
        kind: "promoted",
        key: `promoted@${at.getTime()}`,
        createdAt: at,
      })),
    )
    .onConflictDoNothing();
}

/**
 * After dates with tickets are cancelled (PRD 147, part B2b): their
 * holders are told, and with `refund` every paid order is refunded.
 */
export type TicketsCancelled = (
  eventIds: string[],
  options: { refund: boolean },
) => Promise<void>;

export function createCommunityEvents(
  db: Database,
  {
    community,
    courses: courseService,
    pages: pageService,
    origin: givenOrigin = "",
    siteName = "",
    secret = "",
    timeZone = async () => "UTC",
    now = () => new Date(),
  }: {
    community: Pick<Community, "scopeFor" | "settings">;
    /** For replays: a lesson in a course's module, and publishing its page. */
    courses?: Pick<Courses, "addLesson" | "removeLesson">;
    pages?: Pick<Pages, "publish">;
    /** The site's address, for calendar files and the feed's link. */
    origin?: string;
    siteName?: string;
    /** Signs calendar feed addresses (BETTER_AUTH_SECRET). */
    secret?: string;
    /** The site's time zone, a new event's. */
    timeZone?: () => Promise<string>;
    now?: () => Date;
  },
) {
  const origin = givenOrigin.replace(/\/+$/, "");

  /* Reading --------------------------------------------------------------- */

  /**
   * A space's event, if this person can see it; else why not. An event
   * for anyone isn't the community's: /events shows it.
   */
  async function readable(
    scope: CommunityScope,
    id: string,
  ): Promise<SpaceEventRow> {
    const [row] = await db.select().from(events).where(eq(events.id, id));
    const space = row?.spaceId ? scope.byId.get(row.spaceId) : undefined;
    // A draft shows to admins only, as a preview.
    if (!row?.spaceId || !space || (!row.publishedAt && !scope.viewer.staff))
      throw fail(404, goneMessage);
    if (!space.open) throw fail(scope.person ? 403 : 401, lockOf(scope, space));
    return { ...row, spaceId: row.spaceId };
  }

  async function countsOf(ids: string[]) {
    const out = new Map<string, Counts>();
    if (!ids.length) return out;
    const [rows, guests] = await Promise.all([
      db
        .select({ eventId: rsvps.eventId, status: rsvps.status, n: count() })
        .from(rsvps)
        .where(
          and(inArray(rsvps.eventId, ids), inArray(rsvps.status, answered)),
        )
        .groupBy(rsvps.eventId, rsvps.status),
      db
        .select({
          eventId: registrations.eventId,
          status: registrations.status,
          n: count(),
        })
        .from(registrations)
        .where(
          and(
            inArray(registrations.eventId, ids),
            inArray(registrations.status, ["going", "waitlist"]),
          ),
        )
        .groupBy(registrations.eventId, registrations.status),
    ]);
    for (const row of [...rows, ...guests]) {
      const counted = out.get(row.eventId) ?? { ...none };
      counted[row.status as keyof Counts] += Number(row.n);
      out.set(row.eventId, counted);
    }
    return out;
  }

  /** Their answers, and where they are on each waitlist (1 is next). */
  async function minesOf(userId: string | undefined, ids: string[]) {
    const out = new Map<string, Mine>();
    if (!userId || !ids.length) return out;
    const ahead = alias(rsvps, "ahead");
    const [rows, places] = await Promise.all([
      db
        .select({ eventId: rsvps.eventId, status: rsvps.status })
        .from(rsvps)
        .where(and(eq(rsvps.userId, userId), inArray(rsvps.eventId, ids))),
      db
        .select({ eventId: rsvps.eventId, n: count() })
        .from(rsvps)
        .innerJoin(
          ahead,
          and(
            eq(ahead.eventId, rsvps.eventId),
            eq(ahead.status, "waitlist"),
            sql`(${ahead.updatedAt}, ${ahead.userId}) <= (${rsvps.updatedAt}, ${rsvps.userId})`,
          ),
        )
        .where(
          and(
            eq(rsvps.userId, userId),
            eq(rsvps.status, "waitlist"),
            inArray(rsvps.eventId, ids),
          ),
        )
        .groupBy(rsvps.eventId),
    ]);
    const place = new Map(places.map((row) => [row.eventId, Number(row.n)]));
    for (const row of rows)
      out.set(row.eventId, {
        status: row.status as RsvpState,
        position:
          row.status === "waitlist" ? (place.get(row.eventId) ?? 1) : null,
      });
    return out;
  }

  async function hostsOf(ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, Host>();
    const rows = await db
      .select({ id: users.id, name: users.name, image: users.image })
      .from(users)
      .where(inArray(users.id, wanted));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async function replaysOf(ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, Replay>();
    const rows = await db
      .select({ id: courseLessons.id, title: pages.title, slug: pages.slug })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(inArray(courseLessons.id, wanted));
    return new Map(
      rows.map((row) => [
        row.id,
        { title: row.title, href: pagePath(row.slug) },
      ]),
    );
  }

  /** The series these dates are in, and this member's answers for them. */
  async function seriesOf(userId: string | undefined, ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return { series: new Map(), seriesMine: new Map() };
    const [rows, mine] = await Promise.all([
      db
        .select({
          id: seriesTable.id,
          every: seriesTable.every,
          anchorAt: seriesTable.anchorAt,
          anchorIndex: seriesTable.anchorIndex,
          timeZone: seriesTable.timeZone,
          until: seriesTable.until,
        })
        .from(seriesTable)
        .where(inArray(seriesTable.id, wanted)),
      userId
        ? db
            .select({
              seriesId: seriesRsvps.seriesId,
              status: seriesRsvps.status,
            })
            .from(seriesRsvps)
            .where(
              and(
                eq(seriesRsvps.userId, userId),
                inArray(seriesRsvps.seriesId, wanted),
              ),
            )
        : [],
    ]);
    return {
      // Worked out once a series, not once a date.
      series: new Map(
        rows.map((one) => [
          one.id,
          {
            id: one.id,
            every: one.every as EventRepeat,
            label: seriesLabel(ruleOf(one)),
            until: one.until ? seriesUntilDay(one.until, one.timeZone) : null,
          },
        ]),
      ),
      seriesMine: new Map(
        mine.map((row) => [row.seriesId, row.status as RsvpChoice]),
      ),
    };
  }

  async function shownWith(
    scope: CommunityScope,
    rows: EventRow[],
  ): Promise<Shown> {
    const ids = rows.map((row) => row.id);
    const [{ path }, counts, mine, hosts, replays, series] = await Promise.all([
      community.settings(),
      countsOf(ids),
      minesOf(scope.person?.id, ids),
      hostsOf(rows.map((row) => row.hostId)),
      replaysOf(rows.map((row) => row.replayLessonId)),
      seriesOf(
        scope.person?.id,
        rows.map((row) => row.seriesId),
      ),
    ]);
    return { scope, path, at: now(), counts, mine, hosts, replays, ...series };
  }

  function seriesView(row: EventRow, shown: Shown): CommunityEvent["series"] {
    const one = row.seriesId ? shown.series.get(row.seriesId) : undefined;
    return one ? { ...one, rsvp: shown.seriesMine.get(one.id) ?? null } : null;
  }

  function memberView(row: EventRow, shown: Shown): CommunityEvent {
    const { scope, at } = shown;
    const space = row.spaceId ? scope.byId.get(row.spaceId) : undefined;
    const place = row.place as CommunityEvent["place"];
    const status = statusOf(row, at);
    const mine = shown.mine.get(row.id);
    const me = scope.person?.id;
    // Who the meeting's link is for: who's going, the host and the space's
    // moderators (staff among them). Never a read-only account.
    const insider =
      !!me &&
      !scope.readOnly &&
      (mine?.status === "going" || row.hostId === me || !!space?.moderator);
    const opens = joinOpensAt(row.startsAt);
    const joinable =
      (status === "upcoming" || status === "live") &&
      at.getTime() >= opens.getTime();
    const host = row.hostId ? shown.hosts.get(row.hostId) : undefined;
    return {
      id: row.id,
      audience: row.audience as CommunityEvent["audience"],
      space: row.spaceId
        ? {
            id: row.spaceId,
            slug: space?.row.slug ?? "",
            name: space?.row.name ?? "",
            emoji: space?.row.emoji ?? "",
          }
        : null,
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      description: row.description,
      cover: coverOf(row),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      doorsOpenAt: iso(row.doorsOpenAt),
      timeZone: row.timeZone,
      status,
      place,
      address: placeHasVenue(place) ? row.address : null,
      venue: venueOf(row),
      ...partsOf(row),
      refundPolicy: row.refundPolicy,
      category: row.category,
      online: placeIsOnline(place)
        ? {
            opensAt: opens.toISOString(),
            meeting: !!row.meetingUrl,
            join: insider && joinable && row.meetingUrl ? row.meetingUrl : null,
            stream: row.streamUrl || null,
          }
        : null,
      host: host ?? null,
      capacity: row.capacity,
      ...(shown.counts.get(row.id) ?? none),
      rsvp: mine?.status ?? null,
      position: mine?.position ?? null,
      // An event for anyone is answered by registering on its page.
      canRsvp:
        !!me &&
        !scope.readOnly &&
        !!row.spaceId &&
        !!row.publishedAt &&
        (status === "upcoming" || status === "live"),
      replay: row.replayLessonId
        ? (shown.replays.get(row.replayLessonId) ?? null)
        : null,
      recap:
        status === "ended" && (row.notes || row.chatSummary)
          ? { notes: row.notes, chatSummary: row.chatSummary }
          : null,
      series: seriesView(row, shown),
      href: hrefOf(row, shown.path),
    };
  }

  /** Its page: in the community for a space's event, else at /events. */
  function hrefOf(row: EventRow, path: string) {
    return isPublicAudience(row.audience as CommunityEvent["audience"]) &&
      row.slug
      ? eventPath(row.slug)
      : communityHref.event(path, row.id);
  }

  function adminView(row: EventRow, shown: Shown): AdminCommunityEvent {
    return {
      ...memberView(row, shown),
      spaceId: row.spaceId,
      hostId: row.hostId,
      meetingUrl: row.meetingUrl,
      streamUrl: row.streamUrl,
      published: !!row.publishedAt,
      cancelledAt: iso(row.cancelledAt),
      notes: row.notes,
      chatSummary: row.chatSummary,
      recording: row.recording,
      replayLessonId: row.replayLessonId,
      designId: row.designId,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * An event as a calendar holds it: never its meeting's link, and a real
   * event's words hidden from a read-only account.
   */
  function calendarOf(
    scope: CommunityScope,
    row: EventRow,
    path: string,
  ): CalendarEvent {
    const url = `${origin}${hrefOf(row, path)}`;
    return communityEventsView(privacyFor(scope.person)).calendar(
      {
        id: row.id,
        title: row.title,
        description: row.description,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        location: locationOf(row, url),
        url,
        cancelled: !!row.cancelledAt,
        updatedAt: row.updatedAt,
      },
      row.seriesId,
    );
  }
  const calendarHost = (() => {
    try {
      return new URL(origin).host || "community";
    } catch {
      return "community";
    }
  })();
  const calendarName = (what: string) =>
    [siteName, what].filter(Boolean).join(" · ");

  /* Telling people -------------------------------------------------------- */

  type Writer = Pick<Database, "execute">;

  /**
   * A notice for everyone who answered going, maybe or the waitlist: a
   * cancellation or a new time. One per member per key.
   */
  async function tellEveryone(
    tx: Writer,
    eventId: string,
    kind: "cancelled" | "moved",
    key: string,
    at: Date,
  ) {
    await tx.execute(sql`
      insert into ${notices} (id, user_id, event_id, kind, key, created_at)
      select gen_random_uuid()::text, ${rsvps.userId}, ${rsvps.eventId},
        ${kind}, ${`${eventId}:${key}`}, ${at.toISOString()}::timestamptz
      from ${rsvps}
      where ${rsvps.eventId} = ${eventId}
        and ${inArray(rsvps.status, answered)}
      on conflict do nothing`);
    await tx.execute(sql`
      insert into ${guestNotices} (id, registration_id, kind, key, created_at)
      select gen_random_uuid()::text, ${registrations.id}, ${kind}, ${key},
        ${at.toISOString()}::timestamptz
      from ${registrations}
      where ${registrations.eventId} = ${eventId}
        and ${registrations.status} in ('going', 'waitlist')
      on conflict do nothing`);
    // Ticket holders hear of a new time too (PRD 147, part C2); a
    // cancellation reaches them with its refund (the tickets module).
    if (kind === "moved")
      await tx.execute(sql`
        insert into ${ticketNotices} (id, event_id, email, kind, key, created_at)
        select gen_random_uuid()::text, ${eventId}, held.email, 'moved', ${key},
          ${at.toISOString()}::timestamptz
        from (
          select distinct lower(${tickets.email}) as email from ${tickets}
          where ${tickets.eventId} = ${eventId} and ${tickets.status} = 'valid'
        ) held
        on conflict do nothing`);
  }

  /**
   * Fills open places from the waitlist, oldest first, and tells each one.
   * Runs where the event's row is held (`for update`).
   */
  async function promote(
    tx: Tx,
    eventId: string,
    capacity: number | null,
    at: Date,
  ) {
    const free =
      capacity === null ? null : capacity - (await goingCount(tx, eventId));
    if (free !== null && free <= 0) return;
    const waiting = tx
      .select({ userId: rsvps.userId })
      .from(rsvps)
      .where(and(eq(rsvps.eventId, eventId), eq(rsvps.status, "waitlist")))
      .orderBy(asc(rsvps.updatedAt), asc(rsvps.userId));
    const next = free === null ? await waiting : await waiting.limit(free);
    if (next.length) {
      const ids = next.map((row) => row.userId);
      await tx
        .update(rsvps)
        .set({ status: "going", updatedAt: at })
        .where(and(eq(rsvps.eventId, eventId), inArray(rsvps.userId, ids)));
      await tx
        .insert(notices)
        .values(
          ids.map((userId) => ({
            id: crypto.randomUUID(),
            userId,
            eventId,
            kind: "promoted",
            key: `${eventId}:promoted@${at.getTime()}`,
            createdAt: at,
          })),
        )
        .onConflictDoNothing();
    }
    // An event for anyone fills from its registrations' waitlist instead
    // (an event has one or the other).
    await promoteGuests(
      tx,
      eventId,
      free === null ? null : free - next.length,
      at,
    );
  }

  /**
   * One member's answer to one date, where its row is held. "Going" past
   * the capacity joins the waitlist (and asking again keeps their place);
   * leaving "going" gives the place to the next in line.
   */
  async function answerIn(
    tx: Tx,
    held: EventRow,
    userId: string,
    choice: RsvpChoice,
    at: Date,
  ) {
    const [own] = await tx
      .select({ status: rsvps.status })
      .from(rsvps)
      .where(and(eq(rsvps.eventId, held.id), eq(rsvps.userId, userId)));
    let next: RsvpState = choice;
    if (
      choice === "going" &&
      own?.status !== "going" &&
      held.capacity !== null &&
      (await goingCount(tx, held.id)) >= held.capacity
    )
      next = "waitlist";
    if (own?.status === next) return;
    await tx
      .insert(rsvps)
      .values({
        eventId: held.id,
        userId,
        status: next,
        createdAt: at,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: [rsvps.eventId, rsvps.userId],
        set: { status: next, updatedAt: at },
      });
    if (own?.status === "going") await promote(tx, held.id, held.capacity, at);
  }

  /**
   * Cancels a date: it stays listed as cancelled, answers close, and who
   * answered a published one is told.
   */
  async function cancelIn(tx: Tx & Writer, date: EventRow, at: Date) {
    if (date.cancelledAt) return false;
    await tx
      .update(events)
      .set({ cancelledAt: at, updatedAt: at })
      .where(eq(events.id, date.id));
    if (date.publishedAt)
      await tellEveryone(tx, date.id, "cancelled", "cancelled", at);
    return true;
  }

  /** Why a date can't be answered now, if it can't. */
  function unanswerable(held: EventRow, at: Date) {
    if (!held.publishedAt) return "This event isn't published yet";
    const status = statusOf(held, at);
    if (status === "cancelled") return "This event is cancelled";
    if (status === "ended") return "This event is over";
    return null;
  }

  /** The series' row, held (`for update`) until the transaction ends. */
  async function heldSeries(tx: Pick<Database, "select">, id: string) {
    const [one] = await tx
      .select()
      .from(seriesTable)
      .where(eq(seriesTable.id, id))
      .for("update");
    if (!one) throw fail(404, "That series isn't here any more");
    return one;
  }

  /**
   * Sets a held date to `input`. A new start tells everyone who answered
   * (and they're reminded again for it); more places, or none, fill from
   * the waitlist.
   */
  async function applyIn(
    tx: Tx & Writer,
    held: EventRow,
    input: ParsedEvent,
    at: Date,
  ) {
    const columns = columnsOf(input);
    const { startsAt } = columns;
    // Members' answers and registrations don't turn into each other.
    if (
      (held.audience === "space") !== (input.audience === "space") &&
      (await anyAnswered(tx, [held.id]))
    )
      throw fail(
        409,
        held.audience === "space"
          ? "Members already answered this event, so it stays theirs. Make a new event for anyone."
          : "People already registered for this event, so it stays open to anyone. Make a new event for a space.",
      );
    // A new time to the minute: the form holds minutes, so seconds an
    // agent gave aren't a move.
    const moved =
      Math.abs(startsAt.getTime() - held.startsAt.getTime()) >= 60_000 &&
      !held.cancelledAt &&
      !!held.publishedAt;
    await tx
      .update(events)
      .set({
        ...columns,
        publishedAt: input.published ? (held.publishedAt ?? at) : null,
        updatedAt: at,
      })
      .where(eq(events.id, held.id));
    if (moved)
      await tellEveryone(
        tx,
        held.id,
        "moved",
        `moved@${startsAt.getTime()}`,
        at,
      );
    if (
      held.capacity !== null &&
      (input.capacity === null || input.capacity > held.capacity)
    )
      await promote(tx, held.id, input.capacity, at);
  }

  /**
   * A series' dates from `from` on, held in order: every one, or (`ahead`)
   * `from` itself and the ones after it that haven't started.
   */
  async function datesFrom(
    tx: Pick<Database, "select">,
    from: EventRow,
    at: Date,
    { ahead = true } = {},
  ) {
    if (!from.seriesId || from.seriesIndex === null) return [from];
    return tx
      .select()
      .from(events)
      .where(
        and(
          eq(events.seriesId, from.seriesId),
          gte(events.seriesIndex, from.seriesIndex),
          ahead
            ? or(eq(events.id, from.id), gt(events.startsAt, at))
            : undefined,
        ),
      )
      .orderBy(asc(events.seriesIndex))
      .for("update");
  }

  /**
   * Ends a series before `from`: no date is made from it on. Its last day
   * becomes its last date's before `from`.
   */
  async function endBefore(tx: Tx, from: EventRow, at: Date) {
    if (!from.seriesId || from.seriesIndex === null) return;
    const [before] = await tx
      .select({ startsAt: events.startsAt })
      .from(events)
      .where(
        and(
          eq(events.seriesId, from.seriesId),
          sql`${events.seriesIndex} < ${from.seriesIndex}`,
        ),
      )
      .orderBy(desc(events.seriesIndex))
      .limit(1);
    await tx
      .update(seriesTable)
      .set({
        until: before?.startsAt ?? new Date(from.startsAt.getTime() - 60_000),
        updatedAt: at,
      })
      .where(eq(seriesTable.id, from.seriesId));
  }

  /** Whether anyone answered going, maybe or the waitlist to these dates. */
  async function anyAnswered(tx: Pick<Database, "select">, ids: string[]) {
    if (!ids.length) return false;
    const [members, guests] = await Promise.all([
      tx
        .select({ n: count() })
        .from(rsvps)
        .where(
          and(inArray(rsvps.eventId, ids), inArray(rsvps.status, answered)),
        ),
      tx
        .select({ n: count() })
        .from(registrations)
        .where(
          and(
            inArray(registrations.eventId, ids),
            inArray(registrations.status, ["going", "waitlist"]),
          ),
        ),
    ]);
    return Number(members[0]?.n ?? 0) + Number(guests[0]?.n ?? 0) > 0;
  }
  /** Published, not cancelled and not over: deleting it would tell nobody. */
  const ahead = (row: EventRow, at: Date) =>
    !!row.publishedAt &&
    !row.cancelledAt &&
    row.endsAt.getTime() > at.getTime();

  /* The calendar feed ----------------------------------------------------- */

  const feedMac = (userId: string, nonce: string) =>
    signatureOf(secret, "community-calendar", userId, nonce);
  const feedUrl = (userId: string, nonce: string) =>
    `${origin}/api/community/calendar/${nonce}.${feedMac(userId, nonce)}.ics`;

  /** Whose feed a token is, checked against its signature; null if none. */
  async function feedOwner(token: string) {
    const [nonce, given, extra] = token.replace(/\.ics$/, "").split(".");
    if (!nonce || !given || extra !== undefined) return null;
    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
      })
      .from(communityMemberSettings)
      .innerJoin(users, eq(users.id, communityMemberSettings.userId))
      .where(eq(communityMemberSettings.calendarToken, nonce));
    if (!row) return null;
    return signatureMatches(given, feedMac(row.id, nonce))
      ? ({ ...row, role: row.role ?? "user" } satisfies CommunityPerson)
      : null;
  }

  function signedIn(scope: CommunityScope) {
    if (!scope.person) throw fail(401, "Sign in to continue");
    return scope.person;
  }

  /* Admin ----------------------------------------------------------------- */

  async function rowOf(id: string) {
    const [row] = await db.select().from(events).where(eq(events.id, id));
    if (!row) throw fail(404, goneMessage);
    return row;
  }

  async function checkRefs(input: {
    spaceId?: string | null;
    hostId?: string | null;
  }) {
    const [space, hostRow] = await Promise.all([
      input.spaceId
        ? db
            .select({ id: schema.communitySpaces.id })
            .from(schema.communitySpaces)
            .where(eq(schema.communitySpaces.id, input.spaceId))
        : [{ id: "" }],
      input.hostId
        ? db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, input.hostId))
        : [{ id: "" }],
    ]);
    if (!space.length) throw fail(400, "That space doesn't exist any more");
    if (!hostRow.length) throw fail(400, "That host isn't a member here");
  }

  /**
   * The address an event takes: the one asked for, refused when another
   * event has it, or (for an event for anyone, left out) one made from its
   * title, numbered past any taken. A space's event needn't have one.
   */
  async function slugFor(
    input: Pick<ParsedEvent, "audience" | "slug" | "title">,
    exceptId?: string,
  ) {
    if (!input.slug && input.audience === "space") return null;
    const base = input.slug ?? eventSlugFrom(input.title);
    const taken = new Set(
      (
        await db
          .select({ slug: events.slug })
          .from(events)
          .where(
            and(
              or(eq(events.slug, base), like(events.slug, `${base}-%`)),
              exceptId ? ne(events.id, exceptId) : undefined,
            ),
          )
      ).flatMap((row) => (row.slug ? [row.slug] : [])),
    );
    if (input.slug && taken.has(base))
      throw fail(409, "Another event has that address");
    return freeSlug(base, taken);
  }

  /** An event's fields as its form holds them, for a change to merge into. */
  const fieldsOf = (row: EventRow): CommunityEventInput => ({
    audience: row.audience as CommunityEventInput["audience"],
    spaceId: row.spaceId,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    description: row.description,
    cover: coverOf(row),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    doorsOpenAt: iso(row.doorsOpenAt),
    timeZone: row.timeZone,
    place: row.place as CommunityEventInput["place"],
    meetingUrl: row.meetingUrl,
    streamUrl: row.streamUrl,
    venueName: row.venueName,
    address: row.address,
    mapUrl: row.mapUrl,
    directions: row.directions,
    accessibility: row.accessibility,
    hostId: row.hostId,
    ...partsOf(row),
    refundPolicy: row.refundPolicy,
    category: row.category,
    capacity: row.capacity,
    published: !!row.publishedAt,
    notes: row.notes,
    chatSummary: row.chatSummary,
    recording: row.recording,
  });

  async function eventFor(
    scope: CommunityScope,
    id: string,
  ): Promise<CommunityEvent> {
    const row = await readable(scope, id);
    return memberView(row, await shownWith(scope, [row]));
  }

  /**
   * An event's fields with a change merged in, checked whole. A date in a
   * series must end before the next one starts.
   */
  function mergedInput(
    row: EventRow,
    edit: Partial<CommunityEventInput>,
    one: SeriesRow | undefined,
  ): ParsedEvent {
    const merged = communityEventInputSchema.safeParse({
      ...fieldsOf(row),
      ...edit,
      repeat: one ? { every: one.every, until: null } : null,
    });
    if (merged.success) return merged.data;
    const problem =
      merged.error.issues[0]?.message ?? "That change leaves it wrong";
    throw fail(
      400,
      row.seriesId
        ? `${eventWhen(row.startsAt, row.timeZone)}: ${problem}`
        : problem,
    );
  }

  /** A series' template with a change to its following dates. */
  function nextTemplate(
    one: SeriesRow,
    changed: Partial<CommunityEventInput>,
    input: ParsedEvent,
  ): EventSeriesTemplate {
    const template = eventSeriesTemplateSchema.parse(one.template);
    const given = templateOf(input);
    // A new place brings its own fields (an address, or the links).
    const placed = "place" in changed;
    const keys = Object.keys(template) as (keyof EventSeriesTemplate)[];
    return Object.fromEntries(
      keys.map((key) => [
        key,
        key in changed ||
        (key === "doorsMinutes" && "doorsOpenAt" in changed) ||
        (placed &&
          [
            "meetingUrl",
            "streamUrl",
            "venueName",
            "address",
            "mapUrl",
            "directions",
          ].includes(key))
          ? given[key]
          : template[key],
      ]),
    ) as EventSeriesTemplate;
  }

  /** The series a cancellation or a deletion takes dates from, if any. */
  function seriesFor(row: EventRow, applyTo: EventChangeScope) {
    if (applyTo === "this") return null;
    if (!row.seriesId) throw fail(400, "This event doesn't repeat");
    return row.seriesId;
  }

  async function adminOne(scope: CommunityScope, id: string) {
    const row = await rowOf(id);
    return adminView(row, await shownWith(scope, [row]));
  }

  return {
    /** The calendar: what's on and coming up, then what's past. */
    async list(scope: CommunityScope): Promise<CommunityEvents> {
      const base = {
        signedIn: !!scope.person,
        readOnly: scope.readOnly,
      };
      if (!scope.openIds.length) return { upcoming: [], past: [], ...base };
      const at = now();
      const where = and(
        inArray(events.spaceId, scope.openIds),
        isNotNull(events.publishedAt),
      );
      const [upcoming, past] = await Promise.all([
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
          .limit(communityEventLimits.past),
      ]);
      const shown = await shownWith(scope, [...upcoming, ...past]);
      return {
        upcoming: upcoming.map((row) => memberView(row, shown)),
        past: past.map((row) => memberView(row, shown)),
        ...base,
      };
    },

    event: eventFor,

    /** The event's row, if this person can see it; else why not (part C's room). */
    readable,

    /**
     * A member's answer, for this date or (`forSeries`) for every date of
     * its series still to come and the ones it makes later. Each date's
     * row is held while it's worked out, so two people can't take the last
     * place at once.
     */
    async rsvp(
      scope: CommunityScope,
      id: string,
      raw: unknown,
    ): Promise<CommunityEvent> {
      const { choice, forSeries } = rsvpInputSchema.parse(raw);
      const me = signedIn(scope);
      if (scope.readOnly)
        throw fail(403, "This account can look around but not answer");
      const row = await readable(scope, id);
      const at = now();
      await db.transaction(async (tx) => {
        const seriesId = forSeries ? row.seriesId : null;
        if (forSeries && !seriesId)
          throw fail(409, "This event doesn't repeat");
        if (seriesId) await heldSeries(tx, seriesId);
        // Checked where the row is held, so a cancellation or a new time
        // a moment earlier counts.
        const held = await heldRow(tx, id);
        const problem = unanswerable(held, at);
        if (problem) throw fail(409, problem);
        if (!seriesId) return answerIn(tx, held, me.id, choice, at);
        await tx
          .insert(seriesRsvps)
          .values({
            seriesId,
            userId: me.id,
            status: choice,
            createdAt: at,
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [seriesRsvps.seriesId, seriesRsvps.userId],
            set: { status: choice, updatedAt: at },
          });
        const dates = await tx
          .select()
          .from(events)
          .where(
            and(
              eq(events.seriesId, seriesId),
              inArray(events.spaceId, scope.openIds),
              or(eq(events.id, id), gt(events.startsAt, at)),
            ),
          )
          .orderBy(asc(events.seriesIndex))
          .for("update");
        for (const date of dates)
          if (!unanswerable(date, at))
            await answerIn(tx, date, me.id, choice, at);
      });
      return eventFor(scope, id);
    },

    /** One event as a calendar file, to download. */
    async ics(scope: CommunityScope, id: string) {
      const row = await readable(scope, id);
      const { path } = await community.settings();
      const event = calendarOf(scope, row, path);
      return calendarFile([event], {
        name: calendarName(event.title),
        host: calendarHost,
        now: now(),
      });
    },

    /**
     * A member's own calendar feed's address, made the first time (or new,
     * which stops the old one working, when `reset`).
     */
    async feed(scope: CommunityScope, { reset = false } = {}) {
      const me = signedIn(scope);
      if (scope.readOnly)
        throw fail(403, "This account can look around but not subscribe");
      const [saved] = await db
        .select({ token: communityMemberSettings.calendarToken })
        .from(communityMemberSettings)
        .where(eq(communityMemberSettings.userId, me.id));
      if (saved?.token && !reset) return { url: feedUrl(me.id, saved.token) };
      const nonce = randomBytes(18).toString("base64url");
      const at = now();
      await db
        .insert(communityMemberSettings)
        .values({ userId: me.id, calendarToken: nonce, updatedAt: at })
        .onConflictDoUpdate({
          target: communityMemberSettings.userId,
          set: { calendarToken: nonce, updatedAt: at },
        });
      return { url: feedUrl(me.id, nonce) };
    },

    /**
     * The feed a calendar app reads, by its private address: the events
     * its member answered going, maybe or the waitlist to, coming up and
     * from the last 60 days, in spaces they can still read. Null for an
     * address that isn't one (or was reset).
     */
    async feedFile(token: string) {
      const person = await feedOwner(token);
      if (!person) return null;
      const scope = await community.scopeFor(person);
      const { path } = await community.settings();
      const rows = scope.openIds.length
        ? await db
            .select({ event: events })
            .from(events)
            .innerJoin(
              rsvps,
              and(eq(rsvps.eventId, events.id), eq(rsvps.userId, person.id)),
            )
            .where(
              and(
                inArray(events.spaceId, scope.openIds),
                isNotNull(events.publishedAt),
                inArray(rsvps.status, answered),
                gt(
                  events.endsAt,
                  new Date(
                    now().getTime() - communityEventLimits.feedDays * day,
                  ),
                ),
              ),
            )
            // Latest first, so what's coming up wins the limit.
            .orderBy(desc(events.startsAt))
            .limit(communityEventLimits.upcoming)
        : [];
      // Events for anyone they registered for with their account's email.
      const registered = await db
        .select({ event: events })
        .from(events)
        .innerJoin(
          registrations,
          and(
            eq(registrations.eventId, events.id),
            eq(registrations.userId, person.id),
          ),
        )
        .where(
          and(
            isNull(events.spaceId),
            isNotNull(events.publishedAt),
            inArray(registrations.status, ["going", "waitlist"]),
            gt(
              events.endsAt,
              new Date(now().getTime() - communityEventLimits.feedDays * day),
            ),
          ),
        )
        .orderBy(desc(events.startsAt))
        .limit(communityEventLimits.upcoming);
      const all = [...rows, ...registered]
        .sort((a, b) => b.event.startsAt.getTime() - a.event.startsAt.getTime())
        .slice(0, communityEventLimits.upcoming);
      return calendarFile(
        all.reverse().map((row) => calendarOf(scope, row.event, path)),
        { name: calendarName("Events"), host: calendarHost, now: now() },
      );
    },

    /**
     * Reminders that are due, as notices: a day before (while more than
     * two hours are left) and an hour before, to who's going or maybe.
     * Each goes once per start time, however many servers tick.
     */
    async remind() {
      const at = now();
      let made = 0;
      for (const kind of ["day", "hour"] as const) {
        const until = new Date(
          at.getTime() + eventReminderMinutes[kind] * 60_000,
        );
        const after = new Date(
          at.getTime() + (kind === "day" ? dayReminderFloor : 0),
        );
        const result = await db.execute(sql`
          insert into ${notices} (id, user_id, event_id, kind, key, created_at)
          select gen_random_uuid()::text, ${rsvps.userId}, ${events.id},
            ${kind},
            ${events.id} || ${`:${kind}@`} || (extract(epoch from ${events.startsAt}) * 1000)::bigint,
            ${at.toISOString()}::timestamptz
          from ${events}
          join ${rsvps} on ${rsvps.eventId} = ${events.id}
            and ${rsvps.status} in ('going', 'maybe')
          where ${events.publishedAt} is not null
            and ${events.cancelledAt} is null
            and ${events.startsAt} > ${after.toISOString()}::timestamptz
            and ${events.startsAt} <= ${until.toISOString()}::timestamptz
          on conflict do nothing`);
        // Registrants who are going, by email (the events module sends).
        const guests = await db.execute(sql`
          insert into ${guestNotices} (id, registration_id, kind, key, created_at)
          select gen_random_uuid()::text, ${registrations.id}, ${kind},
            ${`${kind}@`} || (extract(epoch from ${events.startsAt}) * 1000)::bigint,
            ${at.toISOString()}::timestamptz
          from ${events}
          join ${registrations} on ${registrations.eventId} = ${events.id}
            and ${registrations.status} = 'going'
          where ${events.publishedAt} is not null
            and ${events.cancelledAt} is null
            and ${events.startsAt} > ${after.toISOString()}::timestamptz
            and ${events.startsAt} <= ${until.toISOString()}::timestamptz
          on conflict do nothing`);
        // Ticket holders (PRD 147, part C2), once per address however many
        // tickets it holds (the events module sends).
        const holders = await db.execute(sql`
          insert into ${ticketNotices} (id, event_id, email, kind, key, created_at)
          select gen_random_uuid()::text, ${events.id}, held.email, ${kind},
            ${`${kind}@`} || (extract(epoch from ${events.startsAt}) * 1000)::bigint,
            ${at.toISOString()}::timestamptz
          from ${events}
          join (
            select distinct ${tickets.eventId} as event_id,
              lower(${tickets.email}) as email
            from ${tickets} where ${tickets.status} = 'valid'
          ) held on held.event_id = ${events.id}
          where ${events.publishedAt} is not null
            and ${events.cancelledAt} is null
            and ${events.startsAt} > ${after.toISOString()}::timestamptz
            and ${events.startsAt} <= ${until.toISOString()}::timestamptz
            -- A member who answered going or maybe has theirs above.
            and not exists (
              select 1 from ${rsvps}
              join ${schema.user} u on u.id = ${rsvps.userId}
              where ${rsvps.eventId} = ${events.id}
                and ${rsvps.status} in ('going', 'maybe')
                and lower(u.email) = held.email
            )
          on conflict do nothing`);
        made +=
          (result.rowCount ?? 0) +
          (guests.rowCount ?? 0) +
          (holders.rowCount ?? 0);
      }
      return { made };
    },

    /**
     * PRD 118, part C: each ended event's live room as its chat summary,
     * once (the email tick). One an admin wrote stays as it is.
     */
    async summariseRooms() {
      const at = now();
      const ended = await db
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            isNull(events.roomSummarisedAt),
            // A space's event with a room: online or hybrid.
            isNotNull(events.spaceId),
            inArray(events.place, ["online", "hybrid"]),
            lte(events.endsAt, at),
            gt(events.endsAt, new Date(at.getTime() - 30 * day)),
          ),
        )
        .limit(20);
      let made = 0;
      for (const { id } of ended)
        await db.transaction(async (tx) => {
          const row = await heldRow(tx, id);
          if (await summarised(tx, row, at)) made += 1;
        });
      return { made };
    },

    /**
     * Makes the next dates of every series that has fewer than eight still
     * to come (the email tick, before the reminders).
     */
    async extendSeries() {
      const at = now();
      const due = await db
        .select({
          id: seriesTable.id,
          every: seriesTable.every,
          anchorAt: seriesTable.anchorAt,
          anchorIndex: seriesTable.anchorIndex,
          timeZone: seriesTable.timeZone,
          lastIndex: seriesTable.lastIndex,
          until: seriesTable.until,
        })
        .from(seriesTable)
        .where(
          and(
            or(isNull(seriesTable.until), gt(seriesTable.until, at)),
            sql`(select count(*) from ${events} where ${events.seriesId} = ${seriesTable.id} and ${events.startsAt} > ${at.toISOString()}::timestamptz) < ${communityEventLimits.seriesAhead}`,
          ),
        );
      let made = 0;
      for (const one of due) {
        // Its next date already past its last day: nothing more to make.
        if (
          one.until &&
          seriesDateAt(ruleOf(one), one.lastIndex + 1).getTime() >
            one.until.getTime()
        )
          continue;
        made += await db.transaction((tx) => extendSeriesIn(tx, one.id, at));
      }
      return { made };
    },

    /* Admin → Community → Events ---------------------------------------- */

    async admin(scope: CommunityScope): Promise<AdminCommunityEvents> {
      const [rows, hostRows, courseRows, moduleRows, zone] = await Promise.all([
        db
          .select()
          .from(events)
          .orderBy(desc(events.startsAt), asc(events.id))
          .limit(communityEventLimits.upcoming + communityEventLimits.past),
        db
          .selectDistinct({ id: users.id, name: users.name })
          .from(users)
          .leftJoin(
            communityModerators,
            eq(communityModerators.userId, users.id),
          )
          .where(or(eq(users.role, "admin"), isNotNull(communityModerators.id)))
          .orderBy(asc(users.name)),
        db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .orderBy(asc(courses.title)),
        db
          .select({
            id: courseModules.id,
            courseId: courseModules.courseId,
            title: courseModules.title,
          })
          .from(courseModules)
          .orderBy(asc(courseModules.position)),
        timeZone(),
      ]);
      const shown = await shownWith(scope, rows);
      return {
        events: rows.map((row) => adminView(row, shown)),
        hosts: hostRows,
        courses: courseRows.map((course) => ({
          ...course,
          modules: moduleRows
            .filter((one) => one.courseId === course.id)
            .map(({ id, title }) => ({ id, title })),
        })),
        timeZone: zone,
      };
    },

    /** A new event, published or (an agent's) a draft for an admin to check. */
    async create(
      scope: CommunityScope,
      actorId: string,
      raw: CommunityEventInput,
    ): Promise<AdminCommunityEvent> {
      const parsed = communityEventInputSchema.parse(raw);
      await checkRefs(parsed);
      const input = { ...parsed, slug: await slugFor(parsed) };
      const at = now();
      const columns = columnsOf(input);
      const values = {
        ...columns,
        publishedAt: input.published ? at : null,
        createdBy: actorId,
        createdAt: at,
        updatedAt: at,
      };
      const { repeat } = input;
      if (!repeat) {
        const id = crypto.randomUUID();
        await db.insert(events).values({ id, ...values });
        return adminOne(scope, id);
      }
      // A series: its first date, then the next ones made ahead.
      const seriesId = crypto.randomUUID();
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(seriesTable).values({
          id: seriesId,
          spaceId: columns.spaceId,
          every: repeat.every,
          timeZone: input.timeZone,
          anchorAt: columns.startsAt,
          anchorIndex: 0,
          minutes: Math.round(
            (columns.endsAt.getTime() - columns.startsAt.getTime()) / 60_000,
          ),
          lastIndex: 0,
          until: repeat.until
            ? seriesUntilAt(repeat.until, input.timeZone)
            : null,
          hostId: input.hostId,
          template: templateOf(input),
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        // Each date's address is the series' and its day (another
        // series' date may have it already).
        const first = {
          id,
          slug:
            values.slug &&
            seriesDateSlug(values.slug, columns.startsAt, input.timeZone),
        };
        await freeDateSlugs(tx, [first]);
        await tx.insert(events).values({
          id,
          ...values,
          slug: first.slug,
          seriesId,
          seriesIndex: 0,
        });
        await extendSeriesIn(tx, seriesId, at);
      });
      return adminOne(scope, id);
    },

    /**
     * A change, to this date or (`following`, in a series) to it and every
     * date after it that hasn't started. A new start tells everyone who
     * answered (and they're reminded again for it); more places, or none,
     * fill from the waitlist. A new time for the following dates moves the
     * series to it; a new last day ends it there (a later date people
     * answered is cancelled, so they're told; the rest are deleted) or
     * makes more.
     */
    async update(
      scope: CommunityScope,
      id: string,
      raw: CommunityEventEdit,
    ): Promise<AdminCommunityEvent> {
      const {
        applyTo = "this",
        repeatUntil,
        ...edit
      } = communityEventEditSchema.parse(raw);
      const row = await rowOf(id);
      const [one] = row.seriesId
        ? await db
            .select()
            .from(seriesTable)
            .where(eq(seriesTable.id, row.seriesId))
        : [];
      if (applyTo === "following" && !one)
        throw fail(400, "This event doesn't repeat");
      // The whole event checked again, so a change can't leave it wrong
      // (an in-person event with no address, an end before its start, a
      // date that runs into the next).
      const merged = mergedInput(row, edit, one);
      await checkRefs({ spaceId: edit.spaceId, hostId: edit.hostId });
      const input = {
        ...merged,
        slug:
          merged.slug === row.slug &&
          (merged.slug || merged.audience === "space")
            ? merged.slug
            : await slugFor(merged, id),
      };
      const at = now();
      if (applyTo === "this" || !one) {
        await db.transaction(async (tx) =>
          applyIn(tx, await heldRow(tx, id), input, at),
        );
        return adminOne(scope, id);
      }
      const until =
        repeatUntil === undefined
          ? undefined
          : repeatUntil
            ? seriesUntilAt(repeatUntil, input.timeZone)
            : null;
      if (until && until.getTime() < new Date(input.startsAt).getTime())
        throw fail(400, "End the series on or after this date");
      await db.transaction(async (tx) => {
        const held = await heldSeries(tx, one.id);
        const dates = await datesFrom(tx, row, at);
        const first = dates.find((date) => date.id === id);
        if (!first || first.seriesIndex === null) throw fail(404, goneMessage);
        // What the following dates take: what changed on this one, not its
        // time, which moves them by the rule below, nor its own notes,
        // summary and recording.
        // Nor its address, which is its own, nor its doors' time, which
        // each date takes as the same minutes before its start.
        const {
          startsAt: _starts,
          endsAt: _ends,
          timeZone: _zone,
          notes: _notes,
          chatSummary: _chat,
          recording: _recording,
          slug: _slug,
          doorsOpenAt: _doors,
          ...shared
        } = edit;
        const current = fieldsOf(first);
        const rest: Partial<CommunityEventInput> = Object.fromEntries(
          Object.entries(shared).filter(
            ([key, value]) =>
              JSON.stringify(value) !==
              JSON.stringify(current[key as keyof CommunityEventInput]),
          ),
        );
        const starts = new Date(input.startsAt);
        const minutes = Math.round(
          (new Date(input.endsAt).getTime() - starts.getTime()) / 60_000,
        );
        // A new time moves the series: the following dates step on from
        // this one's new start, at its wall-clock time.
        const retimed =
          starts.getTime() !== first.startsAt.getTime() ||
          minutes !==
            Math.round(
              (first.endsAt.getTime() - first.startsAt.getTime()) / 60_000,
            ) ||
          input.timeZone !== first.timeZone;
        const rule = retimed
          ? {
              every: held.every as EventRepeat,
              anchorAt: starts,
              anchorIndex: first.seriesIndex,
              timeZone: input.timeZone,
            }
          : null;
        const startOf = (date: EventRow) =>
          date.id === id
            ? starts
            : rule && date.seriesIndex !== null
              ? seriesDateAt(rule, date.seriesIndex)
              : date.startsAt;
        // A new last day takes the dates after it (by their new time),
        // never this one.
        const beyond = until
          ? dates.filter(
              (date) =>
                date.id !== id && startOf(date).getTime() > until.getTime(),
            )
          : [];
        for (const date of dates) {
          if (beyond.includes(date)) continue;
          if (date.id === id) {
            await applyIn(tx, date, input, at);
            continue;
          }
          const moved = rule ? startOf(date) : null;
          const doors =
            "doorsOpenAt" in edit
              ? doorsMinutesOf(starts, columnsOf(input).doorsOpenAt)
              : doorsMinutesOf(date.startsAt, date.doorsOpenAt);
          const startsAt = moved ?? date.startsAt;
          const next = mergedInput(
            date,
            {
              ...rest,
              ...(moved && {
                startsAt: moved.toISOString(),
                endsAt: new Date(
                  moved.getTime() + minutes * 60_000,
                ).toISOString(),
                timeZone: input.timeZone,
              }),
              ...((moved || "doorsOpenAt" in edit) && {
                doorsOpenAt:
                  doors === null
                    ? null
                    : new Date(
                        startsAt.getTime() - doors * 60_000,
                      ).toISOString(),
              }),
            },
            held,
          );
          await applyIn(tx, date, next, at);
        }
        // One people answered is cancelled, so they're told; the rest go.
        for (const date of beyond)
          if (ahead(date, at) && (await anyAnswered(tx, [date.id])))
            await cancelIn(tx, date, at);
          else await tx.delete(events).where(eq(events.id, date.id));
        await tx
          .update(seriesTable)
          .set({
            spaceId: "spaceId" in rest ? input.spaceId : held.spaceId,
            hostId: "hostId" in rest ? input.hostId : held.hostId,
            template: nextTemplate(held, rest, input),
            ...(rule && { ...rule, minutes }),
            ...(until !== undefined && { until }),
            // The series picks up after its last date if it's made longer.
            ...(until && {
              lastIndex: Math.max(
                ...dates
                  .filter((date) => !beyond.includes(date))
                  .map((date) => date.seriesIndex ?? 0),
              ),
            }),
            updatedAt: at,
          })
          .where(eq(seriesTable.id, one.id));
        await extendSeriesIn(tx, one.id, at);
      });
      return adminOne(scope, id);
    },

    /**
     * Cancels it (or, `following`, it and every date of its series after
     * it, and the series makes no more): it stays listed as cancelled,
     * and who answered is told. Then `ticketsCancelled` (PRD 147, part
     * B2b) tells the dates' ticket holders, refunding every paid order
     * with `refundTickets`.
     */
    async cancel(
      scope: CommunityScope,
      id: string,
      raw: unknown = {},
      { ticketsCancelled }: { ticketsCancelled?: TicketsCancelled } = {},
    ): Promise<AdminCommunityEvent> {
      const { applyTo, refundTickets } = eventCancelInputSchema.parse(raw);
      const row = await rowOf(id);
      const seriesId = seriesFor(row, applyTo);
      if (!seriesId && row.cancelledAt)
        throw fail(409, "This event is already cancelled");
      const at = now();
      const cancelled = await db.transaction(async (tx) => {
        if (seriesId) await heldSeries(tx, seriesId);
        const dates = seriesId ? await datesFrom(tx, row, at) : [row];
        const ids: string[] = [];
        for (const date of dates)
          if (await cancelIn(tx, date, at)) ids.push(date.id);
        if (seriesId) await endBefore(tx, row, at);
        return ids;
      });
      if (cancelled.length && ticketsCancelled)
        await ticketsCancelled(cancelled, {
          refund: refundTickets === "true",
        }).catch(() => undefined);
      return adminOne(scope, id);
    },

    /**
     * Deletes it (or, `following`, it and every date of its series after
     * it, and the series makes no more). A published date still to come
     * that people answered is cancelled first, so they're told: deleting
     * takes its notices too.
     */
    async remove(id: string, raw: unknown = {}) {
      const { applyTo } = eventScopeInputSchema.parse(raw);
      const row = await rowOf(id);
      const seriesId = seriesFor(row, applyTo);
      const at = now();
      await db.transaction(async (tx) => {
        if (seriesId) await heldSeries(tx, seriesId);
        const dates = seriesId
          ? await datesFrom(tx, row, at, { ahead: false })
          : [row];
        const told = dates.filter((date) => ahead(date, at));
        if (
          await anyAnswered(
            tx,
            told.map((date) => date.id),
          )
        )
          throw fail(
            409,
            seriesId
              ? "People answered some of these dates. Cancel them first so they're told, then delete them."
              : "People answered this event. Cancel it first so they're told, then delete it.",
          );
        // Tickets sold (PRD 147, part B) are orders' records: it stays.
        const [sold] = await tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(
            and(
              inArray(
                tickets.eventId,
                dates.map((date) => date.id),
              ),
              ne(tickets.status, "void"),
            ),
          )
          .limit(1);
        if (sold)
          throw fail(
            409,
            "Tickets were sold for this event, so it can't be deleted. Cancel it instead.",
          );
        const gone = await tx
          .delete(events)
          .where(
            inArray(
              events.id,
              dates.map((date) => date.id),
            ),
          )
          .returning({ id: events.id });
        if (!gone.length) throw fail(404, goneMessage);
        if (!seriesId) return;
        await endBefore(tx, row, at);
        const [left] = await tx
          .select({ n: count() })
          .from(events)
          .where(eq(events.seriesId, seriesId));
        if (!Number(left?.n ?? 0))
          await tx.delete(seriesTable).where(eq(seriesTable.id, seriesId));
      });
    },

    /**
     * Who answered what, for the host: going first, then the waitlist,
     * maybe and can't go, then who came to the live room without an
     * answer (PRD 118, part C), each with when they first came.
     */
    async attendees(id: string): Promise<CommunityEventAttendees> {
      await rowOf(id);
      const [rows, came] = await Promise.all([
        db
          .select({
            userId: rsvps.userId,
            name: users.name,
            email: users.email,
            status: rsvps.status,
            at: rsvps.updatedAt,
          })
          .from(rsvps)
          .innerJoin(users, eq(users.id, rsvps.userId))
          .where(eq(rsvps.eventId, id))
          .orderBy(
            sql`array_position(array['going','waitlist','maybe','not'], ${rsvps.status})`,
            asc(rsvps.updatedAt),
          ),
        db
          .select({
            userId: presence.userId,
            name: users.name,
            email: users.email,
            at: presence.firstSeenAt,
          })
          .from(presence)
          .innerJoin(users, eq(users.id, presence.userId))
          .where(eq(presence.eventId, id))
          .orderBy(asc(presence.firstSeenAt)),
      ]);
      // Registrations for an event anyone can come to (PRD 147): going,
      // then the waitlist, then the ones who cancelled.
      const registered = await db
        .select()
        .from(registrations)
        .where(eq(registrations.eventId, id))
        .orderBy(
          sql`array_position(array['going','waitlist','cancelled'], ${registrations.status})`,
          asc(registrations.updatedAt),
        );
      // Valid tickets (part B), one row each, in the order they were made,
      // with their check-in at the door and whether it sold them (C1).
      const ticketed = await db
        .select({
          id: tickets.id,
          name: tickets.name,
          email: tickets.email,
          tier: tickets.tierName,
          code: tickets.code,
          answers: tickets.answers,
          at: tickets.createdAt,
          checkedInAt: tickets.checkedInAt,
          checkedInBy: tickets.checkedInName,
          door: schema.storeOrders.doorPayment,
        })
        .from(tickets)
        .leftJoin(
          schema.storeOrders,
          eq(schema.storeOrders.id, tickets.orderId),
        )
        .where(and(eq(tickets.eventId, id), eq(tickets.status, "valid")))
        .orderBy(asc(tickets.createdAt), asc(tickets.id));
      // Their answers to the event's questions (part B2a), as asked.
      const [options] = ticketed.length
        ? await db
            .select({ questions: schema.eventTicketSettings.questions })
            .from(schema.eventTicketSettings)
            .where(eq(schema.eventTicketSettings.eventId, id))
        : [];
      const answersOf = (given: Record<string, string>) =>
        (options?.questions ?? []).flatMap((question) => {
          const value = given[question.id];
          return value ? [{ label: question.label, value }] : [];
        });
      const cameAt = new Map(came.map((row) => [row.userId, row.at] as const));
      const answered = new Set(rows.map((row) => row.userId));
      // What each address answered the after-event email (PRD 147, C2).
      const said = new Map(
        (
          await db
            .select({
              email: schema.eventFeedback.email,
              score: schema.eventFeedback.score,
              comment: schema.eventFeedback.comment,
            })
            .from(schema.eventFeedback)
            .where(eq(schema.eventFeedback.eventId, id))
        ).map((row) => [row.email, { score: row.score, comment: row.comment }]),
      );
      const feedbackOf = (email: string) =>
        said.get(email.toLowerCase()) ?? null;
      return {
        attendees: [
          ...rows.map((row) => ({
            userId: row.userId,
            registrationId: null,
            name: row.name,
            email: row.email,
            rsvp: row.status as RsvpState,
            newsletter: false,
            at: row.at.toISOString(),
            came: iso(cameAt.get(row.userId) ?? null),
            feedback: feedbackOf(row.email),
          })),
          ...registered.map((row) => ({
            userId: row.userId,
            registrationId: row.id,
            name: row.name,
            email: row.email,
            rsvp:
              row.status === "cancelled"
                ? ("not" as const)
                : (row.status as RsvpState),
            newsletter: row.newsletter,
            at: row.updatedAt.toISOString(),
            came: row.userId ? iso(cameAt.get(row.userId) ?? null) : null,
            feedback: feedbackOf(row.email),
          })),
          ...ticketed.map((row) => ({
            userId: null,
            registrationId: null,
            ticket: {
              id: row.id,
              tier: row.tier,
              code: row.code,
              answers: answersOf(row.answers),
              checkedInAt: iso(row.checkedInAt),
              checkedInBy: row.checkedInBy,
              door: isDoorPayment(row.door) ? row.door : null,
            },
            name: row.name,
            email: row.email,
            rsvp: "going" as const,
            newsletter: false,
            at: row.at.toISOString(),
            came: iso(row.checkedInAt),
            feedback: feedbackOf(row.email),
          })),
          ...came
            .filter((row) => !answered.has(row.userId))
            .map((row) => ({
              userId: row.userId,
              registrationId: null,
              name: row.name,
              email: row.email,
              rsvp: null,
              newsletter: false,
              at: row.at.toISOString(),
              came: row.at.toISOString(),
              feedback: feedbackOf(row.email),
            })),
        ],
      };
    },

    /**
     * Its recording as a lesson at the end of a course's module: the video
     * (from the media library, or a link that plays here), then the notes
     * and the chat's summary. The lesson's page is published, and the
     * event links to it.
     */
    async replay(
      scope: CommunityScope,
      actorId: string,
      id: string,
      raw: unknown,
    ): Promise<AdminCommunityEvent> {
      const target = eventReplayInputSchema.parse(raw);
      // The event's row is held until the lesson is made, so a second
      // click can't make a second lesson.
      await db.transaction(async (tx) => {
        const held = await heldRow(tx, id);
        // Its room goes into the chat summary first, if the tick hasn't yet.
        const row =
          statusOf(held, now()) === "ended"
            ? {
                ...held,
                chatSummary:
                  (await summarised(tx, held, now())) ?? held.chatSummary,
              }
            : held;
        const replayLessonId = await replayOf(row, actorId, target);
        await tx
          .update(events)
          .set({ replayLessonId, updatedAt: now() })
          .where(eq(events.id, id));
      });
      return adminOne(scope, id);
    },
  };

  /**
   * Puts the held, ended `row`'s live room into its chat summary unless
   * that's done or an admin wrote one, marking it done either way.
   * Answers with the summary it wrote, if it wrote one.
   */
  async function summarised(
    tx: Pick<Database, "select" | "update">,
    row: EventRow,
    at: Date,
  ) {
    if (row.roomSummarisedAt) return null;
    const summary =
      row.chatSummary ||
      !row.spaceId ||
      !placeIsOnline(row.place as CommunityEvent["place"])
        ? ""
        : await roomSummaryOf(tx, row);
    await tx
      .update(events)
      .set({
        roomSummarisedAt: at,
        ...(summary ? { chatSummary: summary, updatedAt: at } : {}),
      })
      .where(eq(events.id, row.id));
    return summary || null;
  }

  /** Makes `row`'s replay lesson, and answers with its id. */
  async function replayOf(
    row: EventRow,
    actorId: string,
    target: { courseId: string; moduleId: string },
  ) {
    if (!courseService || !pageService)
      throw fail(409, "Courses aren't available here");
    if (row.replayLessonId)
      throw fail(409, "This event's replay is already a lesson");
    if (statusOf(row, now()) !== "ended")
      throw fail(409, "Make its replay once the event has ended");
    const plays = recordingPlays(row.recording);
    if (!plays)
      throw fail(
        409,
        "Add its recording first: a video from the media library or a link",
      );
    const [module] = await db
      .select({ title: courseModules.title })
      .from(courseModules)
      .where(
        and(
          eq(courseModules.id, target.moduleId),
          eq(courseModules.courseId, target.courseId),
        ),
      );
    if (!module) throw fail(404, "That module doesn't exist");
    const content = importedLessonContent(
      {
        title: row.title,
        text: replayMarkdown(row),
        ...plays,
      },
      module.title,
    );
    const { lesson } = await courseService.addLesson(
      actorId,
      target.courseId,
      { moduleId: target.moduleId, title: row.title },
      { content },
    );
    try {
      await pageService.publish(actorId, lesson.pageId);
    } catch (error) {
      // Not left half made: a second try makes it again, once.
      await courseService.removeLesson(target.courseId, lesson.id);
      throw error;
    }
    return lesson.id;
  }
}

export type CommunityEventsService = ReturnType<typeof createCommunityEvents>;
