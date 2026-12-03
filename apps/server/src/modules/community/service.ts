/*
 * The community (PRD 102, part A1): spaces and who can read them, posts and
 * their replies, reactions, mentions, unread markers, the bell and the
 * moderators. Every read starts from a `Scope`: the spaces this person can
 * read (PRD 94's rules, a course's enrolment, or being its moderator), so a
 * locked space's posts never reach the feed, a thread, search or the bell.
 * Nothing is ever deleted here: posts and replies are soft-deleted and a
 * moderator can restore them for 30 days.
 */
import {
  type AccessViewer,
  type AdminCommunity,
  type AdminSpace,
  type CommunityAuthor,
  type CommunityFeed,
  type CommunityHistory,
  type CommunityLayout,
  type CommunityLink,
  type CommunityModerator,
  type CommunityNotification,
  type CommunityNotifications,
  type CommunityOverview,
  type CommunityPost,
  type CommunityPostEdit,
  type CommunityPostInput,
  type CommunityReactors,
  type CommunityReply,
  type CommunityReplyInput,
  type CommunitySearch,
  type CommunitySettings,
  type CommunityThread,
  type CommunityView,
  communityAddress,
  communityEditWindowMs,
  communityExcerpt,
  communityHref,
  communityLimits,
  communityMentions,
  communityMentionWindowMs,
  communityNoticeGapMs,
  communityPageSlug,
  communityRestoreDays,
  communitySettingsSchema,
  communityVisitGapMs,
  defaultCommunitySettings,
  everyoneViewer,
  isReadOnly,
  opensCourse,
  pageHasAddress,
  type ReactionKey,
  reactionKeys,
  readCourseAccess,
  readSpaceAccess,
  type SpaceAccess,
  type SpaceCourse,
  type SpaceInput,
  spaceAccessSentence,
  spaceInputSchema,
  spaceLockText,
  spaceOpens,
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
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { viewerOf } from "../courses/service.js";
import type { Profiles } from "../members/profiles.js";
import { createLinkPreviewer, type LinkPreviewer } from "./link-preview.js";

const {
  communitySettings,
  communityGroups,
  communitySpaces,
  communityPosts,
  communityPostVersions,
  communityReactions,
  communityMentions: mentionsTable,
  communityModerators,
  communityReads,
  communityVisits,
  communityNotifications,
  courses,
  pages,
  user: users,
} = schema;

type SpaceRow = typeof communitySpaces.$inferSelect;
type PostRow = typeof communityPosts.$inferSelect;
type ModeratorRow = typeof communityModerators.$inferSelect;

/** An account as the community shows it, with its profile's page. */
type Person = typeof schema.user.$inferSelect & { path?: string | null };

/** Who's asking: their account (null when signed out). */
export type CommunityPerson = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type SpaceState = {
  row: SpaceRow;
  access: SpaceAccess | null;
  courseTitle: string | null;
  open: boolean;
  moderator: boolean;
  canPost: boolean;
};

type CourseRow = { id: string; title: string; access: unknown };

/** What one person can read and do, worked out once per request. */
export type CommunityScope = {
  person: CommunityPerson | null;
  viewer: AccessViewer;
  readOnly: boolean;
  spaces: SpaceState[];
  byId: Map<string, SpaceState>;
  bySlug: Map<string, SpaceState>;
  openIds: string[];
  moderators: ModeratorRow[];
  courses: Map<string, CourseRow>;
};

/**
 * A moderation action someone may not take here: the routes record it in
 * the audit log and answer `status`. That's 403, or 404 for a post in a
 * space they can't read (or removed where they don't moderate), so its
 * existence still doesn't leak.
 */
export class CommunityRefusal extends Error {
  constructor(
    message: string,
    readonly details: { postId: string; spaceId: string; action: string },
    readonly status: 403 | 404 = 403,
  ) {
    super(message);
  }
}

const fail = (
  status: 400 | 401 | 403 | 404 | 409 | 410 | 429,
  message: string,
) => new HTTPException(status, { message });
const notFoundMessage = "That post isn't here any more";
const notFound = () => fail(404, notFoundMessage);
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
const restoreMs = communityRestoreDays * 24 * 60 * 60_000;
const settingsId = "community";
const settingsTtl = 10_000;
const firstImage = (markdown: string) =>
  /!\[[^\]]*\]\(\s*<?([^)\s>]+)/.exec(markdown)?.[1] ?? null;
const removedNow = (post: PostRow) => !!post.hiddenAt || !!post.deletedAt;
const visibleSql = and(
  isNull(communityPosts.hiddenAt),
  isNull(communityPosts.deletedAt),
) as SQL;

export type CommunityModerationAction =
  | "hide"
  | "unhide"
  | "delete"
  | "restore"
  | "pin"
  | "unpin"
  | "close"
  | "reopen";

/** A search's hits, each with the matched post's or reply's author. */
export type CommunitySearchFound = Omit<CommunitySearch, "hits"> & {
  hits: (CommunitySearch["hits"][number] & { authorId: string | null })[];
};

export function createCommunity(
  db: Database,
  {
    preview = createLinkPreviewer(),
    now = () => new Date(),
    profiles,
  }: {
    preview?: LinkPreviewer;
    now?: () => Date;
    // Member profiles (PRD 101, part A2): how each author shows.
    profiles?: Pick<Profiles, "cards">;
  } = {},
) {
  /* Settings ------------------------------------------------------------ */

  let settingsCache: { at: number; read: Promise<CommunitySettings> } | null =
    null;
  function settings({ fresh = false } = {}): Promise<CommunitySettings> {
    if (!fresh && settingsCache && Date.now() - settingsCache.at < settingsTtl)
      return settingsCache.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({ path: communitySettings.path })
        .from(communitySettings)
        .where(eq(communitySettings.id, settingsId))
        .then(
          ([row]) =>
            communitySettingsSchema.safeParse(row ?? {}).data ??
            defaultCommunitySettings,
        ),
    };
    settingsCache = entry;
    entry.read.catch(() => {
      if (settingsCache === entry) settingsCache = null;
    });
    return entry.read;
  }

  /* Who can read what ---------------------------------------------------- */

  function courseFor(
    access: SpaceAccess | null,
    viewer: AccessViewer,
    known: Map<string, CourseRow>,
  ): SpaceCourse | null {
    if (!access || !("course" in access)) return null;
    const row = known.get(access.course);
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      opens: opensCourse(
        { id: row.id, access: readCourseAccess(row.access) },
        viewer,
      ),
    };
  }

  const moderatesIn = (
    moderators: readonly ModeratorRow[],
    userId: string,
    spaceId: string,
  ) =>
    moderators.some(
      (row) =>
        row.userId === userId &&
        (row.spaceId === null || row.spaceId === spaceId),
    );

  async function scopeFor(
    person: CommunityPerson | null,
  ): Promise<CommunityScope> {
    const [found, spaceRows, moderators, groups] = await Promise.all([
      person ? viewerOf(db, person.id) : null,
      db
        .select()
        .from(communitySpaces)
        .orderBy(asc(communitySpaces.position), asc(communitySpaces.name)),
      db.select().from(communityModerators),
      db
        .select({ id: communityGroups.id, position: communityGroups.position })
        .from(communityGroups),
    ]);
    const viewer = found?.viewer ?? everyoneViewer;
    const readOnly = isReadOnly(person?.role);
    const courseIds = [
      ...new Set(
        spaceRows.flatMap((row) => {
          const access = readSpaceAccess(row.access);
          return access && "course" in access ? [access.course] : [];
        }),
      ),
    ];
    const courseRows = courseIds.length
      ? await db
          .select({
            id: courses.id,
            title: courses.title,
            access: courses.access,
          })
          .from(courses)
          .where(inArray(courses.id, courseIds))
      : [];
    const known = new Map(courseRows.map((row) => [row.id, row]));
    // Spaces in the order Admin → Community sets: by group, then position.
    const groupOrder = new Map(groups.map((g) => [g.id, g.position]));
    const ordered = [...spaceRows].sort(
      (a, b) =>
        (a.groupId ? (groupOrder.get(a.groupId) ?? 0) + 1 : 0) -
          (b.groupId ? (groupOrder.get(b.groupId) ?? 0) + 1 : 0) ||
        a.position - b.position,
    );
    const spaces = ordered.map((row): SpaceState => {
      const access = readSpaceAccess(row.access);
      const moderator =
        !!person &&
        (viewer.staff || moderatesIn(moderators, person.id, row.id));
      const course = courseFor(access, viewer, known);
      const open = spaceOpens(access, viewer, { moderator, course });
      return {
        row,
        access,
        courseTitle:
          access && "course" in access
            ? (known.get(access.course)?.title ?? null)
            : null,
        open,
        moderator,
        canPost:
          open &&
          !!person &&
          !readOnly &&
          (row.type !== "announcements" || moderator),
      };
    });
    return {
      person,
      viewer,
      readOnly,
      spaces,
      byId: new Map(spaces.map((space) => [space.row.id, space])),
      bySlug: new Map(spaces.map((space) => [space.row.slug, space])),
      openIds: spaces
        .filter((space) => space.open)
        .map((space) => space.row.id),
      moderators,
      courses: known,
    };
  }

  /** Whether someone else can read a space now: for whom to notify. */
  async function readsSpace(
    scope: CommunityScope,
    userId: string,
    space: SpaceState,
  ) {
    const found = await viewerOf(db, userId);
    if (!found) return false;
    const moderator =
      found.viewer.staff || moderatesIn(scope.moderators, userId, space.row.id);
    return spaceOpens(space.access, found.viewer, {
      moderator,
      course: courseFor(space.access, found.viewer, scope.courses),
    });
  }

  function signedIn(scope: CommunityScope): CommunityPerson {
    if (!scope.person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return scope.person;
  }

  function openSpace(scope: CommunityScope, slug: string): SpaceState {
    const space = scope.bySlug.get(slug);
    if (!space) throw fail(404, "There's no space at that address");
    if (!space.open)
      throw fail(
        scope.person ? 403 : 401,
        spaceLockText(space.access, {
          signedIn: !!scope.person,
          courseTitle: space.courseTitle,
        }),
      );
    return space;
  }

  async function findPost(id: string) {
    const [row] = await db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.id, id));
    return row ?? null;
  }

  /** Deleted more than 30 days ago: gone for moderators too. */
  const goneForGood = (post: PostRow) =>
    !!post.deletedAt && now().getTime() - post.deletedAt.getTime() > restoreMs;

  /**
   * A post or reply, its thread and the thread's space: a reply is always
   * judged by its thread's space, whatever its own row says.
   */
  async function located(id: string) {
    const post = await findPost(id);
    if (!post) return null;
    const thread = post.parentId ? await findPost(post.parentId) : post;
    return thread ? { post, thread } : null;
  }

  /**
   * A post or reply this person can see, with its space and thread: one in
   * a space they can't read, removed (unless they moderate there) or
   * deleted more than 30 days ago is not found.
   */
  async function seenPost(scope: CommunityScope, id: string) {
    const found = await located(id);
    if (!found) throw notFound();
    const { post, thread } = found;
    const space = scope.byId.get(thread.spaceId);
    if (!space?.open || goneForGood(post) || goneForGood(thread))
      throw notFound();
    if ((removedNow(post) || removedNow(thread)) && !space.moderator)
      throw notFound();
    return { post, thread, space };
  }

  /** Whether this person moderates anywhere: a refusal is then audited. */
  function moderatesSomewhere(scope: CommunityScope) {
    const me = scope.person;
    return (
      !!me &&
      (scope.viewer.staff ||
        scope.moderators.some((row) => row.userId === me.id))
    );
  }

  /**
   * Not found, for a moderation action on a post this person can't see.
   * Someone who moderates anywhere is refused on the record (and still
   * answered 404); anyone else just isn't told it exists.
   */
  function unseen(
    scope: CommunityScope,
    details: { postId: string; spaceId: string; action: string },
  ) {
    return moderatesSomewhere(scope)
      ? new CommunityRefusal(notFoundMessage, details, 404)
      : notFound();
  }

  /* Cards and threads ---------------------------------------------------- */

  /**
   * The accounts behind these ids. Shown to `scope`'s viewer, a member with
   * a profile shows by its name and photo, with a link to its page, as
   * the profile allows them (PRD 101, part A2).
   */
  async function peopleById(
    ids: readonly (string | null)[],
    scope?: CommunityScope,
  ) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, Person>();
    const [rows, cards] = await Promise.all([
      db.select().from(users).where(inArray(users.id, wanted)),
      scope && profiles
        ? profiles.cards(
            wanted,
            scope.person
              ? { id: scope.person.id, role: scope.person.role }
              : null,
          )
        : undefined,
    ]);
    return new Map(
      rows.map((row): [string, Person] => {
        const card = cards?.get(row.id);
        return [
          row.id,
          card
            ? { ...row, name: card.name, image: card.avatar, path: card.path }
            : row,
        ];
      }),
    );
  }

  function authorOf(
    scope: CommunityScope,
    person: Person | undefined,
    spaceId: string,
  ): CommunityAuthor {
    if (!person)
      return {
        id: null,
        name: "Former member",
        image: null,
        role: "member",
        path: null,
      };
    return {
      id: person.id,
      name: person.name,
      image: person.image,
      path: person.path ?? null,
      role:
        person.role === "admin"
          ? "admin"
          : moderatesIn(scope.moderators, person.id, spaceId)
            ? "moderator"
            : "member",
    };
  }

  function removedOf(post: PostRow) {
    if (post.deletedAt)
      return {
        kind: "deleted" as const,
        at: post.deletedAt.toISOString(),
        restoreUntil: new Date(
          post.deletedAt.getTime() + restoreMs,
        ).toISOString(),
      };
    if (post.hiddenAt)
      return {
        kind: "hidden" as const,
        at: post.hiddenAt.toISOString(),
        restoreUntil: null,
      };
    return null;
  }

  async function reactionsOf(scope: CommunityScope, ids: string[]) {
    const out = new Map<string, CommunityPost["reactions"]>();
    if (!ids.length) return out;
    const me = scope.person?.id ?? "";
    const rows = await db
      .select({
        postId: communityReactions.postId,
        reaction: communityReactions.reaction,
        count: count(),
        mine: sql<boolean>`coalesce(bool_or(${communityReactions.userId} = ${me}), false)`,
      })
      .from(communityReactions)
      .where(inArray(communityReactions.postId, ids))
      .groupBy(communityReactions.postId, communityReactions.reaction);
    for (const id of ids) {
      const mine = rows.filter((row) => row.postId === id);
      out.set(
        id,
        reactionKeys.flatMap((key) => {
          const row = mine.find((each) => each.reaction === key);
          return row
            ? [{ key, count: Number(row.count), mine: Boolean(row.mine) }]
            : [];
        }),
      );
    }
    return out;
  }

  async function visitOf(userId: string | undefined) {
    if (!userId) return null;
    const [row] = await db
      .select()
      .from(communityVisits)
      .where(eq(communityVisits.userId, userId));
    return row ?? null;
  }

  async function readsOf(userId: string | undefined, ids: string[]) {
    if (!userId || !ids.length) return new Map<string, Date>();
    const rows = await db
      .select({ postId: communityReads.postId, readAt: communityReads.readAt })
      .from(communityReads)
      .where(
        and(
          eq(communityReads.userId, userId),
          inArray(communityReads.postId, ids),
        ),
      );
    return new Map(rows.map((row) => [row.postId, row.readAt]));
  }

  /** Cards for top-level posts, with real counts and the viewer's unread. */
  async function cardsOf(
    scope: CommunityScope,
    rows: PostRow[],
  ): Promise<CommunityPost[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const me = scope.person?.id;
    const [people, replies, reactions, reads, visit] = await Promise.all([
      peopleById(
        rows.map((row) => row.authorId),
        scope,
      ),
      db
        .select({ parentId: communityPosts.parentId, count: count() })
        .from(communityPosts)
        .where(and(inArray(communityPosts.parentId, ids), visibleSql))
        .groupBy(communityPosts.parentId),
      reactionsOf(scope, ids),
      readsOf(me, ids),
      visitOf(me),
    ]);
    const baseline = visit?.firstAt ?? null;
    return rows.map((row) => {
      const space = scope.byId.get(row.spaceId);
      const readAt = reads.get(row.id) ?? baseline;
      return {
        id: row.id,
        space: {
          id: row.spaceId,
          slug: space?.row.slug ?? "",
          name: space?.row.name ?? "",
          emoji: space?.row.emoji ?? "",
        },
        author: authorOf(
          scope,
          row.authorId ? people.get(row.authorId) : undefined,
          row.spaceId,
        ),
        title: row.title,
        excerpt: communityExcerpt(row.body),
        image: firstImage(row.body),
        question: row.question,
        answered: !!row.answerId,
        pinned: !!row.pinnedAt,
        closed: !!row.closedAt,
        createdAt: row.createdAt.toISOString(),
        activityAt: row.activityAt.toISOString(),
        replies: Number(
          replies.find((each) => each.parentId === row.id)?.count ?? 0,
        ),
        reactions: reactions.get(row.id) ?? [],
        unread: !!me && !!readAt && row.activityAt > readAt,
        fresh:
          !!me &&
          !!visit?.previousAt &&
          row.authorId !== me &&
          row.createdAt > visit.previousAt,
        removed: scope.byId.get(row.spaceId)?.moderator ? removedOf(row) : null,
      };
    });
  }

  /** Posts a moderator still sees: live, hidden, or deleted within 30 days. */
  const moderatorSees = (at: Date) =>
    or(
      isNull(communityPosts.deletedAt),
      gt(communityPosts.deletedAt, new Date(at.getTime() - restoreMs)),
    ) as SQL;

  function cursorOf(post: PostRow) {
    return `${post.activityAt.toISOString()}|${post.id}`;
  }
  function afterCursor(cursor: string | undefined): SQL | undefined {
    if (!cursor) return undefined;
    const [at, id] = cursor.split("|");
    const when = at ? new Date(at) : null;
    if (!when || Number.isNaN(when.getTime()) || !id)
      throw fail(400, "That page of posts can't be found. Reload the page.");
    return or(
      lt(communityPosts.activityAt, when),
      and(eq(communityPosts.activityAt, when), lt(communityPosts.id, id)),
    );
  }

  /**
   * The current names of the people these posts mention: only those kept
   * as mentions (who could read the space when mentioned), so typing an
   * account's id into a link never reveals whose it is.
   */
  async function namesIn(postIds: string[]) {
    if (!postIds.length) return {};
    const rows = await db
      .selectDistinct({ id: users.id, name: users.name })
      .from(mentionsTable)
      .innerJoin(users, eq(users.id, mentionsTable.userId))
      .where(inArray(mentionsTable.postId, postIds));
    return Object.fromEntries(rows.map((row) => [row.id, row.name]));
  }

  /* Notifications -------------------------------------------------------- */

  /**
   * Replies and mentions for the bell. Someone a member told about a reply
   * or mention in the last minute isn't told again by them: the post is
   * there, unread, and A2's emails send these same rows.
   */
  async function notify(
    entries: {
      userId: string;
      kind: "reply" | "mention";
      postId: string;
      threadId: string;
      actorId: string;
    }[],
  ) {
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
    }: { postId?: string | null; budget?: boolean } = {},
  ) {
    const actor = signedIn(scope);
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
    scope: CommunityScope,
    post: PostRow,
    threadId: string,
    readers: string[],
  ) {
    const actor = signedIn(scope);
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

  async function markRead(userId: string, postId: string) {
    const at = now();
    await db
      .insert(communityReads)
      .values({ userId, postId, readAt: at })
      .onConflictDoUpdate({
        target: [communityReads.userId, communityReads.postId],
        set: { readAt: at },
      });
  }

  /** A thread's name in a notification: its title, or how it starts. */
  function titleOf(thread: PostRow) {
    return thread.title || communityExcerpt(thread.body, 80);
  }

  return {
    settings,
    scopeFor,

    /** What a community address shows, for the site's pages API. */
    async pageAt(path: string): Promise<{
      slug: string;
      path: string;
      community: { path: string; at: CommunityView };
    } | null> {
      const { path: base } = await settings();
      const at = communityAddress(base, path);
      if (!at) return null;
      const clean = path.replace(/[?#].*$/, "").replace(/\/+$/, "") || "/";
      return {
        slug: communityPageSlug,
        path: clean,
        community: { path: base, at },
      };
    },

    /* Reading ------------------------------------------------------------ */

    async overview(scope: CommunityScope): Promise<CommunityOverview> {
      const me = scope.person?.id;
      const [{ path }, groups, visit] = await Promise.all([
        settings(),
        db
          .select({ id: communityGroups.id, name: communityGroups.name })
          .from(communityGroups)
          .orderBy(asc(communityGroups.position), asc(communityGroups.name)),
        visitOf(me),
      ]);
      const unread = new Map<string, number>();
      let freshCount = 0;
      if (me && visit && scope.openIds.length) {
        const rows = await db
          .select({ spaceId: communityPosts.spaceId, count: count() })
          .from(communityPosts)
          .leftJoin(
            communityReads,
            and(
              eq(communityReads.postId, communityPosts.id),
              eq(communityReads.userId, me),
            ),
          )
          .where(
            and(
              isNull(communityPosts.parentId),
              inArray(communityPosts.spaceId, scope.openIds),
              visibleSql,
              sql`${communityPosts.activityAt} > coalesce(${communityReads.readAt}, ${visit.firstAt})`,
            ),
          )
          .groupBy(communityPosts.spaceId);
        for (const row of rows) unread.set(row.spaceId, Number(row.count));
        if (visit.previousAt) {
          const [fresh] = await db
            .select({ count: count() })
            .from(communityPosts)
            .where(
              and(
                isNull(communityPosts.parentId),
                inArray(communityPosts.spaceId, scope.openIds),
                visibleSql,
                gt(communityPosts.createdAt, visit.previousAt),
                or(
                  isNull(communityPosts.authorId),
                  ne(communityPosts.authorId, me),
                ),
              ),
            );
          freshCount = Number(fresh?.count ?? 0);
        }
      }
      return {
        path,
        signedIn: !!scope.person,
        readOnly: scope.readOnly,
        groups,
        spaces: scope.spaces.map((space) => ({
          id: space.row.id,
          slug: space.row.slug,
          name: space.row.name,
          emoji: space.row.emoji,
          description: space.row.description,
          type: space.row.type as AdminSpace["type"],
          groupId: space.row.groupId,
          open: space.open,
          lock: space.open
            ? null
            : spaceLockText(space.access, {
                signedIn: !!scope.person,
                courseTitle: space.courseTitle,
              }),
          canPost: space.canPost,
          moderator: space.moderator,
          unread: unread.get(space.row.id) ?? 0,
        })),
        freshCount,
        lastVisitAt: iso(visit?.previousAt),
      };
    },

    async feed(
      scope: CommunityScope,
      query: { space?: string; cursor?: string },
    ): Promise<CommunityFeed> {
      const space = query.space ? openSpace(scope, query.space) : null;
      const ids = space ? [space.row.id] : scope.openIds;
      if (!ids.length) return { posts: [], pinned: [], next: null };
      const at = now();
      const shows = space?.moderator ? moderatorSees(at) : visibleSql;
      const base = and(
        isNull(communityPosts.parentId),
        inArray(communityPosts.spaceId, ids),
        shows,
      );
      const [rows, pinnedRows] = await Promise.all([
        db
          .select()
          .from(communityPosts)
          .where(
            and(
              base,
              space ? isNull(communityPosts.pinnedAt) : undefined,
              afterCursor(query.cursor),
            ),
          )
          .orderBy(desc(communityPosts.activityAt), desc(communityPosts.id))
          .limit(communityLimits.page + 1),
        space && !query.cursor
          ? db
              .select()
              .from(communityPosts)
              .where(and(base, isNotNull(communityPosts.pinnedAt)))
              .orderBy(desc(communityPosts.pinnedAt))
          : [],
      ]);
      const page = rows.slice(0, communityLimits.page);
      const last = page.at(-1);
      const [posts, pinned] = await Promise.all([
        cardsOf(scope, page),
        cardsOf(scope, pinnedRows),
      ]);
      return {
        posts,
        pinned,
        next:
          rows.length > communityLimits.page && last ? cursorOf(last) : null,
      };
    },

    async thread(
      scope: CommunityScope,
      postId: string,
    ): Promise<CommunityThread> {
      const { post, space } = await seenPost(scope, postId);
      if (post.parentId) throw notFound();
      const me = scope.person;
      const at = now();
      const replyRows = await db
        .select()
        .from(communityPosts)
        .where(
          and(
            eq(communityPosts.parentId, post.id),
            space.moderator ? moderatorSees(at) : visibleSql,
          ),
        )
        .orderBy(asc(communityPosts.createdAt), asc(communityPosts.id))
        .limit(communityLimits.replies);
      const [[card], people, reactions, reads, names] = await Promise.all([
        cardsOf(scope, [post]),
        peopleById(
          replyRows.map((row) => row.authorId),
          scope,
        ),
        reactionsOf(
          scope,
          replyRows.map((row) => row.id),
        ),
        readsOf(me?.id, [post.id]),
        namesIn([post.id, ...replyRows.map((row) => row.id)]),
      ]);
      if (!card) throw notFound();
      const readAt = reads.get(post.id) ?? null;
      const writable = !!me && !scope.readOnly;
      const mine = (row: PostRow) => !!me && row.authorId === me.id;
      const closed = !!post.closedAt;
      const canReply = writable && space.open && (!closed || space.moderator);
      const byId = new Map(replyRows.map((row) => [row.id, row]));
      const replies = replyRows.map((row): CommunityReply => {
        const quoted = row.quoteId ? byId.get(row.quoteId) : undefined;
        const quotedAuthor = quoted?.authorId
          ? people.get(quoted.authorId)
          : undefined;
        return {
          id: row.id,
          author: authorOf(
            scope,
            row.authorId ? people.get(row.authorId) : undefined,
            space.row.id,
          ),
          body: row.body,
          quote: row.quoteId
            ? quoted && (!removedNow(quoted) || space.moderator)
              ? {
                  id: quoted.id,
                  author: quotedAuthor?.name ?? "Former member",
                  excerpt: communityExcerpt(quoted.body, 160),
                }
              : {
                  id: row.quoteId,
                  author: "",
                  excerpt: "The reply this quoted was removed.",
                }
            : null,
          createdAt: row.createdAt.toISOString(),
          editedAt: iso(row.editedAt),
          reactions: reactions.get(row.id) ?? [],
          answer: post.answerId === row.id,
          unread:
            !!me &&
            !!readAt &&
            row.authorId !== me.id &&
            row.createdAt > readAt,
          can: {
            edit: writable && mine(row) && !removedNow(row),
            delete:
              writable && (mine(row) || space.moderator) && !row.deletedAt,
            moderate: writable && space.moderator,
          },
          removed: space.moderator ? removedOf(row) : null,
        };
      });
      return {
        post: {
          ...card,
          body: post.body,
          link: (post.link as CommunityLink | null) ?? null,
          editedAt: iso(post.editedAt),
          answerId: post.answerId,
          can: {
            edit: writable && mine(post) && !removedNow(post),
            delete:
              writable && (mine(post) || space.moderator) && !post.deletedAt,
            moderate: writable && space.moderator,
            reply: canReply,
            answer:
              writable && post.question && (mine(post) || space.moderator),
          },
        },
        replies,
        names,
        replyNote: canReply
          ? null
          : !me
            ? "Sign in to reply."
            : scope.readOnly
              ? "This account can read the community but not post in it."
              : closed
                ? "This post is closed to new replies."
                : "You can't reply here.",
      };
    },

    /**
     * Posts and replies matching the words. Each hit carries the matched
     * row's author id, for the demo's masking (`communityView`), which
     * drops it before the hit leaves.
     */
    async search(
      scope: CommunityScope,
      q: string,
    ): Promise<CommunitySearchFound> {
      const words = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(
        0,
        8,
      );
      if (!words.length || !scope.openIds.length)
        return { hits: [], more: false };
      const query = words.map((word) => `${word}:*`).join(" & ");
      const thread = alias(communityPosts, "thread");
      const vector = sql`to_tsvector('simple', ${communityPosts.title} || ' ' || ${communityPosts.body})`;
      const tsquery = sql`to_tsquery('simple', ${query})`;
      const rows = await db
        .select({
          post: communityPosts,
          threadTitle: thread.title,
          threadBody: thread.body,
          threadSpaceId: thread.spaceId,
        })
        .from(communityPosts)
        .leftJoin(thread, eq(thread.id, communityPosts.parentId))
        .where(
          and(
            sql`${vector} @@ ${tsquery}`,
            visibleSql,
            // A reply counts where its thread is, whatever its own row says.
            or(
              and(
                isNull(communityPosts.parentId),
                inArray(communityPosts.spaceId, scope.openIds),
              ),
              and(
                isNotNull(communityPosts.parentId),
                inArray(thread.spaceId, scope.openIds),
                isNull(thread.hiddenAt),
                isNull(thread.deletedAt),
              ),
            ),
          ),
        )
        .orderBy(
          desc(sql`ts_rank(${vector}, ${tsquery})`),
          desc(communityPosts.createdAt),
        )
        .limit(communityLimits.searchResults + 1);
      const shown = rows.slice(0, communityLimits.searchResults);
      const people = await peopleById(
        shown.map((row) => row.post.authorId),
        scope,
      );
      return {
        hits: shown.map(({ post, threadTitle, threadBody, threadSpaceId }) => {
          const spaceId = threadSpaceId ?? post.spaceId;
          const space = scope.byId.get(spaceId);
          return {
            postId: post.parentId ?? post.id,
            replyId: post.parentId ? post.id : null,
            space: {
              id: spaceId,
              slug: space?.row.slug ?? "",
              name: space?.row.name ?? "",
              emoji: space?.row.emoji ?? "",
            },
            title: post.parentId
              ? threadTitle || communityExcerpt(threadBody ?? "", 80)
              : post.title || communityExcerpt(post.body, 80),
            excerpt: communityExcerpt(post.body, 200),
            author:
              (post.authorId ? people.get(post.authorId)?.name : undefined) ??
              "Former member",
            authorId: post.authorId,
            createdAt: post.createdAt.toISOString(),
          };
        }),
        more: rows.length > communityLimits.searchResults,
      };
    },

    async reactors(
      scope: CommunityScope,
      postId: string,
    ): Promise<CommunityReactors> {
      await seenPost(scope, postId);
      const rows = await db
        .select({
          reaction: communityReactions.reaction,
          id: users.id,
          name: users.name,
        })
        .from(communityReactions)
        .innerJoin(users, eq(users.id, communityReactions.userId))
        .where(eq(communityReactions.postId, postId))
        .orderBy(asc(communityReactions.createdAt));
      return {
        reactions: reactionKeys.flatMap((key) => {
          const people = rows.filter((row) => row.reaction === key);
          return people.length
            ? [
                {
                  key,
                  count: people.length,
                  people: people
                    .slice(0, communityLimits.reactors)
                    .map(({ id, name }) => ({ id, name })),
                },
              ]
            : [];
        }),
      };
    },

    async history(
      scope: CommunityScope,
      postId: string,
    ): Promise<CommunityHistory> {
      const me = signedIn(scope);
      const { post, space } = await seenPost(scope, postId);
      if (post.authorId !== me.id && !space.moderator)
        throw fail(403, "Only its author and moderators can see its history");
      const versions = await db
        .select()
        .from(communityPostVersions)
        .where(eq(communityPostVersions.postId, postId))
        .orderBy(desc(communityPostVersions.replacedAt));
      return {
        versions: versions.map((row) => ({
          id: row.id,
          title: row.title,
          body: row.body,
          replacedAt: row.replacedAt.toISOString(),
        })),
        current: { title: post.title, body: post.body },
      };
    },

    /** People to @mention in a space: those who've taken part, and the team. */
    async mentionable(scope: CommunityScope, slug: string, q: string) {
      const me = signedIn(scope);
      const space = openSpace(scope, slug);
      const term = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const rows = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(
          and(
            ne(users.id, me.id),
            or(ilike(users.name, term), ilike(users.name, `% ${term}`)),
            or(
              eq(users.role, "admin"),
              sql`exists (select 1 from ${communityPosts} where ${communityPosts.authorId} = ${users.id} and ${communityPosts.deletedAt} is null)`,
              sql`exists (select 1 from ${communityModerators} where ${communityModerators.userId} = ${users.id})`,
            ),
          ),
        )
        .orderBy(asc(users.name))
        .limit(20);
      const people: { id: string; name: string }[] = [];
      for (const row of rows) {
        if (people.length >= 8) break;
        if (await readsSpace(scope, row.id, space)) people.push(row);
      }
      return { people };
    },

    /* Writing ------------------------------------------------------------ */

    async createPost(
      scope: CommunityScope,
      slug: string,
      input: Required<Omit<CommunityPostInput, "link">> & {
        link: string | null;
      },
    ) {
      const me = signedIn(scope);
      const space = openSpace(scope, slug);
      if (!space.canPost)
        throw fail(
          403,
          space.row.type === "announcements"
            ? "Only moderators and admins post in announcements. You can reply to them."
            : "You can't post in this space.",
        );
      if (space.row.type !== "discussion" && !input.title)
        throw fail(400, "Give the post a title");
      const readers = await mentionPlan(scope, space, input.body);
      const link = input.link ? await preview(input.link) : null;
      const at = now();
      const [post] = await db
        .insert(communityPosts)
        .values({
          id: crypto.randomUUID(),
          spaceId: space.row.id,
          authorId: me.id,
          title: input.title,
          body: input.body,
          link,
          question: space.row.type !== "announcements" && input.question,
          activityAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!post) throw new Error("The new post wasn't returned");
      await markRead(me.id, post.id);
      await recordMentions(scope, post, post.id, readers);
      return { id: post.id, space: space.row.slug };
    },

    async edit(
      scope: CommunityScope,
      postId: string,
      input: CommunityPostEdit,
    ) {
      const me = signedIn(scope);
      const { post, thread, space } = await seenPost(scope, postId);
      if (post.authorId !== me.id)
        throw fail(403, "Only its author can edit a post");
      if (removedNow(post) || removedNow(thread))
        throw fail(409, "A moderator removed this, so it can't be edited");
      const top = !post.parentId;
      if (
        top &&
        space.row.type !== "discussion" &&
        !(input.title ?? post.title)
      )
        throw fail(400, "Give the post a title");
      const readers = await mentionPlan(scope, space, input.body, {
        postId: post.id,
      });
      // Read once, outside the transaction, so no lock waits on another site.
      const fetched =
        top &&
        typeof input.link === "string" &&
        input.link !== (post.link as CommunityLink | null)?.url
          ? await preview(input.link)
          : null;
      const at = now();
      const late =
        at.getTime() - post.createdAt.getTime() > communityEditWindowMs;
      const [updated] = await db.transaction(async (tx) => {
        // The row as it is now, locked: two edits at once each keep the
        // version the other replaced, never the same one twice.
        const [current] = await tx
          .select()
          .from(communityPosts)
          .where(eq(communityPosts.id, post.id))
          .for("update");
        if (!current) throw notFound();
        if (removedNow(current))
          throw fail(409, "A moderator removed this, so it can't be edited");
        const oldLink = current.link as CommunityLink | null;
        let link = oldLink;
        if (top && input.link === null) link = null;
        else if (top && typeof input.link === "string")
          if (input.link === oldLink?.url) link = oldLink;
          else if (fetched) link = fetched;
          else
            throw fail(
              409,
              "This changed while you were editing it. Reload the page and try again.",
            );
        await tx.insert(communityPostVersions).values({
          id: crypto.randomUUID(),
          postId: current.id,
          title: current.title,
          body: current.body,
          link: oldLink,
          replacedAt: at,
        });
        return tx
          .update(communityPosts)
          .set({
            title: top ? (input.title ?? current.title) : "",
            body: input.body,
            link,
            editedAt: late ? at : current.editedAt,
            updatedAt: at,
          })
          .where(eq(communityPosts.id, current.id))
          .returning();
      });
      if (!updated) throw notFound();
      await recordMentions(scope, updated, thread.id, readers);
      return { id: post.id, editedAt: iso(updated.editedAt) };
    },

    async reply(
      scope: CommunityScope,
      postId: string,
      input: Required<CommunityReplyInput>,
    ) {
      const me = signedIn(scope);
      const { post, space } = await seenPost(scope, postId);
      if (post.parentId) throw fail(400, "Reply to the post, not to a reply");
      if (removedNow(post)) throw fail(409, "This post was removed");
      if (post.closedAt && !space.moderator)
        throw fail(409, "This post is closed to new replies");
      let quoted: PostRow | null = null;
      if (input.quoteId) {
        quoted = await findPost(input.quoteId);
        if (!quoted || quoted.parentId !== post.id || removedNow(quoted))
          throw fail(400, "The reply you quoted isn't in this thread any more");
      }
      let readers = await mentionPlan(scope, space, input.body);
      const at = now();
      const [reply] = await db.transaction(async (tx) => {
        // The post as it is now, locked, so a move can't happen between
        // reading its space and writing the reply there: a move waits for
        // this reply and takes it along, or this reply waits for the move
        // and lands in the new space.
        const [parent] = await tx
          .select()
          .from(communityPosts)
          .where(eq(communityPosts.id, post.id))
          .for("update");
        const into = parent ? scope.byId.get(parent.spaceId) : undefined;
        if (!parent || !into?.open) throw notFound();
        if (removedNow(parent)) throw fail(409, "This post was removed");
        if (parent.closedAt && !into.moderator)
          throw fail(409, "This post is closed to new replies");
        const made = await tx
          .insert(communityPosts)
          .values({
            id: crypto.randomUUID(),
            spaceId: parent.spaceId,
            parentId: parent.id,
            quoteId: quoted?.id ?? null,
            authorId: me.id,
            body: input.body,
            activityAt: at,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
        await tx
          .update(communityPosts)
          .set({ activityAt: at })
          .where(eq(communityPosts.id, parent.id));
        return made;
      });
      if (!reply) throw new Error("The new reply wasn't returned");
      // Moved while this was written: who can read it is the new space's.
      const into = scope.byId.get(reply.spaceId) ?? space;
      if (into !== space)
        readers = await mentionPlan(scope, into, input.body, { budget: false });
      await markRead(me.id, post.id);
      const mentioned = await recordMentions(scope, reply, post.id, readers);
      // The post's author, and the author of the reply quoted: once each,
      // and not when the reply mentions them (that's its own notification).
      const told = new Set<string>([me.id, ...mentioned]);
      const replies: Parameters<typeof notify>[0] = [];
      for (const userId of [post.authorId, quoted?.authorId]) {
        if (!userId || told.has(userId)) continue;
        told.add(userId);
        if (await readsSpace(scope, userId, into))
          replies.push({
            userId,
            kind: "reply",
            postId: reply.id,
            threadId: post.id,
            actorId: me.id,
          });
      }
      await notify(replies);
      return { id: reply.id, postId: post.id };
    },

    async react(
      scope: CommunityScope,
      postId: string,
      key: ReactionKey,
      on: boolean,
    ) {
      const me = signedIn(scope);
      const { post, thread, space } = await seenPost(scope, postId);
      if (removedNow(post) || removedNow(thread))
        throw fail(409, "This was removed");
      if (!on) {
        await db
          .delete(communityReactions)
          .where(
            and(
              eq(communityReactions.postId, post.id),
              eq(communityReactions.userId, me.id),
              eq(communityReactions.reaction, key),
            ),
          );
      } else {
        const added = await db
          .insert(communityReactions)
          .values({
            postId: post.id,
            userId: me.id,
            reaction: key,
            createdAt: now(),
          })
          .onConflictDoNothing()
          .returning({ postId: communityReactions.postId });
        // Reactions to one post group into one unread notification.
        if (
          added.length &&
          post.authorId &&
          post.authorId !== me.id &&
          (await readsSpace(scope, post.authorId, space))
        ) {
          const at = now();
          const n = communityNotifications;
          await db
            .insert(n)
            .values({
              id: crypto.randomUUID(),
              userId: post.authorId,
              kind: "reaction",
              postId: post.id,
              threadId: thread.id,
              actorId: me.id,
              actors: [me.id],
              groupKey: `reaction:${post.id}`,
              createdAt: at,
              updatedAt: at,
            })
            .onConflictDoUpdate({
              target: [n.userId, n.groupKey],
              targetWhere: sql`${n.readAt} is null`,
              set: {
                actors: sql`case when ${n.actors} ? ${me.id} then ${n.actors} else jsonb_build_array(${me.id}::text) || ${n.actors} end`,
                actorId: me.id,
                updatedAt: at,
              },
            });
        }
      }
      return (await reactionsOf(scope, [post.id])).get(post.id) ?? [];
    },

    async setAnswer(
      scope: CommunityScope,
      postId: string,
      replyId: string | null,
    ) {
      const me = signedIn(scope);
      const { post, space } = await seenPost(scope, postId);
      if (post.parentId) throw notFound();
      if (!post.question) throw fail(400, "Only a question has an answer");
      if (post.authorId !== me.id && !space.moderator)
        throw fail(
          403,
          "Only the person who asked, or a moderator, marks the answer",
        );
      if (replyId) {
        const reply = await findPost(replyId);
        if (!reply || reply.parentId !== post.id || removedNow(reply))
          throw fail(400, "That reply isn't in this thread");
      }
      await db
        .update(communityPosts)
        .set({ answerId: replyId })
        .where(eq(communityPosts.id, post.id));
      return { answerId: replyId };
    },

    async read(scope: CommunityScope, postId: string) {
      const me = signedIn(scope);
      const { post } = await seenPost(scope, postId);
      if (post.parentId) throw notFound();
      await markRead(me.id, post.id);
    },

    /** Starts or continues a visit: one that follows 30 minutes away is new. */
    async visit(scope: CommunityScope) {
      const me = signedIn(scope);
      const at = now();
      const cutoff = new Date(at.getTime() - communityVisitGapMs);
      const v = communityVisits;
      await db
        .insert(v)
        .values({ userId: me.id, firstAt: at, seenAt: at, previousAt: null })
        .onConflictDoUpdate({
          target: v.userId,
          set: {
            previousAt: sql`case when ${v.seenAt} < ${cutoff} then ${v.seenAt} else ${v.previousAt} end`,
            seenAt: at,
          },
        });
    },

    /* Moderation ---------------------------------------------------------- */

    /**
     * Hide, delete, restore, pin or close. Authors may delete their own;
     * the rest needs a moderator of the post's space (or every space), or
     * an admin. Returns whether a moderator did it, for the audit log.
     */
    async moderate(
      scope: CommunityScope,
      postId: string,
      action: CommunityModerationAction,
    ): Promise<{ asModerator: boolean }> {
      const me = signedIn(scope);
      const found = await located(postId);
      if (!found) throw notFound();
      const { post, thread } = found;
      // A reply is moderated in its thread's space.
      const details = { postId, spaceId: thread.spaceId, action };
      const space = scope.byId.get(thread.spaceId);
      if (!space?.open) throw unseen(scope, details);
      if ((removedNow(post) || removedNow(thread)) && !space.moderator)
        throw unseen(scope, details);
      if (action !== "restore" && (goneForGood(post) || goneForGood(thread)))
        throw notFound();
      const author = post.authorId === me.id;
      const refuse = () =>
        new CommunityRefusal(
          "Only this space's moderators can do that",
          details,
        );
      const at = now();
      const set: Partial<PostRow> = {};
      switch (action) {
        case "delete":
          if (!space.moderator && !author) throw refuse();
          if (post.deletedAt)
            return { asModerator: space.moderator && !author };
          set.deletedAt = at;
          set.deletedBy = me.id;
          break;
        case "restore":
          if (!space.moderator) throw refuse();
          if (!post.deletedAt) return { asModerator: true };
          if (at.getTime() - post.deletedAt.getTime() > restoreMs)
            throw fail(
              410,
              `It was deleted more than ${communityRestoreDays} days ago, so it can't be restored`,
            );
          set.deletedAt = null;
          set.deletedBy = null;
          break;
        case "hide":
        case "unhide":
          if (!space.moderator) throw refuse();
          set.hiddenAt = action === "hide" ? (post.hiddenAt ?? at) : null;
          set.hiddenBy = action === "hide" ? (post.hiddenBy ?? me.id) : null;
          break;
        case "pin":
        case "unpin":
        case "close":
        case "reopen":
          if (!space.moderator) throw refuse();
          if (post.parentId)
            throw fail(400, "Only a post can be pinned or closed, not a reply");
          if (action === "pin") set.pinnedAt = post.pinnedAt ?? at;
          if (action === "unpin") set.pinnedAt = null;
          if (action === "close") set.closedAt = post.closedAt ?? at;
          if (action === "reopen") set.closedAt = null;
          break;
      }
      await db
        .update(communityPosts)
        .set({ ...set, updatedAt: at })
        .where(eq(communityPosts.id, post.id));
      return {
        asModerator: space.moderator && !(action === "delete" && author),
      };
    },

    /**
     * Moves a post and its replies: a moderator of both spaces. The post is
     * locked first, so a reply being written lands with it: the reply waits
     * and goes to the new space, or the move waits and then takes it too.
     */
    async move(scope: CommunityScope, postId: string, spaceId: string) {
      signedIn(scope);
      return db.transaction(async (tx) => {
        const [post] = await tx
          .select()
          .from(communityPosts)
          .where(eq(communityPosts.id, postId))
          .for("update");
        if (!post) throw notFound();
        const details = { postId, spaceId: post.spaceId, action: "move" };
        const from = scope.byId.get(post.spaceId);
        if (!from?.open) throw unseen(scope, details);
        if (post.parentId)
          throw fail(400, "Only a post can be moved, not a reply");
        if (removedNow(post) && !from.moderator) throw unseen(scope, details);
        const to = scope.byId.get(spaceId);
        if (!from.moderator || !to?.moderator)
          throw new CommunityRefusal(
            "Only a moderator of both spaces can move a post between them",
            details,
          );
        if (to.row.id === from.row.id) return { space: to.row.slug };
        // A statement after the lock: it sees every reply committed before.
        await tx
          .update(communityPosts)
          .set({ spaceId: to.row.id, updatedAt: now() })
          .where(
            or(
              eq(communityPosts.id, post.id),
              eq(communityPosts.parentId, post.id),
            ),
          );
        return { space: to.row.slug };
      });
    },

    moderatesAnywhere: moderatesSomewhere,

    /* The bell ------------------------------------------------------------ */

    async notifications(
      scope: CommunityScope,
    ): Promise<CommunityNotifications> {
      const me = signedIn(scope);
      const thread = alias(communityPosts, "thread");
      const shown = and(
        eq(communityNotifications.userId, me.id),
        isNull(communityPosts.hiddenAt),
        isNull(communityPosts.deletedAt),
        isNull(thread.hiddenAt),
        isNull(thread.deletedAt),
        scope.openIds.length
          ? inArray(thread.spaceId, scope.openIds)
          : sql`false`,
      );
      const [rows, [unread], { path }] = await Promise.all([
        db
          .select({
            note: communityNotifications,
            post: communityPosts,
            thread,
          })
          .from(communityNotifications)
          .innerJoin(
            communityPosts,
            eq(communityPosts.id, communityNotifications.postId),
          )
          .innerJoin(thread, eq(thread.id, communityNotifications.threadId))
          .where(shown)
          .orderBy(desc(communityNotifications.updatedAt))
          .limit(communityLimits.notifications),
        db
          .select({ count: count() })
          .from(communityNotifications)
          .innerJoin(
            communityPosts,
            eq(communityPosts.id, communityNotifications.postId),
          )
          .innerJoin(thread, eq(thread.id, communityNotifications.threadId))
          .where(and(shown, isNull(communityNotifications.readAt))),
        settings(),
      ]);
      const people = await peopleById(
        rows.flatMap((row) => row.note.actors.slice(0, 3)),
        scope,
      );
      return {
        notifications: rows.map(({ note, post, thread: top }) => {
          const space = scope.byId.get(top.spaceId);
          return {
            id: note.id,
            kind: note.kind as CommunityNotification["kind"],
            actors: note.actors
              .slice(0, 3)
              .map((id) => people.get(id)?.name ?? "Former member"),
            count: Math.max(1, note.actors.length),
            title: titleOf(top),
            excerpt: communityExcerpt(post.body, 140),
            href: communityHref.post(
              path,
              space?.row.slug ?? "",
              top.id,
              post.id === top.id ? undefined : post.id,
            ),
            read: !!note.readAt,
            at: note.updatedAt.toISOString(),
          };
        }),
        unread: Number(unread?.count ?? 0),
      };
    },

    /** The bell's number alone, polled: the same rows `notifications` shows. */
    async unreadCount(scope: CommunityScope) {
      const me = signedIn(scope);
      if (!scope.openIds.length) return { unread: 0, active: false };
      const thread = alias(communityPosts, "thread");
      const [row] = await db
        .select({ count: count() })
        .from(communityNotifications)
        .innerJoin(
          communityPosts,
          eq(communityPosts.id, communityNotifications.postId),
        )
        .innerJoin(thread, eq(thread.id, communityNotifications.threadId))
        .where(
          and(
            eq(communityNotifications.userId, me.id),
            isNull(communityNotifications.readAt),
            isNull(communityPosts.hiddenAt),
            isNull(communityPosts.deletedAt),
            isNull(thread.hiddenAt),
            isNull(thread.deletedAt),
            inArray(thread.spaceId, scope.openIds),
          ),
        );
      return { unread: Number(row?.count ?? 0), active: true };
    },

    async readNotifications(scope: CommunityScope, ids?: string[]) {
      const me = signedIn(scope);
      await db
        .update(communityNotifications)
        .set({ readAt: now() })
        .where(
          and(
            eq(communityNotifications.userId, me.id),
            isNull(communityNotifications.readAt),
            ids ? inArray(communityNotifications.id, ids) : undefined,
          ),
        );
    },

    /* Admin → Community ------------------------------------------------- */

    async admin(): Promise<AdminCommunity> {
      const [
        saved,
        groups,
        spaceRows,
        counts,
        moderatorRows,
        courseRows,
        page,
      ] = await Promise.all([
        settings({ fresh: true }),
        db
          .select()
          .from(communityGroups)
          .orderBy(asc(communityGroups.position), asc(communityGroups.name)),
        db
          .select()
          .from(communitySpaces)
          .orderBy(asc(communitySpaces.position), asc(communitySpaces.name)),
        db
          .select({ spaceId: communityPosts.spaceId, count: count() })
          .from(communityPosts)
          .where(and(isNull(communityPosts.parentId), visibleSql))
          .groupBy(communityPosts.spaceId),
        db
          .select({
            id: communityModerators.id,
            userId: communityModerators.userId,
            spaceId: communityModerators.spaceId,
            createdAt: communityModerators.createdAt,
            name: users.name,
            email: users.email,
          })
          .from(communityModerators)
          .innerJoin(users, eq(users.id, communityModerators.userId))
          .orderBy(asc(users.name)),
        db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .orderBy(asc(courses.title)),
        db
          .select({ publishedAt: pages.publishedAt })
          .from(pages)
          .where(eq(pages.slug, communityPageSlug)),
      ]);
      const titles = new Map(courseRows.map((row) => [row.id, row.title]));
      return {
        settings: saved,
        groups,
        spaces: spaceRows.map((row) => {
          const access = readSpaceAccess(row.access);
          return {
            id: row.id,
            slug: row.slug,
            name: row.name,
            emoji: row.emoji,
            description: row.description,
            type: row.type as AdminSpace["type"],
            access,
            accessSentence: spaceAccessSentence(
              access,
              access && "course" in access ? titles.get(access.course) : null,
            ),
            groupId: row.groupId,
            position: row.position,
            posts: Number(
              counts.find((each) => each.spaceId === row.id)?.count ?? 0,
            ),
          };
        }),
        moderators: moderatorRows.map(
          (row): CommunityModerator => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
          }),
        ),
        courses: courseRows,
        page: !page[0]
          ? "missing"
          : page[0].publishedAt
            ? "published"
            : "draft",
      };
    },

    async saveSpace(id: string | null, raw: SpaceInput) {
      const input = spaceInputSchema.parse(raw);
      const courseSpace = "course" in input.access;
      if (input.type === "course" && !courseSpace)
        throw fail(
          400,
          "A course space is for a course's students: choose the course.",
        );
      if (input.type !== "course" && courseSpace)
        throw fail(400, "Only a course space opens for a course's students.");
      if ("course" in input.access) {
        const [course] = await db
          .select({ id: courses.id })
          .from(courses)
          .where(eq(courses.id, input.access.course));
        if (!course) throw fail(400, "That course doesn't exist");
      }
      if (input.groupId) {
        const [group] = await db
          .select({ id: communityGroups.id })
          .from(communityGroups)
          .where(eq(communityGroups.id, input.groupId));
        if (!group) throw fail(400, "That group doesn't exist");
      }
      const at = now();
      try {
        if (id) {
          const [row] = await db
            .update(communitySpaces)
            .set({ ...input, updatedAt: at })
            .where(eq(communitySpaces.id, id))
            .returning({ id: communitySpaces.id });
          if (!row) throw fail(404, "That space doesn't exist");
          return row;
        }
        const [{ count: spaces = 0 } = {}] = await db
          .select({ count: count() })
          .from(communitySpaces);
        if (Number(spaces) >= communityLimits.spaces)
          throw fail(
            409,
            `The community can have up to ${communityLimits.spaces} spaces`,
          );
        const [last] = await db
          .select({ position: communitySpaces.position })
          .from(communitySpaces)
          .orderBy(desc(communitySpaces.position))
          .limit(1);
        const [row] = await db
          .insert(communitySpaces)
          .values({
            id: crypto.randomUUID(),
            ...input,
            position: (last?.position ?? -1) + 1,
            createdAt: at,
            updatedAt: at,
          })
          .returning({ id: communitySpaces.id });
        if (!row) throw new Error("The new space wasn't returned");
        return row;
      } catch (error) {
        if (isUniqueViolation(error))
          throw fail(409, "Another space has that address");
        throw error;
      }
    },

    async deleteSpace(id: string) {
      const [used] = await db
        .select({ count: count() })
        .from(communityPosts)
        .where(eq(communityPosts.spaceId, id));
      if (Number(used?.count ?? 0) > 0)
        throw fail(
          409,
          "This space has posts, kept for their history. Move them to another space first, or lock it to admins.",
        );
      const [row] = await db
        .delete(communitySpaces)
        .where(eq(communitySpaces.id, id))
        .returning({ id: communitySpaces.id });
      if (!row) throw fail(404, "That space doesn't exist");
    },

    async saveGroup(id: string | null, name: string) {
      if (id) {
        const [row] = await db
          .update(communityGroups)
          .set({ name })
          .where(eq(communityGroups.id, id))
          .returning({ id: communityGroups.id });
        if (!row) throw fail(404, "That group doesn't exist");
        return row;
      }
      const all = await db
        .select({ position: communityGroups.position })
        .from(communityGroups);
      if (all.length >= communityLimits.groups)
        throw fail(
          409,
          `The community can have up to ${communityLimits.groups} groups`,
        );
      const [row] = await db
        .insert(communityGroups)
        .values({
          id: crypto.randomUUID(),
          name,
          position: Math.max(-1, ...all.map((g) => g.position)) + 1,
          createdAt: now(),
        })
        .returning({ id: communityGroups.id });
      if (!row) throw new Error("The new group wasn't returned");
      return row;
    },

    async deleteGroup(id: string) {
      const [row] = await db
        .delete(communityGroups)
        .where(eq(communityGroups.id, id))
        .returning({ id: communityGroups.id });
      if (!row) throw fail(404, "That group doesn't exist");
    },

    async saveLayout(layout: CommunityLayout) {
      const [groups, spaces] = await Promise.all([
        db.select({ id: communityGroups.id }).from(communityGroups),
        db.select({ id: communitySpaces.id }).from(communitySpaces),
      ]);
      const groupIds = new Set(groups.map((g) => g.id));
      const spaceIds = new Set(spaces.map((s) => s.id));
      const same = (a: Set<string>, b: string[]) =>
        a.size === b.length && b.every((id) => a.has(id));
      if (
        !same(groupIds, layout.groups) ||
        !same(
          spaceIds,
          layout.spaces.map((s) => s.id),
        ) ||
        layout.spaces.some((s) => s.groupId && !groupIds.has(s.groupId))
      )
        throw fail(
          409,
          "The spaces changed while you were arranging them. Reload and try again.",
        );
      await db.transaction(async (tx) => {
        for (const [position, id] of layout.groups.entries())
          await tx
            .update(communityGroups)
            .set({ position })
            .where(eq(communityGroups.id, id));
        for (const [position, space] of layout.spaces.entries())
          await tx
            .update(communitySpaces)
            .set({ position, groupId: space.groupId })
            .where(eq(communitySpaces.id, space.id));
      });
    },

    async addModerator(email: string, spaceId: string | null) {
      const [person] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.email, email));
      if (!person) throw fail(404, "No account has that email");
      if (person.role === "admin")
        throw fail(409, "Admins already moderate every space");
      if (isReadOnly(person.role))
        throw fail(409, "A read-only account can't moderate");
      if (spaceId) {
        const [space] = await db
          .select({ id: communitySpaces.id })
          .from(communitySpaces)
          .where(eq(communitySpaces.id, spaceId));
        if (!space) throw fail(400, "That space doesn't exist");
      }
      try {
        const [row] = await db
          .insert(communityModerators)
          .values({
            id: crypto.randomUUID(),
            userId: person.id,
            spaceId,
            createdAt: now(),
          })
          .returning({ id: communityModerators.id });
        if (!row) throw new Error("The new moderator wasn't returned");
        return row;
      } catch (error) {
        if (isUniqueViolation(error))
          throw fail(409, "They already moderate there");
        throw error;
      }
    },

    async removeModerator(id: string) {
      const [row] = await db
        .delete(communityModerators)
        .where(eq(communityModerators.id, id))
        .returning({ id: communityModerators.id });
      if (!row) throw fail(404, "That moderator isn't here any more");
    },

    async saveSettings(input: CommunitySettings) {
      // Every address under the community shows its page, so it can't move
      // onto a page's address: that page would disappear behind it.
      const base = input.path.slice(1);
      const near = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(or(eq(pages.slug, base), like(pages.slug, `${base}/%`)))
        .orderBy(asc(pages.slug))
        .limit(50);
      const taken = near.find((page) => pageHasAddress(page.slug));
      if (taken)
        throw fail(
          409,
          `The page at /${taken.slug} has that address. Move the page, or choose another address.`,
        );
      const at = now();
      await db
        .insert(communitySettings)
        .values({ id: settingsId, path: input.path, updatedAt: at })
        .onConflictDoUpdate({
          target: communitySettings.id,
          set: { path: input.path, updatedAt: at },
        });
      settingsCache = null;
      return settings({ fresh: true });
    },
  };
}
export type Community = ReturnType<typeof createCommunity>;
