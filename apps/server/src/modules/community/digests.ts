/**
 * Community digests, weekly activity rollups for admins/agents, and
 * Analytics → Community reporting.
 */
import {
  type CommunityWeek,
  communityExcerpt,
  communityHref,
  sampleDataPrefix,
} from "@repo/contracts";
import { and, desc, gt, inArray, isNull, ne, or, schema, sql } from "@repo/db";
import { communityAnalytics } from "./analytics.js";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityQueueService } from "./queue.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  postSpaceIds,
  titleOf,
  visibleSql,
} from "./shared.js";

const { communitySpaces, communityPosts, communityReactions } = schema;

export function createCommunityDigests(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
  queueService: CommunityQueueService,
) {
  const { db, now } = runtime;
  const { settings } = scopeHelpers;
  const { peopleById } = helpers;
  const { waiting } = queueService;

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
   * What happened in the community in the last seven days, across every
   * space (for admins' agents): real counts and the most active posts.
   */
  async function week(): Promise<CommunityWeek> {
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
  }

  /** Community numbers for Analytics (part A2). */
  const analytics = () => communityAnalytics(db, now());

  /**
   * A member's digest since `since`: the most active posts in the spaces
   * they can read, not their own. Empty when there's nothing to show.
   */
  async function digestFor(scope: CommunityScope, since: Date) {
    const rows = await topPosts(postSpaceIds(scope), since, {
      exclude: scope.person?.id,
    });
    return digestList(rows, (id) => {
      const space = scope.byId.get(id);
      return space ? { slug: space.row.slug, name: space.row.name } : undefined;
    });
  }

  return {
    week,
    analytics,
    digestFor,
  };
}

export type CommunityDigestsService = ReturnType<typeof createCommunityDigests>;
