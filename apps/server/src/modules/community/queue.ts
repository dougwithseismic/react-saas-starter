/**
 * Moderation queue queries: open reports, held posts, pending join requests,
 * active mutes, and badge counts for moderators and admins.
 */
import {
  type CommunityQueue,
  type CommunityQueueItem,
  type CommunityReportReason,
  communityHref,
} from "@repo/contracts";
import {
  alias,
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { openMessageReports } from "../messages/counts.js";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityJoinService } from "./join.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  fail,
  iso,
  joinAnswersOf,
  moderatedIds,
  moderatesAll,
  type PostRow,
  removedOf,
  signedIn,
  spaceRef,
  titleOf,
} from "./shared.js";

const {
  communityPosts,
  communityMutes,
  communityReports,
  communityJoinRequests,
  user: users,
} = schema;

export function createCommunityQueue(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
  joinService: CommunityJoinService,
) {
  const { db, now } = runtime;
  const { settings } = scopeHelpers;
  const { peopleById, authorOf } = helpers;
  const { joinsDecided } = joinService;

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
   * The queue for the spaces this person moderates: reported posts, one
   * item per post with its reasons and notes, and held posts; escalated
   * ones first, then the oldest. With the mutes they can lift.
   */
  async function queue(scope: CommunityScope): Promise<CommunityQueue> {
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
              or(isNull(communityMutes.until), gt(communityMutes.until, now())),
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
  }

  return {
    waiting,
    queueCount,
    queue,
  };
}

export type CommunityQueueService = ReturnType<typeof createCommunityQueue>;
