/**
 * Community reading operations: space overview with unread counts, paginated
 * feeds, thread views with replies, full-text search, reactors, edit history,
 * mentionable people lookup, and read/visit tracking.
 */
import {
  type AdminSpace,
  type CommunityFeed,
  type CommunityHistory,
  type CommunityLink,
  type CommunityOverview,
  type CommunityPost,
  type CommunityReactors,
  type CommunityReply,
  type CommunityThread,
  communityExcerpt,
  communityLimits,
  communityVisitGapMs,
  reactionKeys,
  readPoll,
} from "@repo/contracts";
import {
  alias,
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityPollsService } from "./polls.js";
import type { CommunityQueueService } from "./queue.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  type CommunitySearchFound,
  fail,
  firstImage,
  iso,
  lockOf,
  moderatesSomewhere,
  moderatorSees,
  notFound,
  openSpace,
  ownHeldSql,
  type PostRow,
  postSpaceIds,
  removedFor,
  removedNow,
  signedIn,
  spaceRef,
  visibleSql,
} from "./shared.js";

const {
  communityGroups,
  communityPosts,
  communityPostVersions,
  communityReactions,
  communityModerators,
  communityReads,
  communityChatReads,
  communityVisits,
  user: users,
} = schema;

export function createCommunityFeeds(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
  pollsService: CommunityPollsService,
  queueService: CommunityQueueService,
) {
  const { db, now, polls } = runtime;
  const { settings, readsSpace } = scopeHelpers;
  const {
    seenPost,
    peopleById,
    authorOf,
    reactionsOf,
    visitOf,
    readsOf,
    markRead,
    namesIn,
  } = helpers;
  const { pollReaderOf } = pollsService;
  const { queueCount } = queueService;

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

  async function overview(scope: CommunityScope): Promise<CommunityOverview> {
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
  }

  async function feed(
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
      next: rows.length > communityLimits.page && last ? cursorOf(last) : null,
    };
  }

  async function thread(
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
          !!me && !!readAt && row.authorId !== me.id && row.createdAt > readAt,
        can: {
          edit: writable && mine(row) && !removedNow(row),
          delete: writable && (mine(row) || space.moderator) && !row.deletedAt,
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
          answer: writable && post.question && (mine(post) || space.moderator),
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
  }

  /**
   * Posts and replies matching the words. Each hit carries the matched
   * row's author id, for the demo's masking (`communityView`), which
   * drops it before the hit leaves.
   */
  async function search(
    scope: CommunityScope,
    q: string,
  ): Promise<CommunitySearchFound> {
    const words = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8);
    if (!words.length || !scope.openIds.length)
      return { hits: [], more: false };
    const query = words.map((word) => `${word}:*`).join(" & ");
    const parent = alias(communityPosts, "thread");
    const vector = sql`to_tsvector('simple', ${communityPosts.title} || ' ' || ${communityPosts.body})`;
    const tsquery = sql`to_tsquery('simple', ${query})`;
    const rows = await db
      .select({
        post: communityPosts,
        threadTitle: parent.title,
        threadBody: parent.body,
        threadSpaceId: parent.spaceId,
      })
      .from(communityPosts)
      .leftJoin(parent, eq(parent.id, communityPosts.parentId))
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
              inArray(parent.spaceId, scope.openIds),
              isNull(parent.hiddenAt),
              isNull(parent.deletedAt),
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
  }

  async function reactors(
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
  }

  async function history(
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
  }

  /** People to @mention in a space: those who've taken part, and the team. */
  async function mentionable(scope: CommunityScope, slug: string, q: string) {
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
  }

  async function read(scope: CommunityScope, postId: string) {
    const me = signedIn(scope);
    const { post } = await seenPost(scope, postId);
    if (post.parentId) throw notFound();
    await markRead(me.id, post.id);
  }

  /** Starts or continues a visit: one that follows 30 minutes away is new. */
  async function visit(scope: CommunityScope) {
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
  }

  return {
    overview,
    feed,
    thread,
    search,
    reactors,
    history,
    mentionable,
    read,
    visit,
  };
}

export type CommunityFeedsService = ReturnType<typeof createCommunityFeeds>;
