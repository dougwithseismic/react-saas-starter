/**
 * Chat spaces (PRD 118, part B): live change broadcasts, cached real-time
 * hearing scopes, message paging, and chat read markers.
 */
import {
  type CommunityChat,
  type CommunityChatMessage,
  communityLimits,
  realtimeTopic,
} from "@repo/contracts";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  fail,
  isChat,
  iso,
  moderatorSees,
  openSpace,
  ownHeldSql,
  type PostRow,
  removedFor,
  removedNow,
  type SpaceState,
  signedIn,
  visibleSql,
} from "./shared.js";

const {
  communitySpaces,
  communityPosts,
  communityChatReads,
  user: users,
} = schema;

export function createCommunityChat(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
) {
  const { db, now, getLiveChannel } = runtime;
  const { scopeFor } = scopeHelpers;
  const { peopleById, authorOf, reactionsOf, visitOf, namesIn } = helpers;

  /**
   * Tells everyone with a chat space open that something in it changed:
   * its id and the thread's, nothing else. Each listener refetches what
   * it may see. The write has happened by now, so a failure here only
   * delays the change for them (they refetch when the stream reopens).
   */
  async function chatChanged(space: SpaceState | undefined, threadId: string) {
    const liveChannel = getLiveChannel();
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
    const [found] = await db
      .select({ id: communitySpaces.id })
      .from(communitySpaces)
      .where(
        and(eq(communitySpaces.id, spaceId), eq(communitySpaces.type, "chat")),
      );
    if (!found) return false;
    const space = (await hearingScope(person.id))?.byId.get(spaceId);
    return !!space?.open && isChat(space);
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
   * A chat space's messages (PRD 118, part B): the newest page, oldest
   * first, or the page before `before`. Held, hidden and deleted ones
   * show as the feed's do: to the space's moderators, and a held one to
   * its author.
   */
  async function chat(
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
      space.moderator ? moderatorSees(at) : or(visibleSql, ownHeldSql(me?.id)),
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
  }

  /** Marks a chat space read up to now. */
  async function readChat(scope: CommunityScope, slug: string) {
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
  }

  return {
    chatChanged,
    hearingScope,
    hearsChat,
    chat,
    readChat,
  };
}

export type CommunityChatService = ReturnType<typeof createCommunityChat>;
