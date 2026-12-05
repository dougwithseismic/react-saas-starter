/*
 * An event's live room (PRD 118, part C), beside an online event's stream:
 * a chat, questions members upvote and the host marks answered, one pinned
 * message, and who has the room open. No video is hosted here: the stream
 * is the event's link, played on its page.
 *
 * - Reading. Whoever can see the event reads its room (the space's rule,
 *   a ban, a draft are the event's own, `events.readable`). Hidden
 *   messages show to moderators only.
 * - Writing. From 15 minutes before the start until the end, a signed-in
 *   member who can write in the space (not muted, not read-only) sends
 *   and votes; the space's slow mode counts the room's messages. Its
 *   author or a moderator deletes a message; the host, the space's
 *   moderators and admins pin, hide and answer, during or after.
 * - Live. Each write publishes `room.changed` with the event's id on its
 *   `event:` topic, which a person hears while they can see the event;
 *   every listener reads the room again, so hidden and demo-masked words
 *   never ride the stream.
 * - Attendance. The page says it's there every 30 seconds while open;
 *   someone seen in the last 75 is in the room, and a row at all means
 *   they came. Coming in publishes, so others see them sooner.
 * - After. Once it ends, the email tick (`summariseRooms` in events.ts)
 *   puts its pinned message, top questions and chat into the event's chat
 *   summary, once, unless an admin wrote one; a replay made before the
 *   tick does the same first.
 *
 * Not here yet: held first posts and reports, which the community's posts
 * have; a moderator hides a message instead.
 */
import {
  type EventRoom,
  type EventRoomMessage,
  eventRoomLimits,
  eventRoomMessageInputSchema,
  eventRoomModerateInputSchema,
  eventRoomPresentMs,
  eventRoomSummary,
  eventStatus,
  joinOpensAt,
  realtimeTopic,
  slowModeLabel,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Realtime } from "../realtime/hub.js";
import type { CommunityEventsService } from "./events.js";
import type { Community, CommunityScope } from "./service.js";

const {
  communityEvents: events,
  communityEventMessages: messages,
  communityEventVotes: votes,
  communityEventPresence: presence,
  memberProfiles,
  user: users,
} = schema;

type EventRow = typeof events.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

const fail = (status: 400 | 401 | 403 | 404 | 409 | 429, message: string) =>
  new HTTPException(status, { message });
const noRoom = "This event has no live room: it isn't online";
const goneMessage = "That message isn't here any more";
const readOnlyNote = "This account can look around but not write";

export function createEventRoom(
  db: Database,
  {
    community,
    events: eventService,
    realtime,
    now = () => new Date(),
  }: {
    community: Pick<Community, "hearingScope" | "authors">;
    events: Pick<CommunityEventsService, "readable">;
    realtime?: Pick<Realtime, "publish" | "authorise">;
    now?: () => Date;
  },
) {
  // Someone hears an event's room while they can see the event.
  realtime?.authorise("event", async (person, eventId) => {
    const scope = await community.hearingScope(person.id);
    if (!scope) return false;
    return eventService.readable(scope, eventId).then(
      (row) => row.place === "online",
      () => false,
    );
  });

  /** The event, where the viewer stands in its room, and what they can do. */
  async function placed(scope: CommunityScope, eventId: string) {
    const row = await eventService.readable(scope, eventId);
    if (row.place !== "online") throw fail(404, noRoom);
    // `readable` lets no one in whose space is closed.
    const space = scope.byId.get(row.spaceId);
    if (!space) throw fail(404, noRoom);
    const at = now();
    const opensAt = joinOpensAt(row.startsAt);
    const open =
      !row.cancelledAt &&
      at.getTime() >= opensAt.getTime() &&
      at.getTime() < row.endsAt.getTime();
    const me = scope.person;
    const acts = !!me && !scope.readOnly;
    const moderator = acts && (row.hostId === me.id || space.moderator);
    const note = !open
      ? null
      : !me
        ? "Sign in to join the chat and ask questions"
        : scope.readOnly
          ? readOnlyNote
          : space.muted;
    return {
      row,
      space,
      at,
      opensAt,
      open,
      acts,
      moderator,
      write: open && acts && !space.muted,
      note,
    };
  }
  type Place = Awaited<ReturnType<typeof placed>>;

  /** Refuses a write, saying why. */
  function assertWrites(scope: CommunityScope, place: Place) {
    if (!scope.person) throw fail(401, "Sign in to join the chat");
    if (scope.readOnly) throw fail(403, readOnlyNote);
    if (!place.open)
      throw fail(
        409,
        place.at.getTime() < place.opensAt.getTime()
          ? "The room opens 15 minutes before the start"
          : "The room is closed: the event is over",
      );
    if (place.space.muted) throw fail(403, place.space.muted);
    return scope.person;
  }

  /** A message in this event's room the viewer can see, or a 404. */
  async function messageIn(place: Place, messageId: string) {
    const [row] = await db
      .select()
      .from(messages)
      .where(
        and(eq(messages.id, messageId), eq(messages.eventId, place.row.id)),
      );
    if (!row || (row.hiddenAt && !place.moderator))
      throw fail(404, goneMessage);
    return row;
  }

  async function changed(eventId: string, on?: Transaction) {
    if (!realtime) return;
    try {
      await realtime.publish(
        [realtimeTopic.event(eventId)],
        "room.changed",
        { eventId },
        on,
      );
    } catch {
      // Kept: listeners read the room again on their stream's next `ready`.
    }
  }

  /** Slow mode: a member waits the space's seconds between messages here. */
  async function assertNotSlowed(userId: string, place: Place) {
    const seconds = place.space.row.slowModeSeconds;
    if (!seconds || place.moderator) return;
    const since = new Date(place.at.getTime() - seconds * 1000);
    const [last] = await db
      .select({ createdAt: messages.createdAt })
      .from(messages)
      .where(
        and(
          eq(messages.authorId, userId),
          eq(messages.eventId, place.row.id),
          gt(messages.createdAt, since),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(1);
    if (!last) return;
    const wait = Math.max(
      1,
      Math.ceil(
        (last.createdAt.getTime() + seconds * 1000 - place.at.getTime()) / 1000,
      ),
    );
    throw fail(
      429,
      `Slow mode is on here: one message every ${slowModeLabel(seconds)}. Try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`,
    );
  }

  async function read(scope: CommunityScope, place: Place): Promise<EventRoom> {
    const { row, moderator } = place;
    const me = scope.person?.id ?? null;
    const shown = moderator ? undefined : isNull(messages.hiddenAt);
    const here = new Date(place.at.getTime() - eventRoomPresentMs);
    const tally = count(votes.userId);
    const [chat, questions, [pinned], [present], people, [came]] =
      await Promise.all([
        db
          .select()
          .from(messages)
          .where(
            and(eq(messages.eventId, row.id), eq(messages.kind, "chat"), shown),
          )
          .orderBy(desc(messages.createdAt), desc(messages.id))
          .limit(eventRoomLimits.messages),
        db
          .select({
            message: messages,
            votes: tally,
            voted: me
              ? sql<boolean>`coalesce(bool_or(${votes.userId} = ${me}), false)`
              : sql<boolean>`false`,
          })
          .from(messages)
          .leftJoin(votes, eq(votes.messageId, messages.id))
          .where(
            and(
              eq(messages.eventId, row.id),
              eq(messages.kind, "question"),
              shown,
            ),
          )
          .groupBy(messages.id)
          .orderBy(desc(tally), asc(messages.createdAt), asc(messages.id))
          .limit(eventRoomLimits.questions),
        db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.eventId, row.id),
              isNotNull(messages.pinnedAt),
              isNull(messages.hiddenAt),
            ),
          )
          .limit(1),
        db
          .select({ n: count() })
          .from(presence)
          .where(
            and(eq(presence.eventId, row.id), gt(presence.lastSeenAt, here)),
          ),
        db
          .select({ userId: presence.userId })
          .from(presence)
          .where(
            and(eq(presence.eventId, row.id), gt(presence.lastSeenAt, here)),
          )
          .orderBy(asc(presence.firstSeenAt), asc(presence.userId))
          .limit(eventRoomLimits.people),
        db
          .select({ n: count() })
          .from(presence)
          .where(eq(presence.eventId, row.id)),
      ]);
    const votesOf = new Map(
      questions.map((each) => [each.message.id, each] as const),
    );
    const authorOf = await community.authors(
      scope,
      [
        ...chat.map((each) => each.authorId),
        ...questions.map((each) => each.message.authorId),
        pinned?.authorId ?? null,
        ...people.map((each) => each.userId),
      ],
      row.spaceId,
    );
    const author = (id: string | null) => ({
      ...authorOf(id),
      host: !!id && id === row.hostId,
    });
    const view = (message: MessageRow): EventRoomMessage => {
      const counted = votesOf.get(message.id);
      const own = !!me && message.authorId === me;
      return {
        id: message.id,
        kind: message.kind as EventRoomMessage["kind"],
        author: author(message.authorId),
        body: message.body,
        createdAt: message.createdAt.toISOString(),
        pinned: !!message.pinnedAt,
        hidden: !!message.hiddenAt,
        answered: !!message.answeredAt,
        votes: counted ? Number(counted.votes) : 0,
        voted: counted ? !!counted.voted : false,
        can: {
          vote:
            message.kind === "question" &&
            place.write &&
            !own &&
            !message.hiddenAt,
          delete: place.acts && (own || moderator),
          moderate: moderator,
        },
      };
    };
    return {
      eventId: row.id,
      status: eventStatus(
        {
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          cancelled: !!row.cancelledAt,
        },
        place.at,
      ),
      opensAt: place.opensAt.toISOString(),
      open: place.open,
      pinned: pinned ? view(pinned) : null,
      chat: chat.reverse().map(view),
      questions: questions.map((each) => view(each.message)),
      present: {
        count: Number(present?.n ?? 0),
        people: people.map((each) => author(each.userId)),
      },
      attended: Number(came?.n ?? 0),
      can: {
        write: place.write,
        moderate: moderator,
        attend: place.acts,
      },
      note: place.note,
      slowModeSeconds:
        place.space.row.slowModeSeconds && !moderator
          ? place.space.row.slowModeSeconds
          : null,
    };
  }

  return {
    async room(scope: CommunityScope, eventId: string): Promise<EventRoom> {
      return read(scope, await placed(scope, eventId));
    },

    /** A chat message or a question, while the room is open. */
    async send(
      scope: CommunityScope,
      eventId: string,
      raw: unknown,
    ): Promise<EventRoom> {
      const input = eventRoomMessageInputSchema.parse(raw);
      const place = await placed(scope, eventId);
      const me = assertWrites(scope, place);
      await assertNotSlowed(me.id, place);
      await db.insert(messages).values({
        id: crypto.randomUUID(),
        eventId: place.row.id,
        authorId: me.id,
        kind: input.kind,
        body: input.body,
        createdAt: place.at,
      });
      await changed(place.row.id);
      return read(scope, place);
    },

    /** Deletes a message: its author's own, or any for a moderator. */
    async remove(
      scope: CommunityScope,
      eventId: string,
      messageId: string,
    ): Promise<EventRoom> {
      const place = await placed(scope, eventId);
      if (!scope.person) throw fail(401, "Sign in to continue");
      if (scope.readOnly) throw fail(403, readOnlyNote);
      const row = await messageIn(place, messageId);
      if (row.authorId !== scope.person.id && !place.moderator)
        throw fail(403, "Only its author or a moderator can delete it");
      await db.delete(messages).where(eq(messages.id, row.id));
      await changed(place.row.id);
      return read(scope, place);
    },

    /** The host's and moderators' pin, hide and answer. */
    async moderate(
      scope: CommunityScope,
      eventId: string,
      messageId: string,
      raw: unknown,
    ): Promise<EventRoom> {
      const { action } = eventRoomModerateInputSchema.parse(raw);
      const place = await placed(scope, eventId);
      if (!scope.person) throw fail(401, "Sign in to continue");
      if (!place.moderator)
        throw fail(403, "Only the host and moderators can do that");
      const row = await messageIn(place, messageId);
      const at = place.at;
      if (
        (action === "answer" || action === "unanswer") &&
        row.kind !== "question"
      )
        throw fail(409, "Only a question is answered");
      if (action === "pin" && row.hiddenAt)
        throw fail(409, "Restore it before pinning it");
      await db.transaction(async (tx) => {
        if (action === "pin")
          // One pinned message at a time.
          await tx
            .update(messages)
            .set({ pinnedAt: null })
            .where(
              and(
                eq(messages.eventId, place.row.id),
                isNotNull(messages.pinnedAt),
                ne(messages.id, row.id),
              ),
            );
        const set: Partial<MessageRow> =
          action === "pin"
            ? { pinnedAt: at }
            : action === "unpin"
              ? { pinnedAt: null }
              : action === "hide"
                ? { hiddenAt: at, hiddenBy: scope.person?.id, pinnedAt: null }
                : action === "restore"
                  ? { hiddenAt: null, hiddenBy: null }
                  : action === "answer"
                    ? { answeredAt: at }
                    : { answeredAt: null };
        await tx.update(messages).set(set).where(eq(messages.id, row.id));
        await changed(place.row.id, tx);
      });
      return read(scope, place);
    },

    /** An upvote on someone else's question, given or taken back. */
    async vote(
      scope: CommunityScope,
      eventId: string,
      messageId: string,
      on: boolean,
    ): Promise<EventRoom> {
      const place = await placed(scope, eventId);
      const me = assertWrites(scope, place);
      const row = await messageIn(place, messageId);
      if (row.kind !== "question" || row.hiddenAt)
        throw fail(409, "Only a question takes votes");
      if (row.authorId === me.id)
        throw fail(409, "You can't vote for your own question");
      if (on)
        await db
          .insert(votes)
          .values({ messageId: row.id, userId: me.id, createdAt: place.at })
          .onConflictDoNothing();
      else
        await db
          .delete(votes)
          .where(and(eq(votes.messageId, row.id), eq(votes.userId, me.id)));
      await changed(place.row.id);
      return read(scope, place);
    },

    /**
     * The room's page is still open: they're in the room, and (the first
     * time) came to the event. Only while the room is open.
     */
    async here(scope: CommunityScope, eventId: string): Promise<EventRoom> {
      const place = await placed(scope, eventId);
      if (!scope.person) throw fail(401, "Sign in to continue");
      if (scope.readOnly) throw fail(403, readOnlyNote);
      if (!place.open) return read(scope, place);
      const me = scope.person.id;
      const at = place.at;
      const still = await db
        .update(presence)
        .set({ lastSeenAt: at })
        .where(
          and(
            eq(presence.eventId, place.row.id),
            eq(presence.userId, me),
            gt(
              presence.lastSeenAt,
              new Date(at.getTime() - eventRoomPresentMs),
            ),
          ),
        )
        .returning({ userId: presence.userId });
      if (!still.length) {
        // Come in (or back): others see them on their next read.
        await db
          .insert(presence)
          .values({
            eventId: place.row.id,
            userId: me,
            firstSeenAt: at,
            lastSeenAt: at,
          })
          .onConflictDoUpdate({
            target: [presence.eventId, presence.userId],
            set: { lastSeenAt: at },
          });
        await changed(place.row.id);
      }
      return read(scope, place);
    },
  };
}

export type EventRoomService = ReturnType<typeof createEventRoom>;

/**
 * An ended event's room as its chat summary, for `row`: its pinned
 * message, its most upvoted questions and its chat in order, by the names
 * members show by. Empty when nobody wrote anything.
 */
export async function roomSummaryOf(
  db: Pick<Database, "select">,
  row: Pick<EventRow, "id" | "timeZone">,
): Promise<string> {
  const name = sql<string>`coalesce(nullif(${memberProfiles.displayName}, ''), ${users.name}, 'Former member')`;
  const visible = and(eq(messages.eventId, row.id), isNull(messages.hiddenAt));
  const tally = count(votes.userId);
  const [pinned, questions, chat, [came]] = await Promise.all([
    db
      .select({ name, body: messages.body })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .leftJoin(memberProfiles, eq(memberProfiles.userId, messages.authorId))
      .where(and(visible, isNotNull(messages.pinnedAt)))
      .limit(1),
    db
      .select({
        name,
        body: messages.body,
        votes: tally,
        answered: sql<boolean>`${messages.answeredAt} is not null`,
      })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .leftJoin(memberProfiles, eq(memberProfiles.userId, messages.authorId))
      .leftJoin(votes, eq(votes.messageId, messages.id))
      .where(and(visible, eq(messages.kind, "question")))
      .groupBy(messages.id, users.name, memberProfiles.displayName)
      .orderBy(desc(tally), asc(messages.createdAt), asc(messages.id))
      .limit(eventRoomLimits.summaryQuestions),
    db
      .select({ name, body: messages.body, at: messages.createdAt })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .leftJoin(memberProfiles, eq(memberProfiles.userId, messages.authorId))
      .where(and(visible, eq(messages.kind, "chat")))
      .orderBy(asc(messages.createdAt), asc(messages.id))
      // More than a summary can hold: it says how many it left out.
      .limit(2_000),
    db
      .select({ n: count() })
      .from(presence)
      .where(eq(presence.eventId, row.id)),
  ]);
  const totals = await db
    .select({ kind: messages.kind, n: count() })
    .from(messages)
    .where(visible)
    .groupBy(messages.kind);
  const total = (kind: string) =>
    Number(totals.find((each) => each.kind === kind)?.n ?? 0);
  return eventRoomSummary({
    pinned: pinned[0] ?? null,
    questions: questions.map((each) => ({
      ...each,
      votes: Number(each.votes),
      answered: !!each.answered,
    })),
    asked: total("question"),
    said: total("chat"),
    chat: chat.map((each) => ({ ...each, at: each.at.toISOString() })),
    attended: Number(came?.n ?? 0),
    timeZone: row.timeZone,
  });
}
