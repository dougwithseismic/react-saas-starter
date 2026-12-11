/**
 * Shared types, domain constants, error classes, SQL predicates, and pure
 * helper functions used across the community service sub-modules.
 */
import {
  type AccessViewer,
  type CommunityEmailSettings,
  type CommunitySearch,
  communityExcerpt,
  communityLimits,
  communityRestoreDays,
  defaultCommunityEmailSettings,
  isReadOnly,
  type JoinSettings,
  type JoinState,
  joinLockText,
  joinRetryAt,
  readJoinSettings,
  type SpaceAccess,
  spaceLockText,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  or,
  type SQL,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { Profiles } from "../members/profiles.js";
import type { Polls } from "../polls/service.js";
import type { Realtime } from "../realtime/hub.js";
import type { LinkPreviewer } from "./link-preview.js";

const {
  communitySettings,
  communitySpaces,
  communityPosts,
  communityModerators,
  communityBans,
  communityJoinRequests,
} = schema;

export type SpaceRow = typeof communitySpaces.$inferSelect;
export type PostRow = typeof communityPosts.$inferSelect;
export type ModeratorRow = typeof communityModerators.$inferSelect;

/** An account as the community shows it, with its profile's page and level. */
export type Person = typeof schema.user.$inferSelect & {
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

export type SpaceState = {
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

export type CourseRow = { id: string; title: string; access: unknown };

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

export type JoinRow = {
  spaceId: string | null;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
};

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

/** Runtime dependencies and late-bound connections shared by sub-modules. */
export type CommunityRuntime = {
  db: Database;
  now: () => Date;
  preview: LinkPreviewer;
  profiles?: Pick<Profiles, "cards">;
  polls: Polls;
  membersHomePath?: () => Promise<string>;
  getMailReady: () => () => Promise<boolean>;
  getLiveChannel: () => Pick<Realtime, "publish"> | null;
  analytics?: AnalyticsSink;
};

/** What a banned member reads on every space. */
export const bannedText =
  "You can't take part in this community. Ask the site's owner if you think that's a mistake.";

/** A member's saved email settings, or the defaults. */
export function emailSettingsOf(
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
export function joinAnswersOf(value: unknown) {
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

export const fail = (
  status: 400 | 401 | 403 | 404 | 409 | 410 | 429,
  message: string,
) => new HTTPException(status, { message });

export const notFoundMessage = "That post isn't here any more";
export const notFound = () => fail(404, notFoundMessage);
export const iso = (value: Date | null | undefined) =>
  value?.toISOString() ?? null;
export const restoreMs = communityRestoreDays * 24 * 60 * 60_000;
export const settingsId = "community";
export const settingsTtl = 10_000;

export const firstImage = (markdown: string) =>
  /!\[[^\]]*\]\(\s*<?([^)\s>]+)/.exec(markdown)?.[1] ?? null;

export const removedNow = (post: PostRow) =>
  !!post.hiddenAt || !!post.deletedAt;

/** Live for everyone: not hidden, deleted or held for a moderator. */
export const isLive = (post: PostRow) => !removedNow(post) && !post.heldAt;

/** A thread's name in a notification or an email: its title, or how it starts. */
export const titleOf = (thread: Pick<PostRow, "title" | "body">) =>
  thread.title || communityExcerpt(thread.body, 80);

/** A space as a post, a note or a mute names it; blank once it's gone. */
export const spaceRef = (
  id: string,
  space: Pick<SpaceState, "row"> | undefined,
) => ({
  id,
  slug: space?.row.slug ?? "",
  name: space?.row.name ?? "",
  emoji: space?.row.emoji ?? "",
});

/** Live for everyone: not hidden, deleted or held for a moderator. */
export const visibleSql = and(
  isNull(communityPosts.hiddenAt),
  isNull(communityPosts.deletedAt),
  isNull(communityPosts.heldAt),
) as SQL;

/** Held for a moderator, and not theirs: only moderators see it. */
export const heldFrom = (post: PostRow, userId: string | undefined) =>
  !!post.heldAt && post.authorId !== userId;

/** One's own posts waiting for a moderator, which they see marked. */
export const ownHeldSql = (userId: string | undefined) =>
  userId
    ? (and(
        isNotNull(communityPosts.heldAt),
        eq(communityPosts.authorId, userId),
        isNull(communityPosts.hiddenAt),
        isNull(communityPosts.deletedAt),
      ) as SQL)
    : undefined;

/** Deleted more than 30 days ago: gone for moderators too. */
export const goneForGood = (post: PostRow, at: Date) =>
  !!post.deletedAt && at.getTime() - post.deletedAt.getTime() > restoreMs;

/** Posts a moderator still sees: live, hidden, or deleted within 30 days. */
export const moderatorSees = (at: Date) =>
  or(
    isNull(communityPosts.deletedAt),
    gt(communityPosts.deletedAt, new Date(at.getTime() - restoreMs)),
  ) as SQL;

/** How a post shows as taken out: deleted, hidden, or held. */
export function removedOf(post: PostRow) {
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
export function removedFor(
  scope: CommunityScope,
  post: PostRow,
  moderator: boolean,
) {
  if (moderator) return removedOf(post);
  return post.heldAt && post.authorId === scope.person?.id
    ? removedOf(post)
    : null;
}

export const moderatesIn = (
  moderators: readonly ModeratorRow[],
  userId: string,
  spaceId: string,
) =>
  moderators.some(
    (row) =>
      row.userId === userId &&
      (row.spaceId === null || row.spaceId === spaceId),
  );

/** Whether this person moderates anywhere: a refusal is then audited. */
export function moderatesSomewhere(scope: CommunityScope) {
  const me = scope.person;
  return (
    !!me &&
    (scope.viewer.staff || scope.moderators.some((row) => row.userId === me.id))
  );
}

/** The spaces this person moderates and can read. */
export const moderatedIds = (scope: CommunityScope) =>
  scope.spaces
    .filter((space) => space.moderator && space.open)
    .map((space) => space.row.id);

/** Whether they moderate every space at once: an admin, or a moderator of all. */
export const moderatesAll = (scope: CommunityScope) =>
  !!scope.person &&
  (scope.viewer.staff ||
    scope.moderators.some(
      (row) => row.userId === scope.person?.id && row.spaceId === null,
    ));

/**
 * Not found, for a moderation action on a post this person can't see.
 * Someone who moderates anywhere is refused on the record (and still
 * answered 404); anyone else just isn't told it exists.
 */
export function unseen(
  scope: CommunityScope,
  details: { postId: string; spaceId: string; action: string },
) {
  return moderatesSomewhere(scope)
    ? new CommunityRefusal(notFoundMessage, details, 404)
    : notFound();
}

export function signedIn(scope: CommunityScope): CommunityPerson {
  if (!scope.person)
    throw new HTTPException(401, { message: "Sign in to continue" });
  return scope.person;
}

export function openSpace(scope: CommunityScope, slug: string): SpaceState {
  const space = scope.bySlug.get(slug);
  if (!space) throw fail(404, "There's no space at that address");
  if (!space.open) throw fail(scope.person ? 403 : 401, lockOf(scope, space));
  return space;
}

/** Refuses a muted member: they read, but don't write here. */
export function assertUnmuted(space: SpaceState) {
  if (space.muted) throw fail(403, space.muted);
}

export const isChat = (space: Pick<SpaceState, "row"> | undefined) =>
  space?.row.type === "chat";

/** Announcements and course spaces' posts need a title; chat has none. */
export const needsTitle = (space: SpaceState) =>
  space.row.type !== "discussion" && !isChat(space);

/**
 * The open spaces whose posts the home feed, the digests and "new since
 * your last visit" go through: not chat, whose messages stay in it.
 */
export const postSpaceIds = (scope: CommunityScope) =>
  scope.openIds.filter((id) => !isChat(scope.byId.get(id)));

export function assertChatBody(space: SpaceState, body: string) {
  if (isChat(space) && body.length > communityLimits.chatMessage)
    throw fail(
      400,
      `A chat message can be up to ${communityLimits.chatMessage.toLocaleString("en")} characters`,
    );
}
