/*
 * Public roadmap & MRR-weighted feature voting board (PRD 167).
 *
 * Visitors read public, non-declined items at GET /api/roadmap. Signed-in
 * members submit requests, toggle atomic votes (recording their verified active
 * organisation), and post comments. Admins manage all items at /api/admin/roadmap
 * with automatic MRR weighting computed from entitled subscriptions in Postgres,
 * and status changes best-effort notify verified, non-sample voters.
 */
import { randomUUID } from "node:crypto";
import {
  entitledStatuses,
  isSampleData,
  labelAmount,
  plans,
  type RoadmapAdminBoard,
  type RoadmapAdminCreateInput,
  type RoadmapAdminItem,
  type RoadmapAdminUpdateInput,
  type RoadmapAdminUpdateResult,
  type RoadmapCategory,
  type RoadmapComment,
  type RoadmapCommentInput,
  type RoadmapItem,
  type RoadmapItemDetail,
  type RoadmapPublicList,
  type RoadmapPublicQuery,
  type RoadmapStatus,
  type RoadmapSubmitInput,
  type RoadmapVoteResult,
  resolvePlan,
  roadmapStatusLabels,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { createTemplateEmail, emailConfigured } from "../auth/email.js";

const {
  member,
  roadmapComments,
  roadmapItems,
  roadmapVotes,
  subscriptions,
  user,
} = schema;

export type RoadmapEmailSender = (
  to: string,
  data: {
    name?: string;
    subject: string;
    body: string;
    ctaLabel?: string;
    url?: string;
  },
) => Promise<void>;

export type RoadmapDeps = {
  sendNotice?: RoadmapEmailSender | null;
  emailReady?: boolean;
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
};

const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "feature-request";
}

function subscriptionMonthlyMrrPence(sub: {
  plan: string | null;
  status: string;
  quantity: number | null;
}): number {
  const planId = resolvePlan({ plan: sub.plan, status: sub.status });
  if (planId === "free") return 0;
  const plan = plans[planId];
  const basePence = labelAmount(plan.price) ?? 0;
  if (plan.pricing === "perSeat") {
    return basePence * Math.max(1, sub.quantity ?? 1);
  }
  return basePence;
}

export function createRoadmap(
  db: Database,
  env: Environment,
  deps: RoadmapDeps = {},
) {
  const logger = deps.logger ?? { warn() {} };
  const now = deps.now ?? (() => new Date());
  const ready = deps.emailReady ?? emailConfigured(env);
  const templateEmail =
    deps.sendNotice === undefined ? createTemplateEmail(env) : null;
  const sendNotice: RoadmapEmailSender | null =
    deps.sendNotice !== undefined
      ? deps.sendNotice
      : templateEmail
        ? (to, data) => templateEmail("notice", to, data)
        : null;

  async function uniqueSlug(title: string): Promise<string> {
    const base = slugify(title);
    const [existing] = await db
      .select({ id: roadmapItems.id })
      .from(roadmapItems)
      .where(eq(roadmapItems.slug, base));
    if (!existing) return base;
    return `${base}-${randomUUID().replaceAll("-", "").slice(0, 6)}`;
  }

  /**
   * Resolves the caller's verified organisation id: uses activeOrganizationId if
   * the user is an actual member, otherwise falls back to their earliest
   * membership (or null if they belong to no organisation).
   */
  async function resolveVerifiedOrganizationId(
    userId: string,
    activeOrganizationId?: string | null,
  ): Promise<string | null> {
    if (activeOrganizationId) {
      const [found] = await db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(
          and(
            eq(member.organizationId, activeOrganizationId),
            eq(member.userId, userId),
          ),
        );
      if (found) return found.organizationId;
    }
    const [first] = await db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(eq(member.userId, userId))
      .orderBy(asc(member.createdAt))
      .limit(1);
    return first?.organizationId ?? null;
  }

  /** Monthly MRR in pence for each organisation with an entitled subscription. */
  async function orgMonthlyMrrMap(
    organizationIds: string[],
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (organizationIds.length === 0) return result;
    const rows = await db
      .select({
        organizationId: subscriptions.organizationId,
        plan: subscriptions.plan,
        status: subscriptions.status,
        quantity: subscriptions.quantity,
      })
      .from(subscriptions)
      .where(
        and(
          inArray(subscriptions.organizationId, organizationIds),
          inArray(subscriptions.status, [...entitledStatuses]),
        ),
      )
      .orderBy(desc(subscriptions.stripeEventAt));

    for (const row of rows) {
      const mrr = subscriptionMonthlyMrrPence(row);
      const prev = result.get(row.organizationId) ?? 0;
      if (mrr > prev) result.set(row.organizationId, mrr);
    }
    return result;
  }

  async function commentCountsFor(
    itemIds: string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (itemIds.length === 0) return counts;
    const rows = await db
      .select({
        itemId: roadmapComments.itemId,
        count: sql<number>`count(*)::int`,
      })
      .from(roadmapComments)
      .where(inArray(roadmapComments.itemId, itemIds))
      .groupBy(roadmapComments.itemId);
    for (const row of rows) counts.set(row.itemId, row.count);
    return counts;
  }

  async function votedSetFor(
    userId: string | null | undefined,
    itemIds: string[],
  ): Promise<Set<string>> {
    if (!userId || itemIds.length === 0) return new Set();
    const rows = await db
      .select({ itemId: roadmapVotes.itemId })
      .from(roadmapVotes)
      .where(
        and(
          eq(roadmapVotes.userId, userId),
          inArray(roadmapVotes.itemId, itemIds),
        ),
      );
    return new Set(rows.map((r) => r.itemId));
  }

  function toItemDto(
    row: {
      id: string;
      title: string;
      slug: string;
      description: string;
      status: string;
      category: string;
      voteCount: number;
      isPinned: boolean;
      isPublic: boolean;
      authorUserId: string | null;
      authorName: string | null;
      shippedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    },
    extra: {
      commentCount: number;
      votedByMe: boolean;
      privacy?: Privacy;
    },
  ): RoadmapItem {
    const privacy = extra.privacy ?? fullView;
    const authorName = row.authorName
      ? privacy.name(row.authorName, row.authorUserId ?? row.id)
      : null;
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      status: row.status as RoadmapStatus,
      category: row.category as RoadmapCategory,
      voteCount: row.voteCount,
      commentCount: extra.commentCount,
      isPinned: row.isPinned,
      isPublic: row.isPublic,
      votedByMe: extra.votedByMe,
      authorName,
      shippedAt: row.shippedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function listPublic(
    query: RoadmapPublicQuery,
    currentUserId?: string | null,
  ): Promise<RoadmapPublicList> {
    const baseWhere = and(
      eq(roadmapItems.isPublic, true),
      ne(roadmapItems.status, "declined"),
    );

    const statusRows = await db
      .select({
        status: roadmapItems.status,
        count: sql<number>`count(*)::int`,
      })
      .from(roadmapItems)
      .where(baseWhere)
      .groupBy(roadmapItems.status);

    const counts = {
      total: 0,
      underReview: 0,
      planned: 0,
      inProgress: 0,
      shipped: 0,
    };
    for (const row of statusRows) {
      counts.total += row.count;
      if (row.status === "under_review") counts.underReview = row.count;
      else if (row.status === "planned") counts.planned = row.count;
      else if (row.status === "in_progress") counts.inProgress = row.count;
      else if (row.status === "shipped") counts.shipped = row.count;
    }

    if (query.status === "declined") {
      return { items: [], counts };
    }

    const filters: SQL[] = [
      eq(roadmapItems.isPublic, true),
      ne(roadmapItems.status, "declined"),
    ];
    if (query.status) filters.push(eq(roadmapItems.status, query.status));
    if (query.category) filters.push(eq(roadmapItems.category, query.category));
    if (query.q?.trim()) {
      const pattern = contains(query.q.trim());
      const searchCond = or(
        ilike(roadmapItems.title, pattern),
        ilike(roadmapItems.description, pattern),
      );
      if (searchCond) filters.push(searchCond);
    }

    const orderBy =
      query.sort === "newest"
        ? [desc(roadmapItems.isPinned), desc(roadmapItems.createdAt)]
        : [
            desc(roadmapItems.isPinned),
            desc(roadmapItems.voteCount),
            desc(roadmapItems.createdAt),
          ];

    const rows = await db
      .select({
        id: roadmapItems.id,
        title: roadmapItems.title,
        slug: roadmapItems.slug,
        description: roadmapItems.description,
        status: roadmapItems.status,
        category: roadmapItems.category,
        voteCount: roadmapItems.voteCount,
        isPinned: roadmapItems.isPinned,
        isPublic: roadmapItems.isPublic,
        authorUserId: roadmapItems.authorUserId,
        authorName: user.name,
        shippedAt: roadmapItems.shippedAt,
        createdAt: roadmapItems.createdAt,
        updatedAt: roadmapItems.updatedAt,
      })
      .from(roadmapItems)
      .leftJoin(user, eq(user.id, roadmapItems.authorUserId))
      .where(and(...filters))
      .orderBy(...orderBy);

    const ids = rows.map((r) => r.id);
    const [commentCounts, votedIds] = await Promise.all([
      commentCountsFor(ids),
      votedSetFor(currentUserId, ids),
    ]);

    return {
      items: rows.map((row) =>
        toItemDto(row, {
          commentCount: commentCounts.get(row.id) ?? 0,
          votedByMe: votedIds.has(row.id),
        }),
      ),
      counts,
    };
  }

  async function getPublic(
    itemId: string,
    viewer: { userId?: string | null; isAdmin?: boolean } = {},
  ): Promise<RoadmapItemDetail> {
    const [row] = await db
      .select({
        id: roadmapItems.id,
        title: roadmapItems.title,
        slug: roadmapItems.slug,
        description: roadmapItems.description,
        status: roadmapItems.status,
        category: roadmapItems.category,
        voteCount: roadmapItems.voteCount,
        isPinned: roadmapItems.isPinned,
        isPublic: roadmapItems.isPublic,
        authorUserId: roadmapItems.authorUserId,
        authorName: user.name,
        shippedAt: roadmapItems.shippedAt,
        createdAt: roadmapItems.createdAt,
        updatedAt: roadmapItems.updatedAt,
      })
      .from(roadmapItems)
      .leftJoin(user, eq(user.id, roadmapItems.authorUserId))
      .where(eq(roadmapItems.id, itemId));

    if (!row || (!row.isPublic && !viewer.isAdmin)) {
      throw new HTTPException(404, { message: "Roadmap item not found" });
    }

    const [commentRows, votedIds] = await Promise.all([
      db
        .select({
          id: roadmapComments.id,
          itemId: roadmapComments.itemId,
          body: roadmapComments.body,
          isOfficial: roadmapComments.isOfficial,
          createdAt: roadmapComments.createdAt,
          authorName: user.name,
        })
        .from(roadmapComments)
        .leftJoin(user, eq(user.id, roadmapComments.userId))
        .where(eq(roadmapComments.itemId, row.id))
        .orderBy(asc(roadmapComments.createdAt)),
      votedSetFor(viewer.userId, [row.id]),
    ]);

    const comments: RoadmapComment[] = commentRows.map((c) => ({
      id: c.id,
      itemId: c.itemId,
      authorName: c.authorName?.trim() || (c.isOfficial ? "Team" : "Member"),
      isOfficial: c.isOfficial,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
    }));

    return {
      item: toItemDto(row, {
        commentCount: comments.length,
        votedByMe: votedIds.has(row.id),
      }),
      comments,
    };
  }

  async function submit(
    input: RoadmapSubmitInput,
    actor: {
      userId: string;
      userName?: string | null;
      activeOrganizationId?: string | null;
    },
  ): Promise<RoadmapItem> {
    const [slug, organizationId] = await Promise.all([
      uniqueSlug(input.title),
      resolveVerifiedOrganizationId(actor.userId, actor.activeOrganizationId),
    ]);
    const id = `rm_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const voteId = `rmv_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const at = now();

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(roadmapItems)
        .values({
          id,
          title: input.title.trim(),
          slug,
          description: input.description.trim(),
          status: "under_review",
          category: input.category,
          authorUserId: actor.userId,
          organizationId,
          voteCount: 1,
          isPinned: false,
          isPublic: true,
          shippedAt: null,
          createdAt: at,
          updatedAt: at,
        })
        .returning();

      await tx.insert(roadmapVotes).values({
        id: voteId,
        itemId: id,
        userId: actor.userId,
        organizationId,
        createdAt: at,
      });

      return inserted;
    });

    if (!created) {
      throw new HTTPException(500, {
        message: "Could not create roadmap item",
      });
    }

    return toItemDto(
      { ...created, authorName: actor.userName ?? null },
      { commentCount: 0, votedByMe: true },
    );
  }

  async function toggleVote(
    itemId: string,
    actor: {
      userId: string;
      activeOrganizationId?: string | null;
      isAdmin?: boolean;
    },
  ): Promise<RoadmapVoteResult> {
    const organizationId = await resolveVerifiedOrganizationId(
      actor.userId,
      actor.activeOrganizationId,
    );
    const at = now();

    return db.transaction(async (tx) => {
      const [existingItem] = await tx
        .select({
          id: roadmapItems.id,
          isPublic: roadmapItems.isPublic,
          voteCount: roadmapItems.voteCount,
        })
        .from(roadmapItems)
        .where(eq(roadmapItems.id, itemId));

      if (!existingItem || (!existingItem.isPublic && !actor.isAdmin)) {
        throw new HTTPException(404, { message: "Roadmap item not found" });
      }

      const removed = await tx
        .delete(roadmapVotes)
        .where(
          and(
            eq(roadmapVotes.itemId, itemId),
            eq(roadmapVotes.userId, actor.userId),
          ),
        )
        .returning({ id: roadmapVotes.id });

      if (removed.length > 0) {
        const [updated] = await tx
          .update(roadmapItems)
          .set({
            voteCount: sql`GREATEST(0, ${roadmapItems.voteCount} - 1)`,
            updatedAt: at,
          })
          .where(eq(roadmapItems.id, itemId))
          .returning({ voteCount: roadmapItems.voteCount });
        return {
          itemId,
          voted: false,
          voteCount:
            updated?.voteCount ?? Math.max(0, existingItem.voteCount - 1),
        };
      }

      const inserted = await tx
        .insert(roadmapVotes)
        .values({
          id: `rmv_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
          itemId,
          userId: actor.userId,
          organizationId,
          createdAt: at,
        })
        .onConflictDoNothing()
        .returning({ id: roadmapVotes.id });

      if (inserted.length > 0) {
        const [updated] = await tx
          .update(roadmapItems)
          .set({
            voteCount: sql`${roadmapItems.voteCount} + 1`,
            updatedAt: at,
          })
          .where(eq(roadmapItems.id, itemId))
          .returning({ voteCount: roadmapItems.voteCount });
        return {
          itemId,
          voted: true,
          voteCount: updated?.voteCount ?? existingItem.voteCount + 1,
        };
      }

      const [latest] = await tx
        .select({ voteCount: roadmapItems.voteCount })
        .from(roadmapItems)
        .where(eq(roadmapItems.id, itemId));
      return {
        itemId,
        voted: true,
        voteCount: latest?.voteCount ?? existingItem.voteCount,
      };
    });
  }

  async function addComment(
    itemId: string,
    input: RoadmapCommentInput,
    actor: {
      userId: string;
      userName?: string | null;
      isAdmin: boolean;
    },
  ): Promise<RoadmapComment> {
    const [existing] = await db
      .select({ id: roadmapItems.id, isPublic: roadmapItems.isPublic })
      .from(roadmapItems)
      .where(eq(roadmapItems.id, itemId));

    if (!existing || (!existing.isPublic && !actor.isAdmin)) {
      throw new HTTPException(404, { message: "Roadmap item not found" });
    }

    const id = `rmc_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const at = now();
    await db.insert(roadmapComments).values({
      id,
      itemId,
      userId: actor.userId,
      body: input.body.trim(),
      isOfficial: actor.isAdmin,
      createdAt: at,
    });

    return {
      id,
      itemId,
      authorName: actor.userName?.trim() || (actor.isAdmin ? "Team" : "Member"),
      isOfficial: actor.isAdmin,
      body: input.body.trim(),
      createdAt: at.toISOString(),
    };
  }

  async function enrichAdminItems(
    rows: Array<{
      id: string;
      title: string;
      slug: string;
      description: string;
      status: string;
      category: string;
      voteCount: number;
      isPinned: boolean;
      isPublic: boolean;
      authorUserId: string | null;
      authorName: string | null;
      shippedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>,
    currentUserId: string | null | undefined,
    privacy: Privacy,
  ): Promise<{
    items: RoadmapAdminItem[];
    uniqueVoterMrrPence: number;
  }> {
    const itemIds = rows.map((r) => r.id);
    if (itemIds.length === 0) {
      return { items: [], uniqueVoterMrrPence: 0 };
    }

    const [votes, commentCounts, votedIds] = await Promise.all([
      db
        .select({
          itemId: roadmapVotes.itemId,
          organizationId: roadmapVotes.organizationId,
        })
        .from(roadmapVotes)
        .where(inArray(roadmapVotes.itemId, itemIds)),
      commentCountsFor(itemIds),
      votedSetFor(currentUserId, itemIds),
    ]);

    const orgsByItem = new Map<string, Set<string>>();
    const allOrgIds = new Set<string>();
    for (const vote of votes) {
      if (!vote.organizationId) continue;
      allOrgIds.add(vote.organizationId);
      let set = orgsByItem.get(vote.itemId);
      if (!set) {
        set = new Set();
        orgsByItem.set(vote.itemId, set);
      }
      set.add(vote.organizationId);
    }

    const orgMrr = await orgMonthlyMrrMap([...allOrgIds]);
    let uniqueVoterMrrPence = 0;
    for (const orgId of allOrgIds) {
      uniqueVoterMrrPence += orgMrr.get(orgId) ?? 0;
    }

    const items: RoadmapAdminItem[] = rows.map((row) => {
      const orgs = orgsByItem.get(row.id);
      let voterMrrPence = 0;
      let payingVoterCount = 0;
      if (orgs) {
        for (const orgId of orgs) {
          const mrr = orgMrr.get(orgId) ?? 0;
          if (mrr > 0) {
            voterMrrPence += mrr;
            payingVoterCount += 1;
          }
        }
      }
      return {
        ...toItemDto(row, {
          commentCount: commentCounts.get(row.id) ?? 0,
          votedByMe: votedIds.has(row.id),
          privacy,
        }),
        voterMrrPence,
        payingVoterCount,
      };
    });

    return { items, uniqueVoterMrrPence };
  }

  async function listAdmin(
    currentUserId?: string | null,
    privacy: Privacy = fullView,
  ): Promise<RoadmapAdminBoard> {
    const rows = await db
      .select({
        id: roadmapItems.id,
        title: roadmapItems.title,
        slug: roadmapItems.slug,
        description: roadmapItems.description,
        status: roadmapItems.status,
        category: roadmapItems.category,
        voteCount: roadmapItems.voteCount,
        isPinned: roadmapItems.isPinned,
        isPublic: roadmapItems.isPublic,
        authorUserId: roadmapItems.authorUserId,
        authorName: user.name,
        shippedAt: roadmapItems.shippedAt,
        createdAt: roadmapItems.createdAt,
        updatedAt: roadmapItems.updatedAt,
      })
      .from(roadmapItems)
      .leftJoin(user, eq(user.id, roadmapItems.authorUserId))
      .orderBy(
        desc(roadmapItems.isPinned),
        desc(roadmapItems.voteCount),
        desc(roadmapItems.createdAt),
      );

    const { items, uniqueVoterMrrPence } = await enrichAdminItems(
      rows,
      currentUserId,
      privacy,
    );

    let plannedOrInProgress = 0;
    let shippedItems = 0;
    let totalVotes = 0;
    for (const item of items) {
      if (item.status === "planned" || item.status === "in_progress") {
        plannedOrInProgress += 1;
      } else if (item.status === "shipped") {
        shippedItems += 1;
      }
      totalVotes += item.voteCount;
    }

    return {
      items,
      summary: {
        totalItems: items.length,
        plannedOrInProgress,
        shippedItems,
        totalVotes,
        totalVoterMrrPence: uniqueVoterMrrPence,
      },
    };
  }

  async function adminCreate(
    input: RoadmapAdminCreateInput,
    actor: { userId: string; userName?: string | null },
  ): Promise<RoadmapAdminItem> {
    const slug = await uniqueSlug(input.title);
    const id = `rm_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const at = now();
    const [created] = await db
      .insert(roadmapItems)
      .values({
        id,
        title: input.title.trim(),
        slug,
        description: input.description.trim(),
        status: input.status,
        category: input.category,
        authorUserId: actor.userId,
        organizationId: null,
        voteCount: 0,
        isPinned: input.isPinned,
        isPublic: input.isPublic,
        shippedAt: input.status === "shipped" ? at : null,
        createdAt: at,
        updatedAt: at,
      })
      .returning();

    if (!created) {
      throw new HTTPException(500, {
        message: "Could not create roadmap item",
      });
    }

    return {
      ...toItemDto(
        { ...created, authorName: actor.userName ?? null },
        { commentCount: 0, votedByMe: false },
      ),
      voterMrrPence: 0,
      payingVoterCount: 0,
    };
  }

  async function notifyVotersOfStatusChange(
    itemId: string,
    title: string,
    previousStatus: RoadmapStatus,
    nextStatus: RoadmapStatus,
  ): Promise<number> {
    if (!ready || !sendNotice) return 0;

    const voters = await db
      .select({
        userId: user.id,
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerified,
      })
      .from(roadmapVotes)
      .innerJoin(user, eq(user.id, roadmapVotes.userId))
      .where(
        and(eq(roadmapVotes.itemId, itemId), eq(user.emailVerified, true)),
      );

    const seenEmails = new Set<string>();
    const url = `${env.APP_ORIGIN}/roadmap`;
    const nextLabel = roadmapStatusLabels[nextStatus];
    const prevLabel = roadmapStatusLabels[previousStatus];
    const subject =
      nextStatus === "shipped"
        ? `Shipped: ${title}`
        : `Roadmap update (${nextLabel}): ${title}`;
    const body =
      nextStatus === "shipped"
        ? `Good news — "${title}" is now live! Thanks for upvoting it on our public roadmap.`
        : `"${title}" moved from ${prevLabel} to ${nextLabel} on our public roadmap.`;

    let notified = 0;
    for (const voter of voters) {
      if (isSampleData(voter.userId)) continue;
      const normalized = voter.email.trim().toLowerCase();
      if (!normalized || seenEmails.has(normalized)) continue;
      seenEmails.add(normalized);

      try {
        await sendNotice(voter.email, {
          name: voter.name ?? undefined,
          subject,
          body,
          ctaLabel: "View roadmap",
          url,
        });
        notified += 1;
      } catch (error) {
        logger.warn(
          {
            itemId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Sending roadmap status-change notification failed",
        );
      }
    }
    return notified;
  }

  async function adminUpdate(
    itemId: string,
    input: RoadmapAdminUpdateInput,
    currentUserId?: string | null,
  ): Promise<RoadmapAdminUpdateResult> {
    const [existing] = await db
      .select()
      .from(roadmapItems)
      .where(eq(roadmapItems.id, itemId));

    if (!existing) {
      throw new HTTPException(404, { message: "Roadmap item not found" });
    }

    const at = now();
    const statusChanged =
      input.status !== undefined && input.status !== existing.status;

    const patch: Partial<typeof roadmapItems.$inferInsert> = {
      updatedAt: at,
    };
    if (input.title !== undefined) patch.title = input.title.trim();
    if (input.description !== undefined)
      patch.description = input.description.trim();
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === "shipped") {
        patch.shippedAt = existing.shippedAt ?? at;
      } else if (existing.status === "shipped") {
        patch.shippedAt = null;
      }
    }
    if (input.category !== undefined) patch.category = input.category;
    if (input.isPinned !== undefined) patch.isPinned = input.isPinned;
    if (input.isPublic !== undefined) patch.isPublic = input.isPublic;

    const [updated] = await db
      .update(roadmapItems)
      .set(patch)
      .where(eq(roadmapItems.id, itemId))
      .returning();

    if (!updated) {
      throw new HTTPException(404, { message: "Roadmap item not found" });
    }

    let notifiedVoters = 0;
    if (statusChanged && input.status) {
      notifiedVoters = await notifyVotersOfStatusChange(
        updated.id,
        updated.title,
        existing.status as RoadmapStatus,
        input.status,
      );
    }

    const [author] = updated.authorUserId
      ? await db
          .select({ name: user.name })
          .from(user)
          .where(eq(user.id, updated.authorUserId))
      : [];

    const { items } = await enrichAdminItems(
      [{ ...updated, authorName: author?.name ?? null }],
      currentUserId,
      fullView,
    );

    const item = items[0];
    if (!item) {
      throw new HTTPException(500, {
        message: "Could not load updated roadmap item",
      });
    }

    return { item, notifiedVoters };
  }

  async function adminDelete(itemId: string): Promise<void> {
    const deleted = await db
      .delete(roadmapItems)
      .where(eq(roadmapItems.id, itemId))
      .returning({ id: roadmapItems.id });
    if (deleted.length === 0) {
      throw new HTTPException(404, { message: "Roadmap item not found" });
    }
  }

  return {
    listPublic,
    getPublic,
    submit,
    toggleVote,
    addComment,
    listAdmin,
    adminCreate,
    adminUpdate,
    adminDelete,
  };
}

export type RoadmapService = ReturnType<typeof createRoadmap>;
