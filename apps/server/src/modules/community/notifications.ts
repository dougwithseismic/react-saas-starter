/**
 * Community notifications, @mention budgeting and recording, live post/reply
 * announcements, moderation outcome notices, and the header bell queries.
 */
import {
  type CommunityEventNotice,
  type CommunityNotification,
  type CommunityNotifications,
  type CommunityOutcome,
  communityExcerpt,
  communityHref,
  communityLimits,
  communityMentions,
  communityMentionWindowMs,
  communityNoticeGapMs,
  eventWhen,
  isSampleData,
  type JoinOutcome,
  sampleDataPrefix,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { unreadMessages } from "../messages/counts.js";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityPreferencesService } from "./preferences.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  fail,
  isChat,
  type PostRow,
  type SpaceState,
  signedIn,
  titleOf,
} from "./shared.js";

const {
  communityPosts,
  communityMentions: mentionsTable,
  communityNotifications,
  communitySpaceSettings,
  communityEvents,
  communityEventNotices,
  communityJoinRequests,
} = schema;

export function createCommunityNotifications(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
  prefs: CommunityPreferencesService,
) {
  const { db, now } = runtime;
  const { settings, readsSpace } = scopeHelpers;
  const { findPost, peopleById } = helpers;
  const { spaceLevels } = prefs;

  /**
   * Replies and mentions for the bell, and the instant emails that send the
   * same rows (mail.ts). Someone a member told about a reply or mention in
   * the last minute isn't told again by them: the post is there, unread.
   * Nobody who hears nothing from the space, in the app or by email, gets
   * a row at all, and nor does anyone the demo seed made up (a `sample_`
   * id: they can't sign in, and their addresses aren't real).
   */
  async function notify(
    spaceId: string,
    entries: {
      userId: string;
      kind: "reply" | "mention";
      postId: string;
      threadId: string;
      actorId: string;
    }[],
  ) {
    entries = entries.filter((entry) => !isSampleData(entry.userId));
    if (!entries.length) return;
    const level = await spaceLevels(spaceId, [
      ...new Set(entries.map((entry) => entry.userId)),
    ]);
    entries = entries.filter((entry) => {
      const { app, email } = level(entry.userId);
      return app !== "none" || email !== "none";
    });
    if (!entries.length) return;
    const at = now();
    const recent = await db
      .select({
        userId: communityNotifications.userId,
        actorId: communityNotifications.actorId,
      })
      .from(communityNotifications)
      .where(
        and(
          inArray(communityNotifications.actorId, [
            ...new Set(entries.map((entry) => entry.actorId)),
          ]),
          inArray(communityNotifications.userId, [
            ...new Set(entries.map((entry) => entry.userId)),
          ]),
          inArray(communityNotifications.kind, ["reply", "mention"]),
          gt(
            communityNotifications.createdAt,
            new Date(at.getTime() - communityNoticeGapMs),
          ),
        ),
      );
    const told = new Set(recent.map((row) => `${row.userId} ${row.actorId}`));
    const fresh = entries.filter((entry) => {
      const key = `${entry.userId} ${entry.actorId}`;
      if (told.has(key)) return false;
      told.add(key);
      return true;
    });
    if (!fresh.length) return;
    await db.insert(communityNotifications).values(
      fresh.map((entry) => ({
        id: crypto.randomUUID(),
        ...entry,
        actors: [entry.actorId],
        createdAt: at,
        updatedAt: at,
      })),
    );
  }

  /**
   * Who a body mentions that can read `space` (yourself included, so your
   * name shows, though it notifies no one). With `budget`, refuses before
   * anything is written when the people it would newly notify, on top of
   * the mention notifications this member caused in the last 10 minutes,
   * pass `communityLimits.mentionNotices`. An edit's mentions kept from
   * before don't count again.
   */
  async function mentionPlan(
    scope: CommunityScope,
    space: SpaceState,
    body: string,
    {
      postId = null,
      budget = true,
      actorId,
    }: {
      postId?: string | null;
      budget?: boolean;
      /** Whose post it is, when not the asker's (a moderator approving it). */
      actorId?: string;
    } = {},
  ) {
    const actor = { id: actorId ?? signedIn(scope).id };
    const wanted = communityMentions(body);
    if (!wanted.length) return [];
    const people = await peopleById(wanted);
    const readers: string[] = [];
    for (const id of people.keys())
      if (id === actor.id || (await readsSpace(scope, id, space)))
        readers.push(id);
    if (!budget || !readers.length) return readers;
    const kept = postId
      ? new Set(
          (
            await db
              .select({ userId: mentionsTable.userId })
              .from(mentionsTable)
              .where(eq(mentionsTable.postId, postId))
          ).map((row) => row.userId),
        )
      : new Set<string>();
    const fresh = readers.filter(
      (id) => id !== actor.id && !kept.has(id),
    ).length;
    if (!fresh) return readers;
    const [used] = await db
      .select({ count: count() })
      .from(communityNotifications)
      .where(
        and(
          eq(communityNotifications.actorId, actor.id),
          eq(communityNotifications.kind, "mention"),
          gt(
            communityNotifications.createdAt,
            new Date(now().getTime() - communityMentionWindowMs),
          ),
        ),
      );
    if (Number(used?.count ?? 0) + fresh > communityLimits.mentionNotices)
      throw fail(
        429,
        "You've mentioned a lot of people in the last few minutes. Post without the new mentions, or wait a few minutes.",
      );
    return readers;
  }

  /**
   * Keeps a post's or reply's mentions (from `mentionPlan`), so each person
   * is notified once per post or reply. Returns everyone it mentions who
   * can read the space, notified now or before.
   */
  async function recordMentions(
    actorId: string,
    post: PostRow,
    threadId: string,
    readers: string[],
  ) {
    const actor = { id: actorId };
    if (!readers.length) return new Set<string>();
    const added = await db
      .insert(mentionsTable)
      .values(
        readers.map((userId) => ({
          postId: post.id,
          userId,
          createdAt: now(),
        })),
      )
      .onConflictDoNothing()
      .returning({ userId: mentionsTable.userId });
    await notify(
      post.spaceId,
      added
        .filter(({ userId }) => userId !== actor.id)
        .map(({ userId }) => ({
          userId,
          kind: "mention" as const,
          postId: post.id,
          threadId,
          actorId: actor.id,
        })),
    );
    return new Set(readers);
  }

  /**
   * Tells people about a post or reply once it's live (at once, or when a
   * moderator approves it): those it mentions, the post's author and the
   * author of a quoted reply, and, for a new post, everyone who follows
   * the space ("all", in the app or by email). Followers who can no longer
   * read the space get a row that's never shown or sent: the bell and the
   * emails check who can read each time.
   */
  async function announce(
    scope: CommunityScope,
    space: SpaceState,
    post: PostRow,
    thread: PostRow,
    readers: string[],
  ) {
    const actorId = post.authorId;
    if (!actorId) return;
    const mentioned = await recordMentions(actorId, post, thread.id, readers);
    if (post.parentId) {
      const quoted = post.quoteId ? await findPost(post.quoteId) : null;
      // Once each, and not when the reply mentions them (that's its own).
      const told = new Set<string>([actorId, ...mentioned]);
      const replies: Parameters<typeof notify>[1] = [];
      for (const userId of [thread.authorId, quoted?.authorId]) {
        if (!userId || told.has(userId)) continue;
        told.add(userId);
        if (await readsSpace(scope, userId, space))
          replies.push({
            userId,
            kind: "reply",
            postId: post.id,
            threadId: thread.id,
            actorId,
          });
      }
      await notify(space.row.id, replies);
      return;
    }
    // A chat message tells those it mentions, not the space's followers:
    // a busy chat would ring every bell all day.
    if (isChat(space)) return;
    const at = now();
    const ss = communitySpaceSettings;
    await db.execute(sql`
      insert into ${communityNotifications}
        (id, user_id, kind, post_id, thread_id, actor_id, actors, created_at, updated_at)
      select gen_random_uuid()::text, ${ss.userId}, 'post', ${post.id}, ${post.id}, ${actorId}, jsonb_build_array(${actorId}::text), ${at}, ${at}
      from ${ss}
      where ${ss.spaceId} = ${space.row.id}
        and ${ss.userId} <> ${actorId}
        and not starts_with(${ss.userId}, ${sampleDataPrefix})
        and (${ss.app} = 'all' or ${ss.email} = 'all')
        and ${ss.userId} not in (select ${mentionsTable.userId} from ${mentionsTable} where ${mentionsTable.postId} = ${post.id})`);
  }

  /** What a moderator did, told to the post's author or its reporters. */
  async function tellOutcome(
    userIds: string | null | (string | null)[],
    post: PostRow,
    thread: PostRow,
    detail: CommunityOutcome,
    actorId: string,
  ) {
    const told = new Set(
      [userIds].flat().filter((id): id is string => !!id && id !== actorId),
    );
    if (!told.size) return;
    const at = now();
    await db.insert(communityNotifications).values(
      [...told].map((userId) => ({
        id: crypto.randomUUID(),
        userId,
        kind: "outcome",
        postId: post.id,
        threadId: thread.id,
        // Not named: a member hears that a moderator acted, not which one.
        actorId: null,
        actors: [],
        detail,
        createdAt: at,
        updatedAt: at,
      })),
    );
  }

  /**
   * What this person's bell shows: rows in a space they can still read,
   * about a post that's live (an outcome says what became of one that
   * isn't), and as their setting for the space allows: nothing from one
   * set to "none" but moderation outcomes, and new posts only from one set
   * to "all". Joined by `notifications` and `unreadCount`.
   */
  function bellRows(scope: CommunityScope, userId: string) {
    const n = communityNotifications;
    const thread = alias(communityPosts, "thread");
    const setting = alias(communitySpaceSettings, "space_setting");
    const where = and(
      eq(n.userId, userId),
      scope.openIds.length
        ? inArray(thread.spaceId, scope.openIds)
        : sql`false`,
      or(
        eq(n.kind, "outcome"),
        and(
          isNull(communityPosts.hiddenAt),
          isNull(communityPosts.deletedAt),
          isNull(communityPosts.heldAt),
          isNull(thread.hiddenAt),
          isNull(thread.deletedAt),
          isNull(thread.heldAt),
          sql`coalesce(${setting.app}, 'mentions') <> 'none'`,
          or(ne(n.kind, "post"), eq(setting.app, "all")),
        ),
      ),
    ) as SQL;
    return { thread, setting, where };
  }

  /**
   * Events' notices in the bell (part B): reminders, a waitlist place, a
   * cancellation or a new time, for published events in a space this
   * person can still read.
   */
  function eventBellWhere(scope: CommunityScope, userId: string) {
    return and(
      eq(communityEventNotices.userId, userId),
      scope.openIds.length
        ? inArray(communityEvents.spaceId, scope.openIds)
        : sql`false`,
      isNotNull(communityEvents.publishedAt),
    ) as SQL;
  }

  /**
   * PRD 124: a member's requests to join that were decided: the bell tells
   * them. Not the ones let in when approval came on: they never asked.
   */
  function joinBellWhere(userId: string, { unread = false } = {}) {
    const r = communityJoinRequests;
    return and(
      eq(r.userId, userId),
      eq(r.source, "asked"),
      inArray(r.status, ["approved", "declined"]),
      isNotNull(r.decidedAt),
      unread ? isNull(r.readAt) : undefined,
    ) as SQL;
  }

  async function eventBellUnread(scope: CommunityScope, userId: string) {
    const [row] = await db
      .select({ count: count() })
      .from(communityEventNotices)
      .innerJoin(
        communityEvents,
        eq(communityEvents.id, communityEventNotices.eventId),
      )
      .where(
        and(
          eventBellWhere(scope, userId),
          isNull(communityEventNotices.readAt),
        ),
      );
    return Number(row?.count ?? 0);
  }

  async function notifications(
    scope: CommunityScope,
  ): Promise<CommunityNotifications> {
    const me = signedIn(scope);
    const n = communityNotifications;
    const { thread, setting, where } = bellRows(scope, me.id);
    const [rows, [unread], { path }, eventRows, eventUnread, joinRows] =
      await Promise.all([
        db
          .select({ note: n, post: communityPosts, thread })
          .from(n)
          .innerJoin(communityPosts, eq(communityPosts.id, n.postId))
          .innerJoin(thread, eq(thread.id, n.threadId))
          .leftJoin(
            setting,
            and(
              eq(setting.userId, n.userId),
              eq(setting.spaceId, thread.spaceId),
            ),
          )
          .where(where)
          .orderBy(desc(n.updatedAt))
          .limit(communityLimits.notifications),
        db
          .select({ count: count() })
          .from(n)
          .innerJoin(communityPosts, eq(communityPosts.id, n.postId))
          .innerJoin(thread, eq(thread.id, n.threadId))
          .leftJoin(
            setting,
            and(
              eq(setting.userId, n.userId),
              eq(setting.spaceId, thread.spaceId),
            ),
          )
          .where(and(where, isNull(n.readAt))),
        settings(),
        db
          .select({ note: communityEventNotices, event: communityEvents })
          .from(communityEventNotices)
          .innerJoin(
            communityEvents,
            eq(communityEvents.id, communityEventNotices.eventId),
          )
          .where(eventBellWhere(scope, me.id))
          .orderBy(desc(communityEventNotices.createdAt))
          .limit(communityLimits.notifications),
        eventBellUnread(scope, me.id),
        db
          .select()
          .from(communityJoinRequests)
          .where(joinBellWhere(me.id))
          .orderBy(desc(communityJoinRequests.decidedAt))
          .limit(communityLimits.notifications),
      ]);
    const people = await peopleById(
      rows.flatMap((row) => row.note.actors.slice(0, 3)),
      scope,
      { levels: false },
    );
    const eventNotes = eventRows.map(
      ({ note, event }): CommunityNotification => ({
        id: note.id,
        kind: "event",
        detail: note.kind as CommunityEventNotice,
        space: (event.spaceId && scope.byId.get(event.spaceId)?.row.name) || "",
        actors: [],
        count: 1,
        title: event.title,
        excerpt: eventWhen(event.startsAt, event.timeZone),
        href: communityHref.event(path, event.id),
        read: !!note.readAt,
        at: note.createdAt.toISOString(),
      }),
    );
    const joinNotes = joinRows.map((row): CommunityNotification => {
      const space = row.spaceId ? scope.byId.get(row.spaceId) : undefined;
      const approved = row.status === "approved";
      return {
        id: row.id,
        kind: "join",
        detail: (approved ? "join_approved" : "join_declined") as JoinOutcome,
        space: space?.row.name ?? "",
        actors: [],
        count: 1,
        title: "",
        excerpt: "",
        // In: the space (or the community); not: where they'd ask again.
        href:
          space && approved
            ? communityHref.space(path, space.row.slug)
            : communityHref.home(path),
        read: !!row.readAt,
        at: (row.decidedAt ?? row.createdAt).toISOString(),
      };
    });
    const postNotes = rows.map(({ note, post, thread: top }) => {
      const space = scope.byId.get(top.spaceId);
      const detail = (note.detail ?? null) as CommunityOutcome | null;
      // Where a post that's no longer up was: its space.
      const gone =
        note.kind === "outcome" &&
        detail !== "approved" &&
        detail !== "report_dismissed";
      return {
        id: note.id,
        kind: note.kind as CommunityNotification["kind"],
        detail: note.kind === "outcome" ? detail : null,
        space: space?.row.name ?? "",
        actors: note.actors
          .slice(0, 3)
          .map((id) => people.get(id)?.name ?? "Former member"),
        count: Math.max(1, note.actors.length),
        title: titleOf(top),
        // A report's outcome doesn't repeat someone else's words.
        excerpt: detail?.startsWith("report_")
          ? ""
          : communityExcerpt(post.body, 140),
        href: gone
          ? communityHref.space(path, space?.row.slug ?? "")
          : communityHref.post(
              path,
              space?.row.slug ?? "",
              top.id,
              post.id === top.id ? undefined : post.id,
            ),
        read: !!note.readAt,
        at: note.updatedAt.toISOString(),
      };
    });
    return {
      // Newest first across both, as many as the bell holds.
      notifications: [...postNotes, ...eventNotes, ...joinNotes]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, communityLimits.notifications),
      unread:
        Number(unread?.count ?? 0) +
        eventUnread +
        joinRows.filter((row) => !row.readAt).length,
      settings: communityHref.settings(path),
    };
  }

  /** The bell's number alone, polled: the same rows `notifications` shows. */
  async function unreadCount(scope: CommunityScope) {
    const me = signedIn(scope);
    const joinsUnread = db
      .select({ count: count() })
      .from(communityJoinRequests)
      .where(joinBellWhere(me.id, { unread: true }))
      .then(([row]) => Number(row?.count ?? 0));
    // Someone not in yet still hears how their request went; they have no
    // conversations, since only members message.
    if (!scope.openIds.length) {
      const joins = await joinsUnread;
      return joins
        ? {
            unread: joins,
            active: true,
            path: (await settings()).path,
            messages: 0,
          }
        : { unread: 0, active: false, messages: 0 };
    }
    const n = communityNotifications;
    const { thread, setting, where } = bellRows(scope, me.id);
    const [[row], events, { path }, joins, messages] = await Promise.all([
      db
        .select({ count: count() })
        .from(n)
        .innerJoin(communityPosts, eq(communityPosts.id, n.postId))
        .innerJoin(thread, eq(thread.id, n.threadId))
        .leftJoin(
          setting,
          and(
            eq(setting.userId, n.userId),
            eq(setting.spaceId, thread.spaceId),
          ),
        )
        .where(and(where, isNull(n.readAt))),
      eventBellUnread(scope, me.id),
      settings(),
      joinsUnread,
      // Direct messages (PRD 118, part A).
      unreadMessages(db, me.id),
    ]);
    return {
      unread: Number(row?.count ?? 0) + events + joins,
      active: true,
      path,
      messages,
    };
  }

  async function readNotifications(scope: CommunityScope, ids?: string[]) {
    const me = signedIn(scope);
    const at = now();
    await Promise.all([
      db
        .update(communityNotifications)
        .set({ readAt: at })
        .where(
          and(
            eq(communityNotifications.userId, me.id),
            isNull(communityNotifications.readAt),
            ids ? inArray(communityNotifications.id, ids) : undefined,
          ),
        ),
      db
        .update(communityEventNotices)
        .set({ readAt: at })
        .where(
          and(
            eq(communityEventNotices.userId, me.id),
            isNull(communityEventNotices.readAt),
            ids ? inArray(communityEventNotices.id, ids) : undefined,
          ),
        ),
      db
        .update(communityJoinRequests)
        .set({ readAt: at })
        .where(
          and(
            joinBellWhere(me.id, { unread: true }),
            ids ? inArray(communityJoinRequests.id, ids) : undefined,
          ),
        ),
    ]);
  }

  return {
    notify,
    mentionPlan,
    recordMentions,
    announce,
    tellOutcome,
    notifications,
    unreadCount,
    readNotifications,
  };
}

export type CommunityNotificationsService = ReturnType<
  typeof createCommunityNotifications
>;
