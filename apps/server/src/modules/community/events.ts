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
  eventReminderMinutes,
  eventReplayInputSchema,
  eventStatus,
  joinOpensAt,
  pagePath,
  type RsvpState,
  recordingPlays,
  replayMarkdown,
  rsvpInputSchema,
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
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { privacyFor } from "../../lib/demo-privacy.js";
import { importedLessonContent } from "../courses/imports.js";
import type { Courses } from "../courses/service.js";
import type { Pages } from "../pages/service.js";
import { communityEventsView } from "./privacy.js";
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
  communityEventNotices: notices,
  communityMemberSettings,
  communityModerators,
  courses,
  courseModules,
  courseLessons,
  pages,
  user: users,
} = schema;

type EventRow = typeof events.$inferSelect;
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
};

const fail = (status: 400 | 401 | 403 | 404 | 409, message: string) =>
  new HTTPException(status, { message });
const goneMessage = "That event isn't here any more";
const day = 24 * 60 * 60_000;
// A day's reminder goes only while more than this is left; nearer the
// start, the hour's reminder is the one.
const dayReminderFloor = 2 * 60 * 60_000;
const none: Counts = { going: 0, maybe: 0, waitlist: 0 };
const iso = (value: Date | null) => value?.toISOString() ?? null;
/** The answers that count: who's going, maybe, or waiting for a place. */
const answered = ["going", "maybe", "waitlist"] as const;
const statusOf = (row: EventRow, at: Date) =>
  eventStatus(
    {
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      cancelled: !!row.cancelledAt,
    },
    at,
  );
const coverOf = (row: EventRow) =>
  courseImageSchema.safeParse(row.cover).data ?? null;
/** What an event's form sets on its row; a place keeps only its own fields. */
const columnsOf = (
  input: ReturnType<typeof communityEventInputSchema.parse>,
) => ({
  spaceId: input.spaceId,
  title: input.title,
  description: input.description,
  cover: input.cover,
  startsAt: new Date(input.startsAt),
  endsAt: new Date(input.endsAt),
  timeZone: input.timeZone,
  place: input.place,
  meetingUrl: input.place === "online" ? input.meetingUrl : "",
  streamUrl: input.place === "online" ? input.streamUrl : "",
  address: input.place === "in_person" ? input.address : "",
  hostId: input.hostId,
  capacity: input.capacity,
  notes: input.notes,
  chatSummary: input.chatSummary,
  recording: input.recording,
});
type Tx = Pick<Database, "select" | "update" | "insert">;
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
async function goingCount(tx: Pick<Database, "select">, eventId: string) {
  const [going] = await tx
    .select({ n: count() })
    .from(rsvps)
    .where(and(eq(rsvps.eventId, eventId), eq(rsvps.status, "going")));
  return Number(going?.n ?? 0);
}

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

  /** The event, if this person can see it; else why not. */
  async function readable(scope: CommunityScope, id: string) {
    const [row] = await db.select().from(events).where(eq(events.id, id));
    const space = row && scope.byId.get(row.spaceId);
    // A draft shows to admins only, as a preview.
    if (!row || !space || (!row.publishedAt && !scope.viewer.staff))
      throw fail(404, goneMessage);
    if (!space.open) throw fail(scope.person ? 403 : 401, lockOf(scope, space));
    return row;
  }

  async function countsOf(ids: string[]) {
    const out = new Map<string, Counts>();
    if (!ids.length) return out;
    const rows = await db
      .select({ eventId: rsvps.eventId, status: rsvps.status, n: count() })
      .from(rsvps)
      .where(and(inArray(rsvps.eventId, ids), inArray(rsvps.status, answered)))
      .groupBy(rsvps.eventId, rsvps.status);
    for (const row of rows) {
      const counted = out.get(row.eventId) ?? { ...none };
      counted[row.status as keyof Counts] = Number(row.n);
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

  async function shownWith(
    scope: CommunityScope,
    rows: EventRow[],
  ): Promise<Shown> {
    const ids = rows.map((row) => row.id);
    const [{ path }, counts, mine, hosts, replays] = await Promise.all([
      community.settings(),
      countsOf(ids),
      minesOf(scope.person?.id, ids),
      hostsOf(rows.map((row) => row.hostId)),
      replaysOf(rows.map((row) => row.replayLessonId)),
    ]);
    return { scope, path, at: now(), counts, mine, hosts, replays };
  }

  function memberView(row: EventRow, shown: Shown): CommunityEvent {
    const { scope, at } = shown;
    const space = scope.byId.get(row.spaceId);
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
      space: {
        id: row.spaceId,
        slug: space?.row.slug ?? "",
        name: space?.row.name ?? "",
        emoji: space?.row.emoji ?? "",
      },
      title: row.title,
      description: row.description,
      cover: coverOf(row),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      timeZone: row.timeZone,
      status,
      place: row.place as CommunityEvent["place"],
      address: row.place === "in_person" ? row.address : null,
      online:
        row.place === "online"
          ? {
              opensAt: opens.toISOString(),
              meeting: !!row.meetingUrl,
              join:
                insider && joinable && row.meetingUrl ? row.meetingUrl : null,
              stream: row.streamUrl || null,
            }
          : null,
      host: host ?? null,
      capacity: row.capacity,
      ...(shown.counts.get(row.id) ?? none),
      rsvp: mine?.status ?? null,
      position: mine?.position ?? null,
      canRsvp:
        !!me &&
        !scope.readOnly &&
        !!row.publishedAt &&
        (status === "upcoming" || status === "live"),
      replay: row.replayLessonId
        ? (shown.replays.get(row.replayLessonId) ?? null)
        : null,
      href: communityHref.event(shown.path, row.id),
    };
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
    const url = `${origin}${communityHref.event(path, row.id)}`;
    return communityEventsView(privacyFor(scope.person)).calendar({
      id: row.id,
      title: row.title,
      description: row.description,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      location: row.place === "in_person" ? row.address : url,
      url,
      cancelled: !!row.cancelledAt,
      updatedAt: row.updatedAt,
    });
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
    if (!next.length) return;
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
    spaceId?: string;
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

  /** An event's fields as its form holds them, for a change to merge into. */
  const fieldsOf = (row: EventRow): CommunityEventInput => ({
    spaceId: row.spaceId,
    title: row.title,
    description: row.description,
    cover: coverOf(row),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timeZone: row.timeZone,
    place: row.place as CommunityEventInput["place"],
    meetingUrl: row.meetingUrl,
    streamUrl: row.streamUrl,
    address: row.address,
    hostId: row.hostId,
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

    /**
     * A member's answer. "Going" past the capacity joins the waitlist (and
     * asking again keeps their place); leaving "going" gives the place to
     * the next in line. The event's row is held while it's worked out, so
     * two people can't take the last place at once.
     */
    async rsvp(
      scope: CommunityScope,
      id: string,
      raw: unknown,
    ): Promise<CommunityEvent> {
      const { choice } = rsvpInputSchema.parse(raw);
      const me = signedIn(scope);
      if (scope.readOnly)
        throw fail(403, "This account can look around but not answer");
      await readable(scope, id);
      const at = now();
      await db.transaction(async (tx) => {
        // Checked where the row is held, so a cancellation or a new time
        // a moment earlier counts.
        const held = await heldRow(tx, id);
        if (!held.publishedAt)
          throw fail(409, "This event isn't published yet");
        const status = statusOf(held, at);
        if (status === "cancelled") throw fail(409, "This event is cancelled");
        if (status === "ended") throw fail(409, "This event is over");
        const [own] = await tx
          .select({ status: rsvps.status })
          .from(rsvps)
          .where(and(eq(rsvps.eventId, id), eq(rsvps.userId, me.id)));
        let next: RsvpState = choice;
        if (
          choice === "going" &&
          own?.status !== "going" &&
          held.capacity !== null
        ) {
          if ((await goingCount(tx, id)) >= held.capacity) next = "waitlist";
        }
        if (own?.status === next) return;
        await tx
          .insert(rsvps)
          .values({
            eventId: id,
            userId: me.id,
            status: next,
            createdAt: at,
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [rsvps.eventId, rsvps.userId],
            set: { status: next, updatedAt: at },
          });
        if (own?.status === "going") await promote(tx, id, held.capacity, at);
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
      return calendarFile(
        rows.reverse().map((row) => calendarOf(scope, row.event, path)),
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
        made += result.rowCount ?? 0;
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
      const input = communityEventInputSchema.parse(raw);
      await checkRefs(input);
      const at = now();
      const id = crypto.randomUUID();
      await db.insert(events).values({
        id,
        ...columnsOf(input),
        publishedAt: input.published ? at : null,
        createdBy: actorId,
        createdAt: at,
        updatedAt: at,
      });
      return adminOne(scope, id);
    },

    /**
     * A change. A new start tells everyone who answered (and they're
     * reminded again for it); more places, or none, fill from the waitlist.
     */
    async update(
      scope: CommunityScope,
      id: string,
      raw: CommunityEventEdit,
    ): Promise<AdminCommunityEvent> {
      const edit = communityEventEditSchema.parse(raw);
      const row = await rowOf(id);
      // The whole event checked again, so a change can't leave it wrong
      // (an in-person event with no address, an end before its start).
      const merged = communityEventInputSchema.safeParse({
        ...fieldsOf(row),
        ...edit,
      });
      if (!merged.success)
        throw fail(
          400,
          merged.error.issues[0]?.message ?? "That change leaves it wrong",
        );
      const input = merged.data;
      await checkRefs({ spaceId: edit.spaceId, hostId: edit.hostId });
      const at = now();
      const columns = columnsOf(input);
      const { startsAt } = columns;
      await db.transaction(async (tx) => {
        const held = await heldRow(tx, id);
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
          .where(eq(events.id, id));
        if (moved)
          await tellEveryone(
            tx,
            id,
            "moved",
            `moved@${startsAt.getTime()}`,
            at,
          );
        if (
          held.capacity !== null &&
          (input.capacity === null || input.capacity > held.capacity)
        )
          await promote(tx, id, input.capacity, at);
      });
      return adminOne(scope, id);
    },

    /** Cancels it: it stays listed as cancelled, and who answered is told. */
    async cancel(
      scope: CommunityScope,
      id: string,
    ): Promise<AdminCommunityEvent> {
      const row = await rowOf(id);
      if (row.cancelledAt) throw fail(409, "This event is already cancelled");
      const at = now();
      await db.transaction(async (tx) => {
        await tx
          .update(events)
          .set({ cancelledAt: at, updatedAt: at })
          .where(eq(events.id, id));
        if (row.publishedAt)
          await tellEveryone(tx, id, "cancelled", "cancelled", at);
      });
      return adminOne(scope, id);
    },

    /**
     * Deletes it. A published event still to come that people answered
     * is cancelled first, so they're told: deleting takes its notices too.
     */
    async remove(id: string) {
      const row = await rowOf(id);
      const ahead =
        !!row.publishedAt &&
        !row.cancelledAt &&
        row.endsAt.getTime() > now().getTime();
      if (ahead) {
        const [told] = await db
          .select({ n: count() })
          .from(rsvps)
          .where(and(eq(rsvps.eventId, id), inArray(rsvps.status, answered)));
        if (Number(told?.n ?? 0) > 0)
          throw fail(
            409,
            "People answered this event. Cancel it first so they're told, then delete it.",
          );
      }
      const gone = await db
        .delete(events)
        .where(eq(events.id, id))
        .returning({ id: events.id });
      if (!gone.length) throw fail(404, goneMessage);
    },

    /** Who answered what, for the host: going first, then the waitlist. */
    async attendees(id: string): Promise<CommunityEventAttendees> {
      await rowOf(id);
      const rows = await db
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
        );
      return {
        attendees: rows.map((row) => ({
          userId: row.userId,
          name: row.name,
          email: row.email,
          rsvp: row.status as RsvpState,
          at: row.at.toISOString(),
        })),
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
        const row = await heldRow(tx, id);
        const replayLessonId = await replayOf(row, actorId, target);
        await tx
          .update(events)
          .set({ replayLessonId, updatedAt: now() })
          .where(eq(events.id, id));
      });
      return adminOne(scope, id);
    },
  };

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
