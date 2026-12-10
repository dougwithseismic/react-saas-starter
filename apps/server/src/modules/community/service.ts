/*
 * The community (PRD 102, part A1): spaces and who can read them, posts and
 * their replies, reactions, mentions, unread markers, the bell and the
 * moderators. Part A2 adds each member's notification settings, bans,
 * mutes, slow mode and new members' held first posts here; reports, the
 * queue and drafts are in moderation.ts, email in mail.ts. Every read starts from a `Scope`: the spaces this person can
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
  type CommunityChat,
  type CommunityChatMessage,
  type CommunityEmailSettings,
  type CommunityEmailTopic,
  type CommunityEventNotice,
  type CommunityFeed,
  type CommunityHistory,
  type CommunityLayout,
  type CommunityLink,
  type CommunityModerator,
  type CommunityNoticeLevel,
  type CommunityNotification,
  type CommunityNotifications,
  type CommunityOutcome,
  type CommunityOverview,
  type CommunityPost,
  type CommunityPostEdit,
  type CommunityPostInput,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  type CommunityQueue,
  type CommunityQueueItem,
  type CommunityReactors,
  type CommunityReply,
  type CommunityReplyInput,
  type CommunityReportReason,
  type CommunitySearch,
  type CommunitySettings,
  type CommunitySettingsInput,
  type CommunityThread,
  type CommunityView,
  type CommunityWeek,
  communityAddress,
  communityEditWindowMs,
  communityEmailTopicOff,
  communityEmailTopicSentence,
  communityExcerpt,
  communityHref,
  communityLimits,
  communityMentions,
  communityMentionWindowMs,
  communityMuteNote,
  communityNoticeGapMs,
  communityPageSlug,
  communityReportLimits,
  communityRestoreDays,
  communitySettingsSchema,
  communityVisitGapMs,
  defaultCommunityEmailSettings,
  defaultCommunitySettings,
  eventWhen,
  everyoneViewer,
  isReadOnly,
  isSampleData,
  type JoinDecision,
  type JoinOutcome,
  type JoinRequestInput,
  type JoinSettings,
  type JoinState,
  joinAnswersFor,
  joinLockText,
  joinRetryAt,
  opensCourse,
  type Poll,
  type PollSettings,
  pageHasAddress,
  pollClosed,
  type ReactionKey,
  reactionKeys,
  readCourseAccess,
  readJoinSettings,
  readPoll,
  readSpaceAccess,
  realtimeTopic,
  type SpaceAccess,
  type SpaceCourse,
  type SpaceInput,
  sampleDataPrefix,
  settlePoll,
  slowModeLabel,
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
import { openMessageReports, unreadMessages } from "../messages/counts.js";
import { assertRuleProducts } from "../paywalls/product-locks.js";
import {
  createPolls,
  memberVoter,
  type PollReader,
  type Polls,
} from "../polls/service.js";
import type { Realtime } from "../realtime/hub.js";
import { communityAnalytics } from "./analytics.js";
import { createLinkPreviewer, type LinkPreviewer } from "./link-preview.js";
import { markPostsStale, markStale, standingsOf } from "./points.js";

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
  communityChatReads,
  communityVisits,
  communityNotifications,
  communityMemberSettings,
  communitySpaceSettings,
  communityMutes,
  communityBans,
  communityReports,
  communityDrafts,
  communityEvents,
  communityEventNotices,
  communityJoinRequests,
  courses,
  pages,
  user: users,
} = schema;

type SpaceRow = typeof communitySpaces.$inferSelect;
type PostRow = typeof communityPosts.$inferSelect;
type ModeratorRow = typeof communityModerators.$inferSelect;

/** An account as the community shows it, with its profile's page and level. */
type Person = typeof schema.user.$inferSelect & {
  path?: string | null;
  level?: number;
};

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
  /** Why they can't post, reply or react here: a mute (part A2). */
  muted: string | null;
  /**
   * PRD 124, part A: the space's questions and their request, when its
   * rule lets them in but it asks for approval and they aren't in yet.
   */
  join: JoinState | null;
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
  /** Banned from the community (part A2): every space is closed to them. */
  banned: boolean;
  /**
   * PRD 124, part A: the community's questions and their request, while it
   * asks for approval and they aren't in yet: every space is closed.
   */
  join: JoinState | null;
};

/** What a banned member reads on every space. */
export const bannedText =
  "You can't take part in this community. Ask the site's owner if you think that's a mistake.";

/** A member's saved email settings, or the defaults. */
function emailSettingsOf(
  saved?: Omit<CommunityEmailSettings, "digest"> & { digest: string },
): CommunityEmailSettings {
  if (!saved) return defaultCommunityEmailSettings;
  const { digest, mentionEmails, replyEmails, eventEmails, messageEmails } =
    saved;
  return {
    digest: digest as CommunityEmailSettings["digest"],
    mentionEmails,
    replyEmails,
    eventEmails,
    messageEmails,
  };
}

/** What a locked space says to this person. */
export function lockOf(
  scope: Pick<CommunityScope, "banned" | "person" | "join">,
  space: Pick<SpaceState, "access" | "courseTitle" | "join">,
) {
  if (scope.banned) return bannedText;
  if (scope.join) return joinLockText(scope.join, "community");
  if (space.join) return joinLockText(space.join, "space");
  return spaceLockText(space.access, {
    signedIn: !!scope.person,
    courseTitle: space.courseTitle,
  });
}

type JoinRow = {
  spaceId: string | null;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
};

/**
 * PRD 124, part A: where someone stands with the community's or a space's
 * approval, from their requests (newest first). Null: they're in, or it
 * doesn't ask. A decline holds for `joinRetryDays`, then they can ask again.
 */
export function joinStateOf(
  join: JoinSettings,
  rows: readonly JoinRow[],
  spaceId: string | null,
  at: Date,
): JoinState | null {
  if (!join.on) return null;
  const mine = rows.filter((row) => row.spaceId === spaceId);
  if (mine.some((row) => row.status === "approved")) return null;
  const state = (
    status: JoinState["status"],
    askedAt: Date | null = null,
    retryAt: Date | null = null,
  ): JoinState => ({
    questions: join.questions,
    status,
    askedAt: askedAt?.toISOString() ?? null,
    retryAt: retryAt?.toISOString() ?? null,
  });
  const pending = mine.find((row) => row.status === "pending");
  if (pending) return state("pending", pending.createdAt);
  const declined = mine.find((row) => row.status === "declined");
  if (declined) {
    const retry = joinRetryAt(declined.decidedAt ?? declined.createdAt);
    if (retry > at) return state("declined", declined.createdAt, retry);
  }
  return state("none");
}

/**
 * PRD 124: who waits for approval, and where they stand. Staff and
 * read-only accounts never wait; a moderator of any space doesn't for the
 * community, nor a space's own moderators for it. The community's
 * approval comes first: until then no space asks.
 */
export function joinGate(
  who: { staff: boolean; readOnly: boolean; moderatesAny: boolean },
  community: JoinSettings,
  rows: readonly JoinRow[],
  at: Date,
) {
  const exempt = who.staff || who.readOnly;
  const communityJoin =
    exempt || who.moderatesAny ? null : joinStateOf(community, rows, null, at);
  return {
    community: communityJoin,
    space: (join: JoinSettings, spaceId: string, moderator: boolean) =>
      exempt || moderator || communityJoin
        ? null
        : joinStateOf(join, rows, spaceId, at),
  };
}

/**
 * PRD 124: whether someone is let into the community, by its own rule:
 * anyone signed in where it doesn't approve new members first; where it
 * does, once they're approved, or someone it never asks (an admin, a
 * read-only account, a moderator of any space). Never someone it banned,
 * unless they're an admin now (as `scopeFor`). Members-only profiles show
 * only to them (members/profiles.ts); `letIn` says the same of a scope.
 */
export async function letIntoCommunity(
  db: Pick<Database, "select">,
  person: { id: string; role?: string | null },
  at: Date,
): Promise<boolean> {
  const staff = person.role === "admin";
  if (staff) return true;
  const [[ban], [saved]] = await Promise.all([
    db
      .select({ userId: communityBans.userId })
      .from(communityBans)
      .where(eq(communityBans.userId, person.id))
      .limit(1),
    db
      .select({ join: communitySettings.join })
      .from(communitySettings)
      .where(eq(communitySettings.id, settingsId)),
  ]);
  if (ban) return false;
  const readOnly = isReadOnly(person.role);
  if (readOnly) return true;
  const join = readJoinSettings(saved?.join ?? null);
  if (!join.on) return true;
  const r = communityJoinRequests;
  const [moderates, rows] = await Promise.all([
    db
      .select({ userId: communityModerators.userId })
      .from(communityModerators)
      .where(eq(communityModerators.userId, person.id))
      .limit(1),
    db
      .select({
        spaceId: r.spaceId,
        status: r.status,
        createdAt: r.createdAt,
        decidedAt: r.decidedAt,
      })
      .from(r)
      .where(and(eq(r.userId, person.id), isNull(r.spaceId)))
      .orderBy(desc(r.createdAt)),
  ]);
  const gate = joinGate(
    { staff, readOnly, moderatesAny: moderates.length > 0 },
    join,
    rows,
    at,
  );
  return gate.community === null;
}

/**
 * Whether a scope's viewer is let into the community, as
 * `letIntoCommunity` says, from what the scope read already: for the
 * profile cards beside what people wrote, without asking again.
 */
export const letIn = (
  scope: Pick<CommunityScope, "person" | "banned" | "join">,
) => !!scope.person && !scope.banned && !scope.join;

/** A request's stored answers, as the queue shows them: what can't be read is left out. */
function joinAnswersOf(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((each) =>
    typeof each?.label === "string" && typeof each?.answer === "string"
      ? [{ label: each.label as string, answer: each.answer as string }]
      : [],
  );
}

/**
 * A moderation action someone may not take here: the routes record it in
 * the audit log and answer `status`. That's 403, or 404 for a post in a
 * space they can't read (or removed where they don't moderate), so its
 * existence still doesn't leak.
 */
export class CommunityRefusal extends Error {
  constructor(
    message: string,
    /** A post's, or (a mute) a member's and the space's, or null for every space. */
    readonly details: {
      postId?: string;
      userId?: string;
      spaceId: string | null;
      action: string;
    },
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
/** Live for everyone: not hidden, deleted or held for a moderator. */
export const isLive = (post: PostRow) => !removedNow(post) && !post.heldAt;
/** A thread's name in a notification or an email: its title, or how it starts. */
export const titleOf = (thread: Pick<PostRow, "title" | "body">) =>
  thread.title || communityExcerpt(thread.body, 80);
/** A space as a post, a note or a mute names it; blank once it's gone. */
const spaceRef = (id: string, space: Pick<SpaceState, "row"> | undefined) => ({
  id,
  slug: space?.row.slug ?? "",
  name: space?.row.name ?? "",
  emoji: space?.row.emoji ?? "",
});
/** Live for everyone: not hidden, deleted or held for a moderator. */
const visibleSql = and(
  isNull(communityPosts.hiddenAt),
  isNull(communityPosts.deletedAt),
  isNull(communityPosts.heldAt),
) as SQL;
/** Held for a moderator, and not theirs: only moderators see it. */
const heldFrom = (post: PostRow, userId: string | undefined) =>
  !!post.heldAt && post.authorId !== userId;
/** One's own posts waiting for a moderator, which they see marked. */
const ownHeldSql = (userId: string | undefined) =>
  userId
    ? (and(
        isNotNull(communityPosts.heldAt),
        eq(communityPosts.authorId, userId),
        isNull(communityPosts.hiddenAt),
        isNull(communityPosts.deletedAt),
      ) as SQL)
    : undefined;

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
    mailReady: givenMailReady,
    membersHomePath,
    polls: givenPolls,
  }: {
    preview?: LinkPreviewer;
    now?: () => Date;
    // Member profiles (PRD 101, part A2): how each author shows.
    profiles?: Pick<Profiles, "cards">;
    /** Whether the site can send email now (PRD 100's provider, unblocked). */
    mailReady?: () => Promise<boolean>;
    /** Members' home's address, which the community's can't sit above. */
    membersHomePath?: () => Promise<string>;
    /** Polls' votes (PRD 120). */
    polls?: Polls;
  } = {},
) {
  const polls = givenPolls ?? createPolls(db, { now });
  // The newsletter is made after the community: it says later (`connect`).
  let mailReady = givenMailReady ?? (async () => false);
  // The real-time channel (PRD 118), made after it too: chat spaces' live
  // events go out on it once it's connected.
  let liveChannel: Pick<Realtime, "publish"> | null = null;

  /* Settings ------------------------------------------------------------ */

  let settingsCache: { at: number; read: Promise<CommunitySettings> } | null =
    null;
  function settings({ fresh = false } = {}): Promise<CommunitySettings> {
    if (!fresh && settingsCache && Date.now() - settingsCache.at < settingsTtl)
      return settingsCache.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({
          path: communitySettings.path,
          escalateHours: communitySettings.escalateHours,
          holdFirstPosts: communitySettings.holdFirstPosts,
          join: communitySettings.join,
        })
        .from(communitySettings)
        .where(eq(communitySettings.id, settingsId))
        .then(([row]) => {
          const { join, ...rest } = row ?? { join: null };
          const read =
            communitySettingsSchema.safeParse(rest).data ??
            defaultCommunitySettings;
          // PRD 124: read apart, so one that can't be read still asks.
          return { ...read, join: readJoinSettings(join) };
        }),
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
    const [found, spaceRows, moderators, groups, bans, mutes, joins, saved] =
      await Promise.all([
        person ? viewerOf(db, person.id) : null,
        db
          .select()
          .from(communitySpaces)
          .orderBy(asc(communitySpaces.position), asc(communitySpaces.name)),
        db.select().from(communityModerators),
        db
          .select({
            id: communityGroups.id,
            position: communityGroups.position,
          })
          .from(communityGroups),
        person
          ? db
              .select({ userId: communityBans.userId })
              .from(communityBans)
              .where(eq(communityBans.userId, person.id))
          : [],
        person
          ? db
              .select()
              .from(communityMutes)
              .where(
                and(
                  eq(communityMutes.userId, person.id),
                  or(
                    isNull(communityMutes.until),
                    gt(communityMutes.until, now()),
                  ),
                ),
              )
          : [],
        person ? joinRowsOf(person.id) : [],
        settings(),
      ]);
    const viewer = found?.viewer ?? everyoneViewer;
    const readOnly = isReadOnly(person?.role);
    // Staff can't be banned or muted; a row left from before they were
    // made an admin counts for nothing.
    const banned = !viewer.staff && bans.length > 0;
    // PRD 124: where they stand with approval (a banned member is told
    // that instead).
    const gate =
      person && !banned
        ? joinGate(
            {
              staff: viewer.staff,
              readOnly,
              moderatesAny: moderators.some((row) => row.userId === person.id),
            },
            saved.join,
            joins,
            now(),
          )
        : null;
    const communityJoin = gate?.community ?? null;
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
      const passes =
        !banned && spaceOpens(access, viewer, { moderator, course });
      // A space's own questions, for someone its rule already lets in.
      const join =
        passes && gate
          ? gate.space(readJoinSettings(row.join), row.id, moderator)
          : null;
      const open = passes && !communityJoin && !join;
      const mute = moderator
        ? undefined
        : mutes.find((each) => !each.spaceId || each.spaceId === row.id);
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
          !mute &&
          (row.type !== "announcements" || moderator),
        muted: mute
          ? communityMuteNote(mute.spaceId ? row.name : null, iso(mute.until))
          : null,
        join,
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
      banned,
      join: communityJoin,
    };
  }

  /** PRD 124: someone's requests to join, newest first. */
  function joinRowsOf(userId: string) {
    return db
      .select({
        spaceId: communityJoinRequests.spaceId,
        status: communityJoinRequests.status,
        createdAt: communityJoinRequests.createdAt,
        decidedAt: communityJoinRequests.decidedAt,
      })
      .from(communityJoinRequests)
      .where(eq(communityJoinRequests.userId, userId))
      .orderBy(desc(communityJoinRequests.createdAt));
  }

  /** Whether someone else can read a space now: for whom to notify. */
  async function readsSpace(
    scope: Pick<CommunityScope, "moderators" | "courses">,
    userId: string,
    space: SpaceState,
  ) {
    const [found, [ban], saved] = await Promise.all([
      viewerOf(db, userId),
      db
        .select({ userId: communityBans.userId })
        .from(communityBans)
        .where(eq(communityBans.userId, userId)),
      settings(),
    ]);
    if (!found || (ban && !found.viewer.staff)) return false;
    const moderator =
      found.viewer.staff || moderatesIn(scope.moderators, userId, space.row.id);
    // PRD 124: not yet approved for the community or the space.
    const spaceJoin = readJoinSettings(space.row.join);
    if (saved.join.on || spaceJoin.on) {
      const gate = joinGate(
        {
          staff: found.viewer.staff,
          readOnly: isReadOnly(found.role),
          moderatesAny: scope.moderators.some((row) => row.userId === userId),
        },
        saved.join,
        await joinRowsOf(userId),
        now(),
      );
      if (gate.community || gate.space(spaceJoin, space.row.id, moderator))
        return false;
    }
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
    if (!space.open) throw fail(scope.person ? 403 : 401, lockOf(scope, space));
    return space;
  }

  /* Chat spaces (PRD 118, part B) ------------------------------------- */

  const isChat = (space: Pick<SpaceState, "row"> | undefined) =>
    space?.row.type === "chat";
  /** Announcements and course spaces' posts need a title; chat has none. */
  const needsTitle = (space: SpaceState) =>
    space.row.type !== "discussion" && !isChat(space);
  /**
   * The open spaces whose posts the home feed, the digests and "new since
   * your last visit" go through: not chat, whose messages stay in it.
   */
  const postSpaceIds = (scope: CommunityScope) =>
    scope.openIds.filter((id) => !isChat(scope.byId.get(id)));

  function assertChatBody(space: SpaceState, body: string) {
    if (isChat(space) && body.length > communityLimits.chatMessage)
      throw fail(
        400,
        `A chat message can be up to ${communityLimits.chatMessage.toLocaleString("en")} characters`,
      );
  }

  /**
   * Tells everyone with a chat space open that something in it changed:
   * its id and the thread's, nothing else. Each listener refetches what
   * it may see. The write has happened by now, so a failure here only
   * delays the change for them (they refetch when the stream reopens).
   */
  async function chatChanged(space: SpaceState | undefined, threadId: string) {
    if (!liveChannel || !space || !isChat(space)) return;
    try {
      await liveChannel.publish(
        [realtimeTopic.space(space.row.id)],
        "chat.changed",
        { spaceId: space.row.id, threadId },
      );
    } catch {
      // Kept: listeners catch up on their stream's next `ready`.
    }
  }

  /**
   * A person's scope for hearing chats, kept for two seconds so the topics
   * one stream asks about at once share one build of it.
   */
  const hearingScopes = new Map<
    string,
    { at: number; scope: Promise<CommunityScope | null> }
  >();
  function hearingScope(personId: string) {
    const at = Date.now();
    for (const [id, held] of hearingScopes)
      if (at - held.at > 2_000) hearingScopes.delete(id);
    const held = hearingScopes.get(personId);
    if (held) return held.scope;
    const scope = (async () => {
      const [row] = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, personId));
      return row ? scopeFor({ ...row, role: row.role ?? "user" }) : null;
    })();
    scope.catch(() => hearingScopes.delete(personId));
    hearingScopes.set(personId, { at, scope });
    return scope;
  }

  /** Whether someone may hear a chat space's events: they can read it now. */
  async function hearsChat(person: { id: string }, spaceId: string) {
    // One cheap look first, so an id that's no chat costs no scope.
    const [chat] = await db
      .select({ id: communitySpaces.id })
      .from(communitySpaces)
      .where(
        and(eq(communitySpaces.id, spaceId), eq(communitySpaces.type, "chat")),
      );
    if (!chat) return false;
    const space = (await hearingScope(person.id))?.byId.get(spaceId);
    return !!space?.open && isChat(space);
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
    const me = scope.person?.id;
    if (
      (removedNow(post) ||
        removedNow(thread) ||
        heldFrom(post, me) ||
        heldFrom(thread, me)) &&
      !space.moderator
    )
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
   * the profile allows them (PRD 101, part A2), and with their level
   * (PRD 102, part C) unless only their names are wanted.
   */
  async function peopleById(
    ids: readonly (string | null)[],
    scope?: CommunityScope,
    { levels = true }: { levels?: boolean } = {},
  ) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, Person>();
    const [rows, cards, standings] = await Promise.all([
      db.select().from(users).where(inArray(users.id, wanted)),
      scope && profiles
        ? profiles.cards(
            wanted,
            scope.person
              ? {
                  id: scope.person.id,
                  role: scope.person.role,
                  member: letIn(scope),
                }
              : null,
          )
        : undefined,
      scope && levels ? standingsOf(db, wanted, { now: now() }) : undefined,
    ]);
    return new Map(
      rows.map((row): [string, Person] => {
        const card = cards?.get(row.id);
        const level = standings?.get(row.id)?.level;
        return [
          row.id,
          {
            ...row,
            ...(card
              ? { name: card.name, image: card.avatar, path: card.path }
              : {}),
            ...(level ? { level } : {}),
          },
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
      ...(person.level ? { level: person.level } : {}),
      role:
        person.role === "admin"
          ? "admin"
          : moderatesIn(scope.moderators, person.id, spaceId)
            ? "moderator"
            : "member",
    };
  }

  /** How a post shows as taken out: deleted, hidden, or held. */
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
    if (post.heldAt)
      return {
        kind: "held" as const,
        at: post.heldAt.toISOString(),
        restoreUntil: null,
      };
    return null;
  }

  /** What the viewer sees marked: everything for a moderator, their own held post otherwise. */
  function removedFor(
    scope: CommunityScope,
    post: PostRow,
    moderator: boolean,
  ) {
    if (moderator) return removedOf(post);
    return post.heldAt && post.authorId === scope.person?.id
      ? removedOf(post)
      : null;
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
        space: spaceRef(row.spaceId, space),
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
        removed: removedFor(
          scope,
          row,
          !!scope.byId.get(row.spaceId)?.moderator,
        ),
        poll: row.poll != null,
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

  /** A chat page's cursor: messages written before this one. */
  function chatBefore(cursor: string | undefined): SQL | undefined {
    if (!cursor) return undefined;
    const [at, id] = cursor.split("|");
    const when = at ? new Date(at) : null;
    if (!when || Number.isNaN(when.getTime()) || !id)
      throw fail(400, "Those messages can't be found. Reload the page.");
    return or(
      lt(communityPosts.createdAt, when),
      and(eq(communityPosts.createdAt, when), lt(communityPosts.id, id)),
    );
  }

  /** Chat messages as a chat space shows them, with their threads' counts. */
  async function chatMessagesOf(
    scope: CommunityScope,
    space: SpaceState,
    rows: PostRow[],
  ): Promise<CommunityChatMessage[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const [people, threads, reactions] = await Promise.all([
      peopleById(
        rows.map((row) => row.authorId),
        scope,
      ),
      db
        .select({
          parentId: communityPosts.parentId,
          count: count(),
          last: sql<string>`max(${communityPosts.createdAt})`,
        })
        .from(communityPosts)
        .where(and(inArray(communityPosts.parentId, ids), visibleSql))
        .groupBy(communityPosts.parentId),
      reactionsOf(scope, ids),
    ]);
    const me = scope.person;
    const writable = !!me && !scope.readOnly;
    return rows.map((row) => {
      const mine = !!me && row.authorId === me.id;
      const thread = threads.find((each) => each.parentId === row.id);
      return {
        id: row.id,
        author: authorOf(
          scope,
          row.authorId ? people.get(row.authorId) : undefined,
          space.row.id,
        ),
        body: row.body,
        createdAt: row.createdAt.toISOString(),
        editedAt: iso(row.editedAt),
        reactions: reactions.get(row.id) ?? [],
        replies: Number(thread?.count ?? 0),
        lastReplyAt: thread?.last ? new Date(thread.last).toISOString() : null,
        pinned: !!row.pinnedAt,
        closed: !!row.closedAt,
        removed: removedFor(scope, row, space.moderator),
        can: {
          edit: writable && mine && !removedNow(row),
          delete: writable && (mine || space.moderator) && !row.deletedAt,
          moderate: writable && space.moderator,
          reply:
            writable &&
            !space.muted &&
            !row.heldAt &&
            !removedNow(row) &&
            (!row.closedAt || space.moderator),
        },
      };
    });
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
   * Each person's setting for one space, in the app and by email; unset is
   * "mentions" for both.
   */
  async function spaceLevels(spaceId: string, userIds: string[]) {
    const rows = userIds.length
      ? await db
          .select()
          .from(communitySpaceSettings)
          .where(
            and(
              eq(communitySpaceSettings.spaceId, spaceId),
              inArray(communitySpaceSettings.userId, userIds),
            ),
          )
      : [];
    const levels = new Map(rows.map((row) => [row.userId, row]));
    return (userId: string) => ({
      app: levels.get(userId)?.app ?? "mentions",
      email: levels.get(userId)?.email ?? "mentions",
    });
  }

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

  /* Part A2: who may write, and telling people ------------------------- */

  /** Refuses a muted member: they read, but don't write here. */
  function assertUnmuted(space: SpaceState) {
    if (space.muted) throw fail(403, space.muted);
  }

  /**
   * Slow mode: a member (not a moderator) waits the space's seconds after
   * their last post or reply in it. Replies count where their thread is.
   */
  async function assertNotSlowed(me: CommunityPerson, space: SpaceState) {
    const seconds = space.row.slowModeSeconds;
    if (!seconds || space.moderator) return;
    const since = new Date(now().getTime() - seconds * 1000);
    const [last] = await db
      .select({ createdAt: communityPosts.createdAt })
      .from(communityPosts)
      .where(
        and(
          eq(communityPosts.authorId, me.id),
          eq(communityPosts.spaceId, space.row.id),
          gt(communityPosts.createdAt, since),
        ),
      )
      .orderBy(desc(communityPosts.createdAt))
      .limit(1);
    if (!last) return;
    const wait = Math.max(
      1,
      Math.ceil(
        (last.createdAt.getTime() + seconds * 1000 - now().getTime()) / 1000,
      ),
    );
    throw fail(
      429,
      `Slow mode is on here: one post or reply every ${slowModeLabel(seconds)}. Try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`,
    );
  }

  /**
   * Whether this post or reply waits for a moderator: "new members' first
   * post held" is on, and they've never had one go live. Moderators and
   * admins never wait.
   */
  async function holds(me: CommunityPerson, space: SpaceState) {
    if (space.moderator) return false;
    const { holdFirstPosts } = await settings();
    if (!holdFirstPosts) return false;
    const [live] = await db
      .select({ id: communityPosts.id })
      .from(communityPosts)
      .where(
        and(eq(communityPosts.authorId, me.id), isNull(communityPosts.heldAt)),
      )
      .limit(1);
    return !live;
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

  /**
   * Closes a post's open reports with what was done, and tells each person
   * who reported it that a moderator acted, or left it up.
   */
  async function settleReports(
    post: PostRow,
    thread: PostRow,
    outcome: "hidden" | "deleted" | "dismissed",
    byId: string,
  ) {
    const settled = await db
      .update(communityReports)
      .set({
        status: outcome === "dismissed" ? "dismissed" : "resolved",
        outcome,
        resolvedBy: byId,
        resolvedAt: now(),
      })
      .where(
        and(
          eq(communityReports.postId, post.id),
          eq(communityReports.status, "open"),
        ),
      )
      .returning({ reporterId: communityReports.reporterId });
    await tellOutcome(
      settled.map((row) => row.reporterId),
      post,
      thread,
      outcome === "dismissed" ? "report_dismissed" : "report_acted",
      byId,
    );
    return settled.length;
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

  /** A member's own settings for every space they've set one for. */
  async function spaceLevelsOf(userId: string) {
    const rows = await db
      .select()
      .from(communitySpaceSettings)
      .where(eq(communitySpaceSettings.userId, userId));
    return new Map(
      rows.map((row) => [
        row.spaceId,
        {
          app: row.app as CommunityNoticeLevel,
          email: row.email as CommunityNoticeLevel,
        },
      ]),
    );
  }

  /**
   * A post a moderator of its space is about to act on from the queue:
   * unseen unless they can read the space, refused unless they moderate it.
   */
  async function moderatedPost(
    scope: CommunityScope,
    postId: string,
    action: string,
    refusal: string,
  ) {
    const me = signedIn(scope);
    const found = await located(postId);
    if (!found) throw notFound();
    const { post, thread } = found;
    const details = { postId, spaceId: thread.spaceId, action };
    const space = scope.byId.get(thread.spaceId);
    if (!space?.open) throw unseen(scope, details);
    if (!space.moderator) throw new CommunityRefusal(refusal, details);
    return { me, post, thread, space };
  }

  /* Part A2: the moderation queue -------------------------------------- */

  /** The spaces this person moderates and can read. */
  const moderatedIds = (scope: CommunityScope) =>
    scope.spaces
      .filter((space) => space.moderator && space.open)
      .map((space) => space.row.id);

  /** Whether they moderate every space at once: an admin, or a moderator of all. */
  const moderatesAll = (scope: CommunityScope) =>
    !!scope.person &&
    (scope.viewer.staff ||
      scope.moderators.some(
        (row) => row.userId === scope.person?.id && row.spaceId === null,
      ));

  /** Posts with open reports, and held posts, in these spaces. */
  async function waiting(spaceIds: string[]) {
    if (!spaceIds.length) return { reports: [], held: [] };
    const thread = alias(communityPosts, "thread");
    const [reports, held] = await Promise.all([
      db
        .select({ report: communityReports, post: communityPosts, thread })
        .from(communityReports)
        .innerJoin(
          communityPosts,
          eq(communityPosts.id, communityReports.postId),
        )
        .leftJoin(thread, eq(thread.id, communityPosts.parentId))
        .where(
          and(
            eq(communityReports.status, "open"),
            inArray(
              sql`coalesce(${thread.spaceId}, ${communityPosts.spaceId})`,
              spaceIds,
            ),
          ),
        )
        .orderBy(asc(communityReports.createdAt))
        .limit(500),
      db
        .select()
        .from(communityPosts)
        .where(
          and(
            isNotNull(communityPosts.heldAt),
            isNull(communityPosts.deletedAt),
            inArray(communityPosts.spaceId, spaceIds),
          ),
        )
        .orderBy(asc(communityPosts.heldAt))
        .limit(100),
    ]);
    return { reports, held };
  }

  /**
   * PRD 124: the waiting requests to join this person decides: the
   * community's for an admin, and those for the spaces they moderate.
   * Null: none.
   */
  function joinsDecided(scope: CommunityScope) {
    const r = communityJoinRequests;
    const spaceIds = moderatedIds(scope);
    const which = [
      ...(scope.viewer.staff ? [isNull(r.spaceId)] : []),
      ...(spaceIds.length ? [inArray(r.spaceId, spaceIds)] : []),
    ];
    return which.length ? and(eq(r.status, "pending"), or(...which)) : null;
  }

  /**
   * PRD 124: approval is coming on for the community (null) or a space.
   * Whoever already takes part is let in: for the community, anyone who's
   * visited it; for a space, anyone who's posted, replied, read, reacted,
   * followed it or answered one of its events, and every visitor who can
   * read it now (its feed's readers leave no trace of their own). Their
   * rows are marked read, emailed and pushed, so nobody is told.
   */
  async function letInExisting(spaceId: string | null) {
    const at = now();
    const letIn = (who: SQL) =>
      db.execute(sql`
        insert into community_join_requests
          (id, user_id, space_id, status, source, answers, decided_at, read_at, emailed_at, pushed_at, created_at)
        select gen_random_uuid()::text, who.user_id, ${spaceId}, 'approved', 'existing', '[]'::jsonb, ${at}, ${at}, ${at}, ${at}, ${at}
        from (${who}) as who
        where not exists (
          select 1 from community_join_requests j
          where j.user_id = who.user_id
            and j.space_id is not distinct from ${spaceId}
            and j.status in ('pending', 'approved')
        )
        on conflict do nothing`);
    if (spaceId === null) {
      await letIn(sql`select v.user_id from community_visits v`);
      return;
    }
    const inSpace = sql`coalesce(t.space_id, p.space_id) = ${spaceId}`;
    await letIn(sql`
      select p.author_id as user_id from community_posts p
        left join community_posts t on t.id = p.parent_id
        where ${inSpace} and p.author_id is not null
      union
      select r.user_id from community_reads r
        join community_posts p on p.id = r.post_id
        left join community_posts t on t.id = p.parent_id
        where ${inSpace}
      union
      select x.user_id from community_reactions x
        join community_posts p on p.id = x.post_id
        left join community_posts t on t.id = p.parent_id
        where ${inSpace}
      union
      select f.user_id from community_space_settings f where f.space_id = ${spaceId}
      union
      select e.user_id from community_event_rsvps e
        join community_events ev on ev.id = e.event_id
        where ev.space_id = ${spaceId}
      union
      select e.user_id from community_event_series_rsvps e
        join community_event_series es on es.id = e.series_id
        where es.space_id = ${spaceId}`);
    // Visitors who can read it now, by its rule as it stands (before the
    // save), and the community's approval if that's on.
    const scope = await scopeFor(null);
    const space = scope.byId.get(spaceId);
    if (!space) return;
    const left = await db
      .select({ userId: communityVisits.userId })
      .from(communityVisits)
      .where(
        sql`not exists (
          select 1 from community_join_requests j
          where j.user_id = ${communityVisits.userId}
            and j.space_id = ${spaceId}
            and j.status in ('pending', 'approved')
        )`,
      );
    const readers: string[] = [];
    for (let from = 0; from < left.length; from += 20) {
      const chunk = left.slice(from, from + 20);
      const reads = await Promise.all(
        chunk.map((row) => readsSpace(scope, row.userId, space)),
      );
      readers.push(
        ...chunk.filter((_, index) => reads[index]).map((row) => row.userId),
      );
    }
    if (readers.length)
      await letIn(sql`select unnest(${sql.param(readers)}::text[]) as user_id`);
  }

  /** PRD 124: approval went off: whoever was waiting is let in, and told. */
  async function letInWaiting(spaceId: string | null) {
    const r = communityJoinRequests;
    await db
      .update(r)
      .set({ status: "approved", decidedAt: now(), decidedBy: null })
      .where(
        and(
          eq(r.status, "pending"),
          spaceId === null ? isNull(r.spaceId) : eq(r.spaceId, spaceId),
        ),
      );
  }

  /** How many items wait in their queue: reported posts, held posts and requests to join. */
  async function queueCount(scope: CommunityScope) {
    const spaceIds = moderatedIds(scope);
    const joins = joinsDecided(scope);
    if (!spaceIds.length && !joins) return 0;
    const thread = alias(communityPosts, "thread");
    const [[reported], [held], [asking], messages] = await Promise.all([
      db
        .select({
          count: sql<number>`count(distinct ${communityReports.postId})::int`,
        })
        .from(communityReports)
        .innerJoin(
          communityPosts,
          eq(communityPosts.id, communityReports.postId),
        )
        .leftJoin(thread, eq(thread.id, communityPosts.parentId))
        .where(
          and(
            eq(communityReports.status, "open"),
            inArray(
              sql`coalesce(${thread.spaceId}, ${communityPosts.spaceId})`,
              spaceIds,
            ),
          ),
        ),
      db
        .select({ count: count() })
        .from(communityPosts)
        .where(
          and(
            isNotNull(communityPosts.heldAt),
            isNull(communityPosts.deletedAt),
            inArray(communityPosts.spaceId, spaceIds),
          ),
        ),
      joins
        ? db.select({ count: count() }).from(communityJoinRequests).where(joins)
        : [{ count: 0 }],
      // Reported direct messages (PRD 118, part A), for those who see them.
      moderatesAll(scope) ? openMessageReports(db) : 0,
    ]);
    return (
      Number(reported?.count ?? 0) +
      Number(held?.count ?? 0) +
      Number(asking?.count ?? 0) +
      messages
    );
  }

  /**
   * The posts with the most real activity since `since`: replies count
   * twice, reactions once, and a post made in the window once more. Replies
   * by someone the demo seed made up (a `sample_` id) don't count.
   */
  async function topPosts(
    spaceIds: string[],
    since: Date,
    { exclude, limit = 5 }: { exclude?: string; limit?: number } = {},
  ) {
    if (!spaceIds.length) return [];
    // Spelled out with table names: drizzle leaves columns unqualified in a
    // single-table select list, which would point these at the inner table.
    const at = since.toISOString();
    const replies = sql<number>`(select count(*)::int from community_posts reply where reply.parent_id = community_posts.id and reply.created_at > ${at} and reply.hidden_at is null and reply.deleted_at is null and reply.held_at is null and not starts_with(coalesce(reply.author_id, ''), ${sampleDataPrefix}))`;
    const reactions = sql<number>`(select count(*)::int from community_reactions reaction where reaction.post_id = community_posts.id and reaction.created_at > ${at})`;
    const rows = await db
      .select({ post: communityPosts, replies, reactions })
      .from(communityPosts)
      .where(
        and(
          isNull(communityPosts.parentId),
          inArray(communityPosts.spaceId, spaceIds),
          visibleSql,
          gt(communityPosts.activityAt, since),
          exclude
            ? or(
                isNull(communityPosts.authorId),
                ne(communityPosts.authorId, exclude),
              )
            : undefined,
        ),
      )
      .orderBy(
        desc(
          sql`${replies} * 2 + ${reactions} + case when ${communityPosts.createdAt} > ${at} then 1 else 0 end`,
        ),
        desc(communityPosts.activityAt),
      )
      .limit(limit);
    return rows.map((row) => ({
      ...row,
      replies: Number(row.replies),
      reactions: Number(row.reactions),
    }));
  }

  /** Top posts as a digest or summary lists them, with addresses. */
  async function digestList(
    rows: Awaited<ReturnType<typeof topPosts>>,
    slugOf: (spaceId: string) => { slug: string; name: string } | undefined,
  ) {
    const [{ path }, people] = await Promise.all([
      settings(),
      peopleById(rows.map((row) => row.post.authorId)),
    ]);
    return rows.map(({ post, replies, reactions }) => {
      const space = slugOf(post.spaceId);
      return {
        id: post.id,
        space: space?.name ?? "",
        title: titleOf(post),
        excerpt: communityExcerpt(post.body, 200),
        author:
          (post.authorId ? people.get(post.authorId)?.name : undefined) ??
          "Former member",
        replies,
        reactions,
        href: communityHref.post(path, space?.slug ?? "", post.id),
      };
    });
  }

  /**
   * Who may do what with a post's poll (PRD 120): vote as a reaction is
   * made (signed in, not read-only, not muted, the post live and
   * approved). The space's moderators see the counts and who voted; the
   * read-only demo sees the counts, never who. Its author or a moderator
   * may close it.
   */
  function pollReaderOf(
    scope: CommunityScope,
    space: SpaceState,
    thread: PostRow,
  ): PollReader {
    const me = scope.person;
    const seen = {
      team: space.moderator || scope.readOnly,
      people: space.moderator && !scope.readOnly,
      canClose:
        !!me &&
        !scope.readOnly &&
        (space.moderator || thread.authorId === me.id),
    };
    if (!me) return { ...seen, voter: null, refusal: "Sign in to vote." };
    const refusal = scope.readOnly
      ? "This account can read the community but not vote in it."
      : removedNow(thread)
        ? "This post was removed."
        : thread.heldAt
          ? "This post is waiting for a moderator. Voting opens once it's approved."
          : space.muted;
    return { ...seen, voter: memberVoter(me.id), refusal };
  }

  /** A post's poll and what's needed to judge it: a thread, never a reply. */
  async function pollAt(scope: CommunityScope, postId: string) {
    const found = await seenPost(scope, postId);
    const poll = found.post.parentId ? null : readPoll(found.post.poll);
    if (!poll) throw fail(404, "This post has no poll");
    return { ...found, poll };
  }

  /** A poll to keep from what was sent, refusing a closing time already past. */
  function newPoll(input: PollSettings | null): Poll | null {
    if (!input) return null;
    if (pollClosed(input, now()))
      throw fail(400, "Choose a closing time in the future");
    return settlePoll(input, null);
  }

  /** A draft as publishing needs it: its space's address and its words. */
  async function readDraft(id: string) {
    const [row] = await db
      .select({ draft: communityDrafts, slug: communitySpaces.slug })
      .from(communityDrafts)
      .innerJoin(
        communitySpaces,
        eq(communitySpaces.id, communityDrafts.spaceId),
      )
      .where(eq(communityDrafts.id, id));
    if (!row) throw fail(404, "That draft isn't here any more");
    return { ...row.draft, slug: row.slug };
  }

  return {
    settings,
    scopeFor,
    /**
     * Someone's scope for a real-time check, built at most every two
     * seconds per person (an event's live room, PRD 118 part C).
     */
    hearingScope,
    /** People as authors in a space: badges, levels and profiles as shown. */
    async authors(
      scope: CommunityScope,
      ids: readonly (string | null)[],
      spaceId: string,
    ) {
      const people = await peopleById(ids, scope);
      return (id: string | null) =>
        authorOf(scope, id ? people.get(id) : undefined, spaceId);
    },
    /**
     * Whether someone's next words in a space wait for a moderator: "Hold
     * new members' first post" is on and none of theirs has gone live. An
     * event's live room refuses them until one has.
     */
    firstPostWaits: holds,

    /**
     * Whether the site can send email, once the newsletter is made; the
     * real-time channel, once it's made, for chat spaces' live events and
     * who may hear them.
     */
    connect(more: {
      mailReady?: () => Promise<boolean>;
      realtime?: Pick<Realtime, "publish" | "authorise">;
    }) {
      if (more.mailReady) mailReady = more.mailReady;
      if (more.realtime) {
        liveChannel = more.realtime;
        more.realtime.authorise("space", hearsChat);
      }
    },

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
      const [{ path }, groups, visit, queue] = await Promise.all([
        settings(),
        db
          .select({ id: communityGroups.id, name: communityGroups.name })
          .from(communityGroups)
          .orderBy(asc(communityGroups.position), asc(communityGroups.name)),
        visitOf(me),
        moderatesSomewhere(scope) ? queueCount(scope) : null,
      ]);
      const unread = new Map<string, number>();
      let freshCount = 0;
      const postIds = postSpaceIds(scope);
      const chatIds = scope.openIds.filter((id) => !postIds.includes(id));
      if (me && visit && scope.openIds.length) {
        const byOthers = or(
          isNull(communityPosts.authorId),
          ne(communityPosts.authorId, me),
        );
        const [rows, chatRows, [fresh]] = await Promise.all([
          postIds.length
            ? db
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
                    inArray(communityPosts.spaceId, postIds),
                    visibleSql,
                    sql`${communityPosts.activityAt} > coalesce(${communityReads.readAt}, ${visit.firstAt})`,
                  ),
                )
                .groupBy(communityPosts.spaceId)
            : [],
          // A chat space's: others' messages since they last read it.
          chatIds.length
            ? db
                .select({ spaceId: communityPosts.spaceId, count: count() })
                .from(communityPosts)
                .leftJoin(
                  communityChatReads,
                  and(
                    eq(communityChatReads.spaceId, communityPosts.spaceId),
                    eq(communityChatReads.userId, me),
                  ),
                )
                .where(
                  and(
                    isNull(communityPosts.parentId),
                    inArray(communityPosts.spaceId, chatIds),
                    visibleSql,
                    byOthers,
                    sql`${communityPosts.createdAt} > coalesce(${communityChatReads.readAt}, ${visit.firstAt})`,
                  ),
                )
                .groupBy(communityPosts.spaceId)
            : [],
          visit.previousAt && postIds.length
            ? db
                .select({ count: count() })
                .from(communityPosts)
                .where(
                  and(
                    isNull(communityPosts.parentId),
                    inArray(communityPosts.spaceId, postIds),
                    visibleSql,
                    gt(communityPosts.createdAt, visit.previousAt),
                    byOthers,
                  ),
                )
            : [],
        ]);
        for (const row of [...rows, ...chatRows])
          unread.set(row.spaceId, Number(row.count));
        freshCount = Number(fresh?.count ?? 0);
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
          lock: space.open ? null : lockOf(scope, space),
          canPost: space.canPost,
          postNote: space.open ? space.muted : null,
          moderator: space.moderator,
          unread: unread.get(space.row.id) ?? 0,
          slowModeSeconds: space.row.slowModeSeconds,
          join: space.join,
        })),
        freshCount,
        lastVisitAt: iso(visit?.previousAt),
        queue,
        join: scope.join,
      };
    },

    async feed(
      scope: CommunityScope,
      query: { space?: string; cursor?: string },
    ): Promise<CommunityFeed> {
      const space = query.space ? openSpace(scope, query.space) : null;
      const ids = space ? [space.row.id] : postSpaceIds(scope);
      if (!ids.length) return { posts: [], pinned: [], next: null };
      const at = now();
      const shows = space?.moderator
        ? moderatorSees(at)
        : or(visibleSql, ownHeldSql(scope.person?.id));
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
      const kept = readPoll(post.poll);
      const [replyRows, poll] = await Promise.all([
        db
          .select()
          .from(communityPosts)
          .where(
            and(
              eq(communityPosts.parentId, post.id),
              space.moderator
                ? moderatorSees(at)
                : or(visibleSql, ownHeldSql(me?.id)),
            ),
          )
          .orderBy(asc(communityPosts.createdAt), asc(communityPosts.id))
          .limit(communityLimits.replies),
        kept ? polls.view(kept, pollReaderOf(scope, space, post)) : null,
      ]);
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
      const held = !!post.heldAt;
      const canReply =
        writable &&
        space.open &&
        !space.muted &&
        !held &&
        (!closed || space.moderator);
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
          removed: removedFor(scope, row, space.moderator),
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
        poll,
        replyNote: canReply
          ? null
          : !me
            ? "Sign in to reply."
            : scope.readOnly
              ? "This account can read the community but not post in it."
              : space.muted
                ? space.muted
                : held
                  ? "This post is waiting for a moderator. Replies open once it's approved."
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
        { levels: false },
      );
      return {
        hits: shown.map(({ post, threadTitle, threadBody, threadSpaceId }) => {
          const spaceId = threadSpaceId ?? post.spaceId;
          const space = scope.byId.get(spaceId);
          return {
            postId: post.parentId ?? post.id,
            replyId: post.parentId ? post.id : null,
            space: spaceRef(spaceId, space),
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

    /**
     * A chat space's messages (PRD 118, part B): the newest page, oldest
     * first, or the page before `before`. Held, hidden and deleted ones
     * show as the feed's do: to the space's moderators, and a held one to
     * its author.
     */
    async chat(
      scope: CommunityScope,
      slug: string,
      query: { before?: string },
    ): Promise<CommunityChat> {
      const space = openSpace(scope, slug);
      if (!isChat(space)) throw fail(404, "This space isn't a chat");
      const me = scope.person;
      const at = now();
      const base = and(
        isNull(communityPosts.parentId),
        eq(communityPosts.spaceId, space.row.id),
        space.moderator
          ? moderatorSees(at)
          : or(visibleSql, ownHeldSql(me?.id)),
      );
      const [rows, pinnedRows, [read], visit] = await Promise.all([
        db
          .select()
          .from(communityPosts)
          .where(and(base, chatBefore(query.before)))
          .orderBy(desc(communityPosts.createdAt), desc(communityPosts.id))
          .limit(communityLimits.chatPage + 1),
        // What's pinned is what members see, for moderators too.
        query.before
          ? []
          : db
              .select()
              .from(communityPosts)
              .where(
                and(
                  isNull(communityPosts.parentId),
                  eq(communityPosts.spaceId, space.row.id),
                  visibleSql,
                  isNotNull(communityPosts.pinnedAt),
                ),
              )
              .orderBy(desc(communityPosts.pinnedAt)),
        me
          ? db
              .select({ readAt: communityChatReads.readAt })
              .from(communityChatReads)
              .where(
                and(
                  eq(communityChatReads.userId, me.id),
                  eq(communityChatReads.spaceId, space.row.id),
                ),
              )
          : [],
        visitOf(me?.id),
      ]);
      const page = rows.slice(0, communityLimits.chatPage).reverse();
      const oldest = page[0];
      const [messages, pinned, names] = await Promise.all([
        chatMessagesOf(scope, space, page),
        chatMessagesOf(scope, space, pinnedRows),
        namesIn([...page, ...pinnedRows].map((row) => row.id)),
      ]);
      return {
        messages,
        pinned,
        older:
          rows.length > communityLimits.chatPage && oldest
            ? `${oldest.createdAt.toISOString()}|${oldest.id}`
            : null,
        names,
        readAt: iso(read?.readAt ?? visit?.firstAt),
        note: space.canPost
          ? null
          : !me
            ? "Sign in to write here."
            : scope.readOnly
              ? "This account can read the community but not post in it."
              : (space.muted ?? "You can't write in this space."),
      };
    },

    /** Marks a chat space read up to now. */
    async readChat(scope: CommunityScope, slug: string) {
      const me = signedIn(scope);
      const space = openSpace(scope, slug);
      if (!isChat(space)) throw fail(404, "This space isn't a chat");
      const at = now();
      await db
        .insert(communityChatReads)
        .values({ userId: me.id, spaceId: space.row.id, readAt: at })
        .onConflictDoUpdate({
          target: [communityChatReads.userId, communityChatReads.spaceId],
          set: { readAt: at },
        });
    },

    /* Writing ------------------------------------------------------------ */

    async createPost(
      scope: CommunityScope,
      slug: string,
      input: Required<Omit<CommunityPostInput, "link" | "poll">> & {
        link: string | null;
        poll: PollSettings | null;
      },
    ) {
      const me = signedIn(scope);
      const space = openSpace(scope, slug);
      if (!scope.readOnly) assertUnmuted(space);
      if (!space.canPost)
        throw fail(
          403,
          space.row.type === "announcements"
            ? "Only moderators and admins post in announcements. You can reply to them."
            : "You can't post in this space.",
        );
      if (isChat(space)) {
        if (input.title || input.link)
          throw fail(
            400,
            "A chat message has no title or link preview: put it all in the message",
          );
        if (input.poll) throw fail(400, "A chat message can't have a poll");
        assertChatBody(space, input.body);
      } else if (needsTitle(space) && !input.title)
        throw fail(400, "Give the post a title");
      const poll = newPoll(input.poll ?? null);
      await assertNotSlowed(me, space);
      const held = await holds(me, space);
      const readers = await mentionPlan(scope, space, input.body, {
        budget: !held,
      });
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
          poll,
          question:
            space.row.type !== "announcements" &&
            !isChat(space) &&
            input.question,
          heldAt: held ? at : null,
          activityAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!post) throw new Error("The new post wasn't returned");
      await markRead(me.id, post.id);
      // A held post tells no one until a moderator approves it.
      if (!held) await announce(scope, space, post, post, readers);
      // Held, it still shows to its author and the moderators.
      await chatChanged(space, post.id);
      return { id: post.id, space: space.row.slug, held };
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
      if (isChat(space)) {
        if (input.title || typeof input.link === "string")
          throw fail(
            400,
            "A chat message has no title or link preview: put it all in the message",
          );
        assertChatBody(space, input.body);
      } else if (top && needsTitle(space) && !(input.title ?? post.title))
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
      // A held post's mentions are told when a moderator approves it.
      if (!updated.heldAt && !thread.heldAt)
        await recordMentions(me.id, updated, thread.id, readers);
      await chatChanged(space, thread.id);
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
      if (post.heldAt)
        throw fail(409, "This post is waiting for a moderator to approve it");
      if (!scope.readOnly) assertUnmuted(space);
      if (post.closedAt && !space.moderator)
        throw fail(409, "This post is closed to new replies");
      assertChatBody(space, input.body);
      await assertNotSlowed(me, space);
      const held = await holds(me, space);
      let quoted: PostRow | null = null;
      if (input.quoteId) {
        quoted = await findPost(input.quoteId);
        if (!quoted || quoted.parentId !== post.id || removedNow(quoted))
          throw fail(400, "The reply you quoted isn't in this thread any more");
      }
      let readers = await mentionPlan(scope, space, input.body, {
        budget: !held,
      });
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
            heldAt: held ? at : null,
            activityAt: at,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
        // A held reply moves the thread on when it's approved.
        if (!held)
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
      if (!held) await announce(scope, into, reply, post, readers);
      await chatChanged(into, post.id);
      return { id: reply.id, postId: post.id, held };
    },

    /* PRD 120: polls ------------------------------------------------------ */

    /**
     * Votes in a post's poll, in place of this member's earlier vote: no
     * choices takes it back. Refused once it closes, on a removed or held
     * post, and while the member is muted in the space.
     */
    async votePoll(scope: CommunityScope, postId: string, choices: string[]) {
      signedIn(scope);
      const { thread, space, poll } = await pollAt(scope, postId);
      return polls.vote(
        poll,
        pollReaderOf(scope, space, thread),
        choices,
        "web",
      );
    },

    /** Closes a post's poll now: its author or the space's moderators. */
    async closePoll(scope: CommunityScope, postId: string) {
      signedIn(scope);
      const { thread, space, poll } = await pollAt(scope, postId);
      const reader = pollReaderOf(scope, space, thread);
      if (!reader.canClose)
        throw fail(
          403,
          scope.readOnly
            ? "This account can't change polls"
            : "Only the post's author or a moderator can close its poll",
        );
      let closed = poll;
      if (!pollClosed(poll, now())) {
        closed = { ...poll, closesAt: now().toISOString() };
        await db
          .update(communityPosts)
          .set({ poll: closed })
          .where(eq(communityPosts.id, thread.id));
      }
      return polls.view(closed, reader);
    },

    /**
     * A poll's results for the space's moderators: counts per answer and,
     * unless the poll is anonymous, who chose each. The read-only demo
     * gets the counts.
     */
    async pollTally(scope: CommunityScope, postId: string) {
      const { thread, space, poll } = await pollAt(scope, postId);
      if (!space.moderator && !scope.readOnly)
        throw fail(403, "Only the space's moderators see who voted");
      const tally = await polls.tally(poll, {
        people: !scope.readOnly && !poll.anonymous,
        via: false,
      });
      return { tally, post: { id: thread.id, authorId: thread.authorId } };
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
      if (post.heldAt || thread.heldAt)
        throw fail(409, "This is waiting for a moderator to approve it");
      assertUnmuted(space);
      let changed = false;
      if (!on) {
        const removed = await db
          .delete(communityReactions)
          .where(
            and(
              eq(communityReactions.postId, post.id),
              eq(communityReactions.userId, me.id),
              eq(communityReactions.reaction, key),
            ),
          )
          .returning({ postId: communityReactions.postId });
        changed = removed.length > 0;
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
        changed = added.length > 0;
        // Reactions to one post group into one unread notification.
        if (
          added.length &&
          post.authorId &&
          post.authorId !== me.id &&
          (await spaceLevels(space.row.id, [post.authorId]))(post.authorId)
            .app !== "none" &&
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
      if (changed) {
        // Part C: what the author's posts earned is counted again.
        await markStale(db, [post.authorId]);
        await chatChanged(space, thread.id);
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
      // Marking the same reply again keeps when it was first marked, the
      // date its points count from (part C).
      if (replyId !== post.answerId) {
        await db
          .update(communityPosts)
          .set({ answerId: replyId, answeredAt: replyId ? now() : null })
          .where(eq(communityPosts.id, post.id));
        // The old answer's author and the new one's are counted again.
        await markPostsStale(db, [post.answerId, replyId]);
      }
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
      // Part C: a post taken down or brought back takes or gives back what
      // it (and, for a thread, its replies) earned.
      if ("deletedAt" in set || "hiddenAt" in set)
        await markPostsStale(db, [post.id]);
      const asModerator = space.moderator && !(action === "delete" && author);
      // A moderator taking someone's post down settles its reports, and
      // tells its author and the people who reported it.
      if (asModerator && (action === "hide" || action === "delete")) {
        const outcome = action === "hide" ? "hidden" : "deleted";
        await settleReports(post, thread, outcome, me.id);
        await tellOutcome(post.authorId, post, thread, outcome, me.id);
      }
      await chatChanged(space, thread.id);
      return { asModerator };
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
        // A chat message is a line in a conversation, not a post to file
        // elsewhere, and a post isn't one.
        if (isChat(from) || isChat(to))
          throw fail(
            400,
            isChat(from)
              ? "A chat message stays in its chat space"
              : "A post can't move into a chat space",
          );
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
    /** Admins and moderators of every space: who sees reported messages. */
    moderatesAll,

    /* Part A2: held posts ------------------------------------------------- */

    /**
     * Approves a held post or reply: it goes live, the thread moves on, and
     * the people it's about are told, as if it had just been written.
     */
    async approve(scope: CommunityScope, postId: string) {
      const { me, post, thread, space } = await moderatedPost(
        scope,
        postId,
        "approve",
        "Only this space's moderators can approve posts",
      );
      if (removedNow(post)) throw fail(409, "This was removed");
      if (!post.heldAt) return { asModerator: true };
      if (post.parentId && thread.heldAt)
        throw fail(409, "Approve the post this reply is on first");
      const at = now();
      const [live] = await db
        .update(communityPosts)
        .set({ heldAt: null, activityAt: at, updatedAt: at })
        .where(
          and(eq(communityPosts.id, post.id), isNotNull(communityPosts.heldAt)),
        )
        .returning();
      if (!live) return { asModerator: true };
      await markPostsStale(db, [post.id]);
      if (post.parentId)
        await db
          .update(communityPosts)
          .set({ activityAt: at })
          .where(eq(communityPosts.id, thread.id));
      const readers = live.authorId
        ? await mentionPlan(scope, space, live.body, {
            budget: false,
            actorId: live.authorId,
          })
        : [];
      await announce(
        scope,
        space,
        live,
        post.parentId ? thread : live,
        readers,
      );
      await tellOutcome(live.authorId, live, thread, "approved", me.id);
      await chatChanged(space, thread.id);
      return { asModerator: true };
    },

    /** Declines a held post or reply: deleted (restorable for 30 days), its author told. */
    async decline(scope: CommunityScope, postId: string) {
      const { me, post, thread, space } = await moderatedPost(
        scope,
        postId,
        "decline",
        "Only this space's moderators can decline posts",
      );
      if (!post.heldAt || post.deletedAt) return { asModerator: true };
      const at = now();
      await db
        .update(communityPosts)
        .set({ deletedAt: at, deletedBy: me.id, updatedAt: at })
        .where(eq(communityPosts.id, post.id));
      await markPostsStale(db, [post.id]);
      await settleReports(post, thread, "deleted", me.id);
      await tellOutcome(post.authorId, post, thread, "declined", me.id);
      await chatChanged(space, thread.id);
      return { asModerator: true };
    },

    /* PRD 124, part A: asking to join ------------------------------------- */

    /**
     * Asks to join the community (no slug) or a space, answering its
     * questions. The request waits for an admin (the community's) or the
     * space's moderators; after a decline they can ask again in
     * `joinRetryDays`.
     */
    async askToJoin(
      scope: CommunityScope,
      slug: string | null,
      input: JoinRequestInput,
    ): Promise<JoinState> {
      const me = signedIn(scope);
      if (scope.banned) throw fail(403, bannedText);
      let state = scope.join;
      let spaceId: string | null = null;
      if (slug === null) {
        if (!state)
          throw fail(409, "You can take part in the community already");
      } else {
        const space = scope.bySlug.get(slug);
        if (!space) throw fail(404, "There's no space at that address");
        // The community's own approval comes first.
        if (state) throw fail(403, lockOf(scope, space));
        state = space.join;
        if (!state)
          throw space.open
            ? fail(409, "You can take part in this space already")
            : fail(403, lockOf(scope, space));
        spaceId = space.row.id;
      }
      if (state.status !== "none")
        throw fail(409, joinLockText(state, spaceId ? "space" : "community"));
      const checked = joinAnswersFor(state.questions, input);
      if ("problem" in checked) throw fail(400, checked.problem);
      const at = now();
      try {
        await db.insert(communityJoinRequests).values({
          id: crypto.randomUUID(),
          userId: me.id,
          spaceId,
          status: "pending",
          source: "asked",
          answers: checked.answers,
          createdAt: at,
        });
      } catch (error) {
        if (isUniqueViolation(error))
          throw fail(409, "You've asked already: it's waiting for approval");
        throw error;
      }
      return {
        questions: state.questions,
        status: "pending",
        askedAt: at.toISOString(),
        retryAt: null,
      };
    },

    /**
     * Approves or declines a request to join: the community's by an admin,
     * a space's by its moderators or an admin. They hear in the bell, by
     * email and by push (from the request's row).
     */
    async decideJoin(scope: CommunityScope, id: string, action: JoinDecision) {
      const me = signedIn(scope);
      const r = communityJoinRequests;
      const gone = "That request isn't here any more";
      const [row] = await db.select().from(r).where(eq(r.id, id));
      if (!row) throw fail(404, gone);
      const details = {
        userId: row.userId,
        spaceId: row.spaceId,
        action: `join_${action}`,
      };
      const space = row.spaceId ? scope.byId.get(row.spaceId) : null;
      const decides = row.spaceId
        ? !!space?.open && space.moderator
        : scope.viewer.staff;
      if (!decides) {
        // Someone who moderates nowhere isn't told it exists.
        if (!moderatesSomewhere(scope)) throw fail(404, gone);
        if (row.spaceId && !space?.open)
          throw new CommunityRefusal(gone, details, 404);
        throw new CommunityRefusal(
          row.spaceId
            ? "Only this space's moderators can decide who joins it"
            : "Only admins can decide who joins the community",
          details,
        );
      }
      if (row.status !== "pending")
        throw fail(
          409,
          row.status === "approved"
            ? "That request was approved already"
            : "That request was declined already",
        );
      const status = action === "approve" ? "approved" : "declined";
      const [done] = await db
        .update(r)
        .set({ status, decidedAt: now(), decidedBy: me.id })
        .where(and(eq(r.id, id), eq(r.status, "pending")))
        .returning({ id: r.id });
      if (!done) throw fail(409, "Someone decided that request a moment ago");
      return { userId: row.userId, spaceId: row.spaceId };
    },

    /* Part A2: a member's settings ---------------------------------------- */

    async preferences(scope: CommunityScope): Promise<CommunityPreferences> {
      const me = signedIn(scope);
      const open = scope.spaces.filter((space) => space.open);
      const [{ path }, [saved], levels, ready, [suppressed]] =
        await Promise.all([
          settings(),
          db
            .select()
            .from(communityMemberSettings)
            .where(eq(communityMemberSettings.userId, me.id)),
          spaceLevelsOf(me.id),
          mailReady(),
          db
            .select({ email: schema.newsletterSuppressions.email })
            .from(schema.newsletterSuppressions)
            .where(
              eq(schema.newsletterSuppressions.email, me.email.toLowerCase()),
            )
            .limit(1),
        ]);
      return {
        path,
        readOnly: scope.readOnly,
        email: emailSettingsOf(saved),
        spaces: open.map((space) => ({
          ...spaceRef(space.row.id, space),
          app: levels.get(space.row.id)?.app ?? "mentions",
          email: levels.get(space.row.id)?.email ?? "mentions",
        })),
        sending: ready,
        suppressed: !!suppressed,
      };
    },

    async savePreferences(
      scope: CommunityScope,
      input: CommunityPreferencesInput,
    ) {
      const me = signedIn(scope);
      const at = now();
      if (input.email) {
        const [saved] = await db
          .select()
          .from(communityMemberSettings)
          .where(eq(communityMemberSettings.userId, me.id));
        const next = { ...emailSettingsOf(saved), ...input.email };
        await db
          .insert(communityMemberSettings)
          .values({ userId: me.id, ...next, updatedAt: at })
          .onConflictDoUpdate({
            target: communityMemberSettings.userId,
            set: { ...next, updatedAt: at },
          });
      }
      if (input.spaces?.length) {
        const levels = await spaceLevelsOf(me.id);
        for (const change of input.spaces) {
          const space = scope.byId.get(change.id);
          if (!space?.open)
            throw fail(400, "That space isn't one you can read");
          const next = {
            app: change.app ?? levels.get(change.id)?.app ?? "mentions",
            email: change.email ?? levels.get(change.id)?.email ?? "mentions",
          };
          await db
            .insert(communitySpaceSettings)
            .values({
              userId: me.id,
              spaceId: change.id,
              ...next,
              updatedAt: at,
            })
            .onConflictDoUpdate({
              target: [
                communitySpaceSettings.userId,
                communitySpaceSettings.spaceId,
              ],
              set: { ...next, updatedAt: at },
            });
        }
      }
    },

    /**
     * Turns one kind of community email off for a member, from an email's
     * one-click link: the digest, mention, reply, comment (PRD 101, part
     * B) or event emails, or one space's new posts (back to replies and
     * mentions). Returns what it turned off.
     */
    async turnOff(userId: string, topic: CommunityEmailTopic) {
      const at = now();
      if (topic.startsWith("space:")) {
        const spaceId = topic.slice("space:".length);
        const [space] = await db
          .select({ name: communitySpaces.name })
          .from(communitySpaces)
          .where(eq(communitySpaces.id, spaceId));
        if (space)
          await db
            .insert(communitySpaceSettings)
            .values({
              userId,
              spaceId,
              app: "mentions",
              email: "mentions",
              updatedAt: at,
            })
            .onConflictDoUpdate({
              target: [
                communitySpaceSettings.userId,
                communitySpaceSettings.spaceId,
              ],
              set: {
                email: sql`case when ${communitySpaceSettings.email} = 'all' then 'mentions' else ${communitySpaceSettings.email} end`,
                updatedAt: at,
              },
            });
        return communityEmailTopicSentence(topic, space?.name);
      }
      const change =
        communityEmailTopicOff[topic as keyof typeof communityEmailTopicOff];
      await db
        .insert(communityMemberSettings)
        .values({
          userId,
          ...defaultCommunityEmailSettings,
          ...change,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: communityMemberSettings.userId,
          set: { ...change, updatedAt: at },
        });
      return communityEmailTopicSentence(topic);
    },

    /* Part A2: reports ---------------------------------------------------- */

    /**
     * Reports a post or reply to its space's moderators, once per person
     * while it's open. A space with no moderator of its own sends it
     * straight to admins.
     */
    async report(
      scope: CommunityScope,
      postId: string,
      input: { reason: CommunityReportReason; note: string },
    ) {
      const me = signedIn(scope);
      if (scope.readOnly)
        throw fail(
          403,
          "This account can read the community but not report posts",
        );
      const { post, thread } = await seenPost(scope, postId);
      if (post.authorId === me.id)
        throw fail(
          400,
          "You can't report your own post. Edit or delete it instead.",
        );
      if (removedNow(post))
        throw fail(409, "A moderator already took this down");
      const [recent] = await db
        .select({ count: count() })
        .from(communityReports)
        .where(
          and(
            eq(communityReports.reporterId, me.id),
            gt(
              communityReports.createdAt,
              new Date(now().getTime() - 60 * 60_000),
            ),
          ),
        );
      if (Number(recent?.count ?? 0) >= communityReportLimits.perHour)
        throw fail(
          429,
          "You've reported a lot in the last hour. Try again later.",
        );
      const ownModerator = scope.moderators.some(
        (row) => row.spaceId === thread.spaceId || row.spaceId === null,
      );
      const at = now();
      const made = await db
        .insert(communityReports)
        .values({
          id: crypto.randomUUID(),
          postId: post.id,
          reporterId: me.id,
          reason: input.reason,
          note: input.note,
          escalatedAt: ownModerator ? null : at,
          createdAt: at,
        })
        .onConflictDoNothing()
        .returning({ id: communityReports.id });
      return { already: !made.length };
    },

    /** Leaves a reported post up: its reports close as dismissed, reporters told. */
    async dismissReports(scope: CommunityScope, postId: string) {
      const { me, post, thread } = await moderatedPost(
        scope,
        postId,
        "dismiss",
        "Only this space's moderators can work its reports",
      );
      const settled = await settleReports(post, thread, "dismissed", me.id);
      if (!settled) throw fail(409, "Those reports were already handled");
      return { asModerator: true };
    },

    /**
     * The queue for the spaces this person moderates: reported posts, one
     * item per post with its reasons and notes, and held posts; escalated
     * ones first, then the oldest. With the mutes they can lift.
     */
    async queue(scope: CommunityScope): Promise<CommunityQueue> {
      const me = signedIn(scope);
      const spaceIds = moderatedIds(scope);
      // An admin decides the community's requests with no space open.
      const joinsWhere = joinsDecided(scope);
      if (!spaceIds.length && !joinsWhere)
        throw fail(403, "Only moderators and admins have a moderation queue");
      const everywhere = moderatesAll(scope);
      const [{ reports, held }, { path, escalateHours }, mutes, asking] =
        await Promise.all([
          waiting(spaceIds),
          settings(),
          db
            .select({ mute: communityMutes, name: users.name })
            .from(communityMutes)
            .innerJoin(users, eq(users.id, communityMutes.userId))
            .where(
              and(
                or(
                  isNull(communityMutes.until),
                  gt(communityMutes.until, now()),
                ),
                everywhere
                  ? undefined
                  : inArray(communityMutes.spaceId, spaceIds),
              ),
            )
            .orderBy(desc(communityMutes.createdAt))
            .limit(200),
          joinsWhere
            ? db
                .select()
                .from(communityJoinRequests)
                .where(joinsWhere)
                .orderBy(asc(communityJoinRequests.createdAt))
                .limit(100)
            : [],
        ]);
      const byPost = new Map<string, typeof reports>();
      for (const row of reports) {
        const list = byPost.get(row.post.id) ?? [];
        list.push(row);
        byPost.set(row.post.id, list);
      }
      const threadIds = [
        ...new Set(
          [...reports.map((row) => row.post), ...held]
            .map((post) => post.parentId)
            .filter((id): id is string => !!id),
        ),
      ];
      const [threads, people, askers] = await Promise.all([
        threadIds.length
          ? db
              .select()
              .from(communityPosts)
              .where(inArray(communityPosts.id, threadIds))
          : [],
        peopleById([
          ...reports.map((row) => row.post.authorId),
          ...held.map((p) => p.authorId),
        ]),
        peopleById(
          asking.map((row) => row.userId),
          scope,
          { levels: false },
        ),
      ]);
      const threadOf = new Map(threads.map((row) => [row.id, row]));
      const cutoff = now().getTime() - escalateHours * 60 * 60_000;
      const itemOf = (post: PostRow) => {
        const top = post.parentId ? threadOf.get(post.parentId) : post;
        const space = scope.byId.get(top?.spaceId ?? post.spaceId);
        const author = post.authorId ? people.get(post.authorId) : undefined;
        return {
          id: post.id,
          threadId: top?.id ?? post.id,
          reply: !!post.parentId,
          href: communityHref.post(
            path,
            space?.row.slug ?? "",
            top?.id ?? post.id,
            post.parentId ? post.id : undefined,
          ),
          space: spaceRef(space?.row.id ?? post.spaceId, space),
          title: top ? titleOf(top) : "",
          body: post.body,
          author: (({ id, name, role }) => ({ id, name, role }))(
            authorOf(scope, author, space?.row.id ?? post.spaceId),
          ),
          createdAt: post.createdAt.toISOString(),
          removed: removedOf(post),
        };
      };
      const items: (CommunityQueueItem & { since: number })[] = [];
      for (const rows of byPost.values()) {
        const first = rows[0];
        if (!first) continue;
        const reasons = new Map<CommunityReportReason, number>();
        for (const { report } of rows)
          reasons.set(
            report.reason as CommunityReportReason,
            (reasons.get(report.reason as CommunityReportReason) ?? 0) + 1,
          );
        const firstAt = first.report.createdAt;
        items.push({
          kind: "report",
          post: itemOf(first.post),
          reports: {
            count: rows.length,
            reasons: [...reasons].map(([reason, n]) => ({ reason, count: n })),
            notes: rows
              .map(({ report }) => report.note)
              .filter(Boolean)
              .slice(0, 5),
            firstAt: firstAt.toISOString(),
            escalated:
              rows.some(({ report }) => !!report.escalatedAt) ||
              firstAt.getTime() < cutoff,
          },
          since: firstAt.getTime(),
        });
      }
      for (const post of held)
        items.push({
          kind: "held",
          post: itemOf(post),
          reports: null,
          since: post.heldAt?.getTime() ?? post.createdAt.getTime(),
        });
      items.sort(
        (a, b) =>
          Number(!!b.reports?.escalated) - Number(!!a.reports?.escalated) ||
          a.since - b.since,
      );
      return {
        items: items.slice(0, 100).map(({ since: _since, ...item }) => item),
        joins: asking.map((row) => {
          const person = askers.get(row.userId);
          const space = row.spaceId ? scope.byId.get(row.spaceId) : null;
          return {
            id: row.id,
            person: {
              id: row.userId,
              name: person?.name ?? "Former member",
              path: person?.path ?? null,
            },
            space: space ? spaceRef(space.row.id, space) : null,
            answers: joinAnswersOf(row.answers),
            createdAt: row.createdAt.toISOString(),
          };
        }),
        mutes: mutes.map(({ mute, name }) => {
          const space = mute.spaceId ? scope.byId.get(mute.spaceId) : null;
          return {
            id: mute.id,
            userId: mute.userId,
            name,
            space: space ? spaceRef(space.row.id, space) : null,
            until: iso(mute.until),
            reason: mute.reason,
            createdAt: mute.createdAt.toISOString(),
          };
        }),
        spaces: scope.spaces
          .filter((space) => spaceIds.includes(space.row.id))
          .map((space) => spaceRef(space.row.id, space)),
        everywhere,
        admin: me.role === "admin",
      };
    },

    /* Part A2: mutes and bans --------------------------------------------- */

    /**
     * Mutes a member in one space (its moderators) or every space (a
     * moderator of all, or an admin), for some days or until unmuted. They
     * still read. A new mute replaces one already there.
     */
    async mute(
      scope: CommunityScope,
      input: {
        userId: string;
        spaceId: string | null;
        days: number | null;
        reason: string;
      },
    ) {
      const me = signedIn(scope);
      const details = {
        userId: input.userId,
        spaceId: input.spaceId,
        action: "mute",
      };
      if (input.spaceId) {
        const space = scope.byId.get(input.spaceId);
        if (!space?.moderator)
          throw new CommunityRefusal(
            "Only this space's moderators can mute people in it",
            details,
          );
      } else if (!moderatesAll(scope))
        throw new CommunityRefusal(
          "Only admins and moderators of every space can mute someone everywhere",
          details,
        );
      if (input.userId === me.id) throw fail(400, "You can't mute yourself");
      const [target] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, input.userId));
      if (!target) throw fail(404, "That account isn't here any more");
      if (target.role === "admin") throw fail(409, "Admins can't be muted");
      if (
        scope.moderators.some(
          (row) =>
            row.userId === target.id &&
            (row.spaceId === null || row.spaceId === input.spaceId),
        )
      )
        throw fail(
          409,
          "They moderate there. An admin can change that in Admin → Community.",
        );
      const at = now();
      const until = input.days
        ? new Date(at.getTime() + input.days * 24 * 60 * 60_000)
        : null;
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx
          .delete(communityMutes)
          .where(
            and(
              eq(communityMutes.userId, target.id),
              input.spaceId
                ? eq(communityMutes.spaceId, input.spaceId)
                : isNull(communityMutes.spaceId),
            ),
          );
        await tx.insert(communityMutes).values({
          id,
          userId: target.id,
          spaceId: input.spaceId,
          until,
          reason: input.reason,
          byId: me.id,
          createdAt: at,
        });
      });
      return { id, until: iso(until) };
    },

    async unmute(scope: CommunityScope, muteId: string) {
      signedIn(scope);
      const [mute] = await db
        .select()
        .from(communityMutes)
        .where(eq(communityMutes.id, muteId));
      if (!mute) throw fail(404, "That mute isn't here any more");
      const details = {
        userId: mute.userId,
        spaceId: mute.spaceId,
        action: "unmute",
      };
      const allowed = mute.spaceId
        ? !!scope.byId.get(mute.spaceId)?.moderator
        : moderatesAll(scope);
      if (!allowed)
        throw new CommunityRefusal(
          "Only the moderators who could mute them can unmute them",
          details,
        );
      await db.delete(communityMutes).where(eq(communityMutes.id, muteId));
      return { userId: mute.userId, spaceId: mute.spaceId };
    },

    /**
     * Bans an account from the community (admins only): every space closes
     * to it, and it stops moderating. Its plan, orders and courses are
     * untouched; that's the owner's call, made elsewhere.
     */
    async ban(
      actorId: string,
      input: { userId?: string; email?: string; reason: string },
    ) {
      const [target] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(
          input.userId
            ? eq(users.id, input.userId)
            : eq(users.email, input.email ?? ""),
        );
      if (!target) throw fail(404, "No account has that email");
      if (target.id === actorId) throw fail(400, "You can't ban yourself");
      if (target.role === "admin")
        throw fail(409, "Admins can't be banned. Change their role first.");
      await db.transaction(async (tx) => {
        await tx
          .insert(communityBans)
          .values({
            userId: target.id,
            reason: input.reason,
            byId: actorId,
            createdAt: now(),
          })
          .onConflictDoNothing();
        await tx
          .delete(communityModerators)
          .where(eq(communityModerators.userId, target.id));
      });
      return { userId: target.id };
    },

    async unban(userId: string) {
      const [row] = await db
        .delete(communityBans)
        .where(eq(communityBans.userId, userId))
        .returning({ userId: communityBans.userId });
      if (!row) throw fail(404, "They aren't banned");
    },

    /* Part A2: agents' drafts --------------------------------------------- */

    /** Keeps a post an agent drafted, for an admin to publish as their own. */
    async createDraft(
      actorId: string,
      input: {
        space: string;
        title: string;
        body: string;
        question: boolean;
        poll?: PollSettings | null;
      },
    ) {
      const [space] = await db
        .select()
        .from(communitySpaces)
        .where(eq(communitySpaces.slug, input.space));
      if (!space) throw fail(404, "There's no space at that address");
      if (space.type === "chat")
        throw fail(
          400,
          "A chat space has no drafts: its messages are written as they're sent",
        );
      if (space.type !== "discussion" && !input.title)
        throw fail(400, "Give the post a title: this space's posts need one");
      const [{ count: drafts = 0 } = {}] = await db
        .select({ count: count() })
        .from(communityDrafts);
      if (Number(drafts) >= 50)
        throw fail(
          409,
          "There are 50 drafts waiting. Publish or discard some in Admin → Community first.",
        );
      const at = now();
      const [row] = await db
        .insert(communityDrafts)
        .values({
          id: crypto.randomUUID(),
          spaceId: space.id,
          title: input.title,
          body: input.body,
          question: space.type !== "announcements" && input.question,
          poll: newPoll(input.poll ?? null),
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        })
        .returning({ id: communityDrafts.id });
      if (!row) throw new Error("The new draft wasn't returned");
      return { id: row.id, space: space.slug, spaceName: space.name };
    },

    async discardDraft(id: string) {
      const [row] = await db
        .delete(communityDrafts)
        .where(eq(communityDrafts.id, id))
        .returning({ id: communityDrafts.id });
      if (!row) throw fail(404, "That draft isn't here any more");
    },

    /**
     * Takes a draft to publish: it's gone once taken, so two admins
     * publishing at once make one post. `putBack` returns it if the post
     * couldn't be made.
     */
    async takeDraft(id: string) {
      const draft = await readDraft(id);
      // Nothing edits a draft's poll, so one past its closing time can't go out.
      const poll = readPoll(draft.poll);
      if (poll && pollClosed(poll, now()))
        throw fail(
          409,
          "This draft's poll is past its closing time. Discard the draft and ask for it again.",
        );
      const [taken] = await db
        .delete(communityDrafts)
        .where(eq(communityDrafts.id, id))
        .returning();
      if (!taken) throw fail(404, "That draft isn't here any more");
      return {
        ...draft,
        putBack: () =>
          db.insert(communityDrafts).values(taken).onConflictDoNothing(),
      };
    },

    /** Whether a post has reports still waiting for a moderator. */
    async hasOpenReports(postId: string) {
      const [row] = await db
        .select({ id: communityReports.id })
        .from(communityReports)
        .where(
          and(
            eq(communityReports.postId, postId),
            eq(communityReports.status, "open"),
          ),
        )
        .limit(1);
      return !!row;
    },

    /* Part A2: the week and the digest ------------------------------------ */

    /**
     * What happened in the community in the last seven days, across every
     * space (for admins' agents): real counts and the most active posts.
     */
    async week(): Promise<CommunityWeek> {
      const to = now();
      const from = new Date(to.getTime() - 7 * 24 * 60 * 60_000);
      const spaces = await db.select().from(communitySpaces);
      const ids = spaces.map((space) => space.id);
      const bySpace = new Map(spaces.map((space) => [space.id, space]));
      const p = communityPosts;
      const [[made], [active], [voices], top, waitingNow] = await Promise.all([
        db
          .select({
            posts: sql<number>`count(*) filter (where ${p.parentId} is null)::int`,
            replies: sql<number>`count(*) filter (where ${p.parentId} is not null)::int`,
          })
          .from(p)
          .where(and(gt(p.createdAt, from), visibleSql)),
        db
          .execute<{ count: number }>(sql`
          select count(distinct user_id)::int as count from (
            select ${p.authorId} as user_id from ${p} where ${p.createdAt} > ${from} and ${p.authorId} is not null and ${p.heldAt} is null
            union
            select ${communityReactions.userId} from ${communityReactions} where ${communityReactions.createdAt} > ${from}
          ) as active`)
          .then((result) => result.rows),
        db
          .execute<{ count: number }>(sql`
          select count(*)::int as count from (
            select ${p.authorId} from ${p} where ${p.authorId} is not null and ${p.heldAt} is null
            group by ${p.authorId} having min(${p.createdAt}) > ${from}
          ) as voices`)
          .then((result) => result.rows),
        topPosts(
          spaces.filter((space) => space.type !== "chat").map((s) => s.id),
          from,
        ),
        waiting(ids),
      ]);
      return {
        from: from.toISOString(),
        to: to.toISOString(),
        posts: Number(made?.posts ?? 0),
        replies: Number(made?.replies ?? 0),
        active: Number(active?.count ?? 0),
        newVoices: Number(voices?.count ?? 0),
        top: await digestList(top, (id) => bySpace.get(id)),
        open: {
          reports: new Set(waitingNow.reports.map((row) => row.post.id)).size,
          held: waitingNow.held.length,
        },
      };
    },

    /** Community numbers for Analytics (part A2). */
    analytics: () => communityAnalytics(db, now()),

    /**
     * A member's digest since `since`: the most active posts in the spaces
     * they can read, not their own. Empty when there's nothing to show.
     */
    async digestFor(scope: CommunityScope, since: Date) {
      const rows = await topPosts(postSpaceIds(scope), since, {
        exclude: scope.person?.id,
      });
      return digestList(rows, (id) => {
        const space = scope.byId.get(id);
        return space
          ? { slug: space.row.slug, name: space.row.name }
          : undefined;
      });
    },

    /* The bell ------------------------------------------------------------ */

    async notifications(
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
          space:
            (event.spaceId && scope.byId.get(event.spaceId)?.row.name) || "",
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
    },

    /** The bell's number alone, polled: the same rows `notifications` shows. */
    async unreadCount(scope: CommunityScope) {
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
    },

    async readNotifications(scope: CommunityScope, ids?: string[]) {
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
        banRows,
        draftRows,
        [joinsWaiting],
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
        db
          .select({
            ban: communityBans,
            name: users.name,
            email: users.email,
          })
          .from(communityBans)
          .innerJoin(users, eq(users.id, communityBans.userId))
          .orderBy(desc(communityBans.createdAt)),
        db
          .select({ draft: communityDrafts, author: users.name })
          .from(communityDrafts)
          .leftJoin(users, eq(users.id, communityDrafts.createdBy))
          .orderBy(desc(communityDrafts.createdAt)),
        db
          .select({ count: count() })
          .from(communityJoinRequests)
          .where(eq(communityJoinRequests.status, "pending")),
      ]);
      const titles = new Map(courseRows.map((row) => [row.id, row.title]));
      const { reports, held } = await waiting(spaceRows.map((row) => row.id));
      const cutoff = now().getTime() - saved.escalateHours * 60 * 60_000;
      const reported = new Map<string, boolean>();
      for (const { report, post } of reports)
        reported.set(
          post.id,
          (reported.get(post.id) ?? false) ||
            !!report.escalatedAt ||
            report.createdAt.getTime() < cutoff,
        );
      const spaceRef = new Map(
        spaceRows.map((row) => [
          row.id,
          { id: row.id, slug: row.slug, name: row.name, emoji: row.emoji },
        ]),
      );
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
            slowModeSeconds: row.slowModeSeconds,
            join: readJoinSettings(row.join),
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
        bans: banRows.map(({ ban, name, email }) => ({
          userId: ban.userId,
          name,
          email,
          reason: ban.reason,
          createdAt: ban.createdAt.toISOString(),
        })),
        drafts: draftRows.flatMap(({ draft, author }) => {
          const space = spaceRef.get(draft.spaceId);
          return space
            ? [
                {
                  id: draft.id,
                  space,
                  title: draft.title,
                  body: draft.body,
                  question: draft.question,
                  poll: readPoll(draft.poll),
                  author,
                  createdAt: draft.createdAt.toISOString(),
                },
              ]
            : [];
        }),
        reports: {
          open: reported.size,
          escalated: [...reported.values()].filter(Boolean).length,
          held: held.length,
          joins: Number(joinsWaiting?.count ?? 0),
        },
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
      // "Bought a product" (PRD 94, part C) names products the store has.
      await assertRuleProducts(db, input.access);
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
          const [before] = await db
            .select({ join: communitySpaces.join, type: communitySpaces.type })
            .from(communitySpaces)
            .where(eq(communitySpaces.id, id));
          if (!before) throw fail(404, "That space doesn't exist");
          // Posts don't read as chat messages, nor messages as posts.
          if (
            (before.type === "chat") !== (input.type === "chat") &&
            (await db
              .select({ id: communityPosts.id })
              .from(communityPosts)
              .where(eq(communityPosts.spaceId, id))
              .limit(1)
              .then((found) => found.length > 0))
          )
            throw fail(
              409,
              before.type === "chat"
                ? "This chat has messages, so it stays a chat. Make a new space instead."
                : "This space has posts, so it can't become a chat. Make a new chat space instead.",
            );
          const was = readJoinSettings(before.join).on;
          if (input.join?.on && !was) await letInExisting(id);
          const [row] = await db
            .update(communitySpaces)
            .set({ ...input, updatedAt: at })
            .where(eq(communitySpaces.id, id))
            .returning({ id: communitySpaces.id });
          if (!row) throw fail(404, "That space doesn't exist");
          if (input.join && !input.join.on && was) await letInWaiting(id);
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

    /**
     * Saves any of the address, the hours before reports go to admins, and
     * whether new members' first posts wait; the rest stay as they were.
     */
    async saveSettings(input: CommunitySettingsInput) {
      if (input.path) {
        // Every address under the community shows its page, so it can't
        // move onto a page's address: that page would disappear behind it.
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
        // Nor above members' home, which would then win at its address.
        const home = await membersHomePath?.();
        if (home && (home === input.path || home.startsWith(`${input.path}/`)))
          throw fail(
            409,
            `Members' home is at ${home}. Move members' home in Site settings, or choose another address.`,
          );
      }
      const saved = await settings({ fresh: true });
      const next = {
        path: input.path ?? saved.path,
        escalateHours: input.escalateHours ?? saved.escalateHours,
        holdFirstPosts: input.holdFirstPosts ?? saved.holdFirstPosts,
        join: input.join ?? saved.join,
      };
      // PRD 124: who's taking part already is let in before approval
      // comes on; whoever is waiting when it goes off is let in after.
      if (next.join.on && !saved.join.on) await letInExisting(null);
      const at = now();
      await db
        .insert(communitySettings)
        .values({ id: settingsId, ...next, updatedAt: at })
        .onConflictDoUpdate({
          target: communitySettings.id,
          set: { ...next, updatedAt: at },
        });
      settingsCache = null;
      if (!next.join.on && saved.join.on) await letInWaiting(null);
      return settings({ fresh: true });
    },
  };
}
export type Community = ReturnType<typeof createCommunity>;

/**
 * Whether someone can read a space now: a members' event ticket for a
 * space's members (PRD 147, part B2b) asks this.
 */
export const readsSpaceNow =
  (community: Pick<Community, "hearingScope">) =>
  async (userId: string, spaceId: string) =>
    !!(await community.hearingScope(userId))?.byId.get(spaceId)?.open;
