import { randomUUID } from "node:crypto";
import {
  type ActivationState,
  type ActivationStepKey,
  type AdminHealthOverview,
  type AdminHealthRefreshResponse,
  activationSteps,
  computeHealthScore,
  computeNpsSummary,
  type HealthFactor,
  type HealthMetrics,
  type HealthSignals,
  isReadOnly,
  meterAllowance,
  type NpsPrompt,
  type NpsResponseItem,
  type NpsSubmitResult,
  npsCategoryOf,
  npsCooldownDays,
  plans,
  resolvePlan,
  type WorkspaceHealthItem,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  schema,
} from "@repo/db";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { Notifications } from "../notifications/service.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const {
  dunningNotices,
  member,
  npsResponses,
  orgActivationState,
  orgApiKeys,
  orgHealthSnapshots,
  organization,
  planGrants,
  roadmapItems,
  roadmapVotes,
  session: sessionTable,
  subscriptions,
  supportContacts,
  supportConversations,
  usagePeriods,
  user: userTable,
} = schema;

export type HealthServiceOptions = {
  notifications?: Pick<Notifications, "notify">;
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
};

type SubscriptionRow = {
  organizationId: string;
  plan: string | null;
  status: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  endedAt: Date | null;
  paymentFailedAt: Date | null;
  stripeEventAt: Date;
  updatedAt: Date;
};

function subscriptionPriority(status: string): number {
  switch (status) {
    case "active":
      return 5;
    case "trialing":
      return 4;
    case "past_due":
      return 3;
    case "unpaid":
      return 2;
    case "paused":
      return 1;
    default:
      return 0;
  }
}

function pickBestSubscription(rows: SubscriptionRow[]): SubscriptionRow | null {
  if (rows.length === 0) return null;
  return (
    [...rows].sort((a, b) => {
      const pDiff =
        subscriptionPriority(b.status) - subscriptionPriority(a.status);
      if (pDiff !== 0) return pDiff;
      return b.stripeEventAt.getTime() - a.stripeEventAt.getTime();
    })[0] ?? null
  );
}

export function createHealth(db: Database, options: HealthServiceOptions = {}) {
  const { notifications, logger, now = () => new Date() } = options;

  async function verifyMembership(
    organizationId: string | null | undefined,
    userId: string,
  ): Promise<string | null> {
    if (!organizationId) return null;
    const [row] = await db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
        ),
      )
      .limit(1);
    return row ? row.organizationId : null;
  }

  async function getActivation(
    organizationId: string,
    userId: string,
  ): Promise<ActivationState> {
    const current = now();
    const [
      stateRows,
      userRows,
      memberCountRows,
      paidSubRows,
      grantRows,
      apiKeyCountRows,
      roadmapVoteRows,
      roadmapItemRows,
    ] = await Promise.all([
      db
        .select()
        .from(orgActivationState)
        .where(eq(orgActivationState.organizationId, organizationId))
        .limit(1),
      db
        .select({ emailVerified: userTable.emailVerified })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1),
      db
        .select({ total: count() })
        .from(member)
        .where(eq(member.organizationId, organizationId)),
      db
        .select({
          plan: subscriptions.plan,
          status: subscriptions.status,
        })
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.organizationId, organizationId),
            inArray(subscriptions.status, ["active", "trialing"]),
            inArray(subscriptions.plan, ["pro", "team"]),
          ),
        )
        .limit(1),
      db
        .select({ id: planGrants.id })
        .from(planGrants)
        .where(
          and(
            eq(planGrants.organizationId, organizationId),
            isNull(planGrants.revokedAt),
            gte(planGrants.endsAt, current),
          ),
        )
        .limit(1),
      db
        .select({ total: count() })
        .from(orgApiKeys)
        .where(
          and(
            eq(orgApiKeys.organizationId, organizationId),
            isNull(orgApiKeys.revokedAt),
          ),
        ),
      db
        .select({ id: roadmapVotes.id })
        .from(roadmapVotes)
        .where(
          or(
            eq(roadmapVotes.organizationId, organizationId),
            eq(roadmapVotes.userId, userId),
          ),
        )
        .limit(1),
      db
        .select({ id: roadmapItems.id })
        .from(roadmapItems)
        .where(
          or(
            eq(roadmapItems.organizationId, organizationId),
            eq(roadmapItems.authorUserId, userId),
          ),
        )
        .limit(1),
    ]);

    const state = stateRows[0];
    const explicit = new Set<string>(state?.completedSteps ?? []);
    const autoMap: Record<ActivationStepKey, boolean> = {
      verify_email: Boolean(userRows[0]?.emailVerified),
      invite_teammate: Number(memberCountRows[0]?.total ?? 0) > 1,
      choose_plan: paidSubRows.length > 0 || grantRows.length > 0,
      create_api_key: Number(apiKeyCountRows[0]?.total ?? 0) > 0,
      vote_roadmap: roadmapVoteRows.length > 0 || roadmapItemRows.length > 0,
    };

    const steps = activationSteps.map((def) => {
      const auto = autoMap[def.key];
      const completed = auto || explicit.has(def.key);
      return {
        ...def,
        completed,
        auto,
      };
    });

    const completedCount = steps.filter((step) => step.completed).length;
    const totalCount = steps.length;
    const percent = Math.round((completedCount / totalCount) * 100);

    return {
      organizationId,
      steps,
      completedCount,
      totalCount,
      percent,
      dismissed: Boolean(state?.dismissedAt),
      dismissedAt: state?.dismissedAt ? state.dismissedAt.toISOString() : null,
    };
  }

  async function completeActivationStep(
    organizationId: string,
    userId: string,
    stepKey: ActivationStepKey,
  ): Promise<ActivationState> {
    const [existing] = await db
      .select()
      .from(orgActivationState)
      .where(eq(orgActivationState.organizationId, organizationId))
      .limit(1);

    const nextSteps = Array.from(
      new Set([...(existing?.completedSteps ?? []), stepKey]),
    );
    const updatedAt = now();

    await db
      .insert(orgActivationState)
      .values({
        organizationId,
        completedSteps: nextSteps,
        dismissedAt: existing?.dismissedAt ?? null,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: orgActivationState.organizationId,
        set: {
          completedSteps: nextSteps,
          updatedAt,
        },
      });

    return getActivation(organizationId, userId);
  }

  async function dismissActivation(
    organizationId: string,
    userId: string,
    dismissed: boolean,
  ): Promise<ActivationState> {
    const updatedAt = now();
    const dismissedAt = dismissed ? updatedAt : null;

    await db
      .insert(orgActivationState)
      .values({
        organizationId,
        completedSteps: [],
        dismissedAt,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: orgActivationState.organizationId,
        set: {
          dismissedAt,
          updatedAt,
        },
      });

    return getActivation(organizationId, userId);
  }

  async function refreshAllHealthSnapshots(): Promise<AdminHealthRefreshResponse> {
    const computedAt = now();
    const sevenDaysAgo = new Date(computedAt.getTime() - 7 * DAY_MS);
    const thirtyDaysAgo = new Date(computedAt.getTime() - 30 * DAY_MS);

    const orgs = await db
      .select({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
      })
      .from(organization);

    if (orgs.length === 0) {
      return { refreshed: 0, computedAt: computedAt.toISOString() };
    }

    const [
      allMembers,
      verifiedUsers,
      recentSessions,
      allSubs,
      activeGrants,
      activeDunning,
      openSupportRows,
      activationRows,
      activeApiKeys,
      allRoadmapVotes,
      allRoadmapItems,
      answeredNpsRows,
      apiUsageRows,
    ] = await Promise.all([
      db
        .select({
          organizationId: member.organizationId,
          userId: member.userId,
        })
        .from(member),
      db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.emailVerified, true)),
      db
        .select({
          userId: sessionTable.userId,
          updatedAt: sessionTable.updatedAt,
          createdAt: sessionTable.createdAt,
        })
        .from(sessionTable)
        .where(
          or(
            gte(sessionTable.updatedAt, thirtyDaysAgo),
            gte(sessionTable.createdAt, thirtyDaysAgo),
          ),
        ),
      db
        .select({
          organizationId: subscriptions.organizationId,
          plan: subscriptions.plan,
          status: subscriptions.status,
          cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
          canceledAt: subscriptions.canceledAt,
          endedAt: subscriptions.endedAt,
          paymentFailedAt: subscriptions.paymentFailedAt,
          stripeEventAt: subscriptions.stripeEventAt,
          updatedAt: subscriptions.updatedAt,
        })
        .from(subscriptions),
      db
        .select({
          organizationId: planGrants.organizationId,
          plan: planGrants.plan,
        })
        .from(planGrants)
        .where(
          and(isNull(planGrants.revokedAt), gte(planGrants.endsAt, computedAt)),
        ),
      db
        .select({ organizationId: dunningNotices.organizationId })
        .from(dunningNotices)
        .where(
          and(
            inArray(dunningNotices.status, ["pending", "sent"]),
            isNull(dunningNotices.cancelledAt),
          ),
        ),
      db
        .select({
          conversationId: supportConversations.id,
          userId: supportContacts.userId,
        })
        .from(supportConversations)
        .innerJoin(
          supportContacts,
          eq(supportConversations.contactId, supportContacts.id),
        )
        .where(
          and(
            ne(supportConversations.status, "resolved"),
            isNull(supportConversations.resolvedAt),
            isNotNull(supportContacts.userId),
          ),
        ),
      db.select().from(orgActivationState),
      db
        .select({ organizationId: orgApiKeys.organizationId })
        .from(orgApiKeys)
        .where(isNull(orgApiKeys.revokedAt)),
      db
        .select({
          organizationId: roadmapVotes.organizationId,
          userId: roadmapVotes.userId,
        })
        .from(roadmapVotes),
      db
        .select({
          organizationId: roadmapItems.organizationId,
          authorUserId: roadmapItems.authorUserId,
        })
        .from(roadmapItems),
      db
        .select({
          organizationId: npsResponses.organizationId,
          score: npsResponses.score,
          createdAt: npsResponses.createdAt,
        })
        .from(npsResponses)
        .where(
          and(
            isNotNull(npsResponses.score),
            isNotNull(npsResponses.organizationId),
          ),
        )
        .orderBy(desc(npsResponses.createdAt)),
      db
        .select({
          organizationId: usagePeriods.organizationId,
          used: usagePeriods.used,
          periodEnd: usagePeriods.periodEnd,
        })
        .from(usagePeriods)
        .where(
          and(
            eq(usagePeriods.meter, "apiCalls"),
            gte(usagePeriods.periodEnd, computedAt),
          ),
        )
        .orderBy(desc(usagePeriods.periodEnd)),
    ]);

    const verifiedUserIds = new Set(verifiedUsers.map((row) => row.id));
    const membersByOrg = new Map<string, Set<string>>();
    for (const row of allMembers) {
      let set = membersByOrg.get(row.organizationId);
      if (!set) {
        set = new Set();
        membersByOrg.set(row.organizationId, set);
      }
      set.add(row.userId);
    }

    const latestActivityByUser = new Map<string, number>();
    for (const row of recentSessions) {
      const ts = Math.max(row.updatedAt.getTime(), row.createdAt.getTime());
      const prev = latestActivityByUser.get(row.userId) ?? 0;
      if (ts > prev) latestActivityByUser.set(row.userId, ts);
    }

    const subsByOrg = new Map<string, SubscriptionRow[]>();
    for (const row of allSubs) {
      const list = subsByOrg.get(row.organizationId) ?? [];
      list.push(row);
      subsByOrg.set(row.organizationId, list);
    }

    const grantPlanByOrg = new Map<string, string>();
    for (const row of activeGrants) {
      if (!grantPlanByOrg.has(row.organizationId)) {
        grantPlanByOrg.set(row.organizationId, row.plan);
      }
    }

    const dunningOrgIds = new Set(
      activeDunning.map((row) => row.organizationId),
    );

    const openSupportByUser = new Map<string, Set<string>>();
    for (const row of openSupportRows) {
      if (!row.userId) continue;
      let set = openSupportByUser.get(row.userId);
      if (!set) {
        set = new Set();
        openSupportByUser.set(row.userId, set);
      }
      set.add(row.conversationId);
    }

    const activationByOrg = new Map(
      activationRows.map((row) => [
        row.organizationId,
        new Set<string>(row.completedSteps ?? []),
      ]),
    );
    const apiKeyOrgIds = new Set(
      activeApiKeys.map((row) => row.organizationId),
    );
    const roadmapOrgIds = new Set<string>();
    const roadmapUserIds = new Set<string>();
    for (const row of allRoadmapVotes) {
      if (row.organizationId) roadmapOrgIds.add(row.organizationId);
      roadmapUserIds.add(row.userId);
    }
    for (const row of allRoadmapItems) {
      if (row.organizationId) roadmapOrgIds.add(row.organizationId);
      if (row.authorUserId) roadmapUserIds.add(row.authorUserId);
    }

    const latestNpsByOrg = new Map<string, number>();
    for (const row of answeredNpsRows) {
      if (
        row.organizationId &&
        row.score !== null &&
        !latestNpsByOrg.has(row.organizationId)
      ) {
        latestNpsByOrg.set(row.organizationId, row.score);
      }
    }

    const apiUsageByOrg = new Map<string, number>();
    for (const row of apiUsageRows) {
      if (!apiUsageByOrg.has(row.organizationId)) {
        apiUsageByOrg.set(row.organizationId, Number(row.used ?? 0));
      }
    }

    for (const org of orgs) {
      const orgMembers = membersByOrg.get(org.id) ?? new Set<string>();
      const memberCount = orgMembers.size;

      let activeUsers7d = 0;
      let activeUsers30d = 0;
      let anyVerifiedMember = false;
      let anyRoadmapMember = roadmapOrgIds.has(org.id);
      const openConvIds = new Set<string>();

      for (const uid of orgMembers) {
        if (verifiedUserIds.has(uid)) anyVerifiedMember = true;
        if (roadmapUserIds.has(uid)) anyRoadmapMember = true;
        const lastTs = latestActivityByUser.get(uid);
        if (lastTs !== undefined) {
          if (lastTs >= thirtyDaysAgo.getTime()) activeUsers30d += 1;
          if (lastTs >= sevenDaysAgo.getTime()) activeUsers7d += 1;
        }
        const convs = openSupportByUser.get(uid);
        if (convs) {
          for (const cid of convs) openConvIds.add(cid);
        }
      }

      const bestSub = pickBestSubscription(subsByOrg.get(org.id) ?? []);
      const grantPlan = grantPlanByOrg.get(org.id);
      const plan = bestSub
        ? resolvePlan(bestSub)
        : grantPlan === "pro" || grantPlan === "team"
          ? grantPlan
          : "free";
      const subscriptionStatus =
        bestSub?.status ?? (grantPlan ? "active" : null);
      const hasActiveDunning =
        dunningOrgIds.has(org.id) ||
        Boolean(
          bestSub &&
            bestSub.paymentFailedAt !== null &&
            bestSub.status !== "canceled" &&
            bestSub.status !== "incomplete_expired",
        );
      const recentlyCancelled = Boolean(
        bestSub &&
          (bestSub.cancelAtPeriodEnd ||
            (bestSub.status === "canceled" &&
              (!bestSub.endedAt || bestSub.endedAt >= thirtyDaysAgo))),
      );

      const explicitSteps = activationByOrg.get(org.id) ?? new Set<string>();
      const autoActivation: Record<ActivationStepKey, boolean> = {
        verify_email: anyVerifiedMember,
        invite_teammate: memberCount > 1,
        choose_plan:
          plan !== "free" &&
          (subscriptionStatus === "active" ||
            subscriptionStatus === "trialing"),
        create_api_key: apiKeyOrgIds.has(org.id),
        vote_roadmap: anyRoadmapMember,
      };
      const completedActivationCount = activationSteps.filter(
        (step) => autoActivation[step.key] || explicitSteps.has(step.key),
      ).length;
      const activationPercent = Math.round(
        (completedActivationCount / activationSteps.length) * 100,
      );

      const seatLimit = plans[plan].entitlements.seats;
      const apiCallsUsed = apiUsageByOrg.get(org.id) ?? 0;
      const apiCallsIncluded = meterAllowance(plan, "apiCalls").included;
      const openSupportCount = openConvIds.size;
      const latestNpsScore = latestNpsByOrg.get(org.id) ?? null;

      const signals: HealthSignals = {
        memberCount,
        activeUsers7d,
        activeUsers30d,
        activationPercent,
        plan,
        subscriptionStatus,
        hasActiveDunning,
        recentlyCancelled,
        seatLimit,
        apiCallsUsed,
        apiCallsIncluded,
        openSupportCount,
        latestNpsScore,
      };

      const result = computeHealthScore(signals);
      const metrics: HealthMetrics = {
        memberCount,
        activeUsers7d,
        activeUsers30d,
        activationPercent,
        plan,
        subscriptionStatus,
        hasActiveDunning,
        recentlyCancelled,
        seatLimit,
        apiCallsUsed,
        apiCallsIncluded,
        openSupportCount,
        latestNpsScore,
      };

      await db
        .insert(orgHealthSnapshots)
        .values({
          organizationId: org.id,
          score: result.score,
          band: result.band,
          expansionReady: result.expansionReady,
          factors: result.factors,
          metrics,
          computedAt,
        })
        .onConflictDoUpdate({
          target: orgHealthSnapshots.organizationId,
          set: {
            score: result.score,
            band: result.band,
            expansionReady: result.expansionReady,
            factors: result.factors,
            metrics,
            computedAt,
          },
        });
    }

    return { refreshed: orgs.length, computedAt: computedAt.toISOString() };
  }

  async function getAdminOverview(
    privacy?: Privacy,
  ): Promise<AdminHealthOverview> {
    const [existingCountRows, orgCountRows] = await Promise.all([
      db.select({ total: count() }).from(orgHealthSnapshots),
      db.select({ total: count() }).from(organization),
    ]);
    if (
      Number(existingCountRows[0]?.total ?? 0) === 0 &&
      Number(orgCountRows[0]?.total ?? 0) > 0
    ) {
      await refreshAllHealthSnapshots();
    }

    const [snapshotRows, allScoreRows, recentResponseRows] = await Promise.all([
      db
        .select({
          organizationId: orgHealthSnapshots.organizationId,
          organizationName: organization.name,
          organizationSlug: organization.slug,
          score: orgHealthSnapshots.score,
          band: orgHealthSnapshots.band,
          expansionReady: orgHealthSnapshots.expansionReady,
          factors: orgHealthSnapshots.factors,
          metrics: orgHealthSnapshots.metrics,
          computedAt: orgHealthSnapshots.computedAt,
        })
        .from(orgHealthSnapshots)
        .innerJoin(
          organization,
          eq(orgHealthSnapshots.organizationId, organization.id),
        )
        .orderBy(asc(orgHealthSnapshots.score), asc(organization.name)),
      db
        .select({ score: npsResponses.score })
        .from(npsResponses)
        .where(isNotNull(npsResponses.score)),
      db
        .select({
          id: npsResponses.id,
          userId: npsResponses.userId,
          userName: userTable.name,
          userEmail: userTable.email,
          organizationId: npsResponses.organizationId,
          organizationName: organization.name,
          score: npsResponses.score,
          category: npsResponses.category,
          comment: npsResponses.comment,
          createdAt: npsResponses.createdAt,
        })
        .from(npsResponses)
        .innerJoin(userTable, eq(npsResponses.userId, userTable.id))
        .leftJoin(
          organization,
          eq(npsResponses.organizationId, organization.id),
        )
        .where(isNotNull(npsResponses.score))
        .orderBy(desc(npsResponses.createdAt))
        .limit(100),
    ]);

    const workspaces: WorkspaceHealthItem[] = snapshotRows.map((row) => {
      const rawMetrics = (row.metrics ?? {}) as Partial<HealthMetrics>;
      const plan =
        rawMetrics.plan === "pro" || rawMetrics.plan === "team"
          ? rawMetrics.plan
          : "free";
      const metrics: HealthMetrics = {
        memberCount: Number(rawMetrics.memberCount ?? 0),
        activeUsers7d: Number(rawMetrics.activeUsers7d ?? 0),
        activeUsers30d: Number(rawMetrics.activeUsers30d ?? 0),
        activationPercent: Number(rawMetrics.activationPercent ?? 0),
        plan,
        subscriptionStatus: rawMetrics.subscriptionStatus ?? null,
        hasActiveDunning: Boolean(rawMetrics.hasActiveDunning),
        recentlyCancelled: Boolean(rawMetrics.recentlyCancelled),
        seatLimit:
          typeof rawMetrics.seatLimit === "number"
            ? rawMetrics.seatLimit
            : plans[plan].entitlements.seats,
        apiCallsUsed: Number(rawMetrics.apiCallsUsed ?? 0),
        apiCallsIncluded:
          typeof rawMetrics.apiCallsIncluded === "number"
            ? rawMetrics.apiCallsIncluded
            : meterAllowance(plan, "apiCalls").included,
        openSupportCount: Number(rawMetrics.openSupportCount ?? 0),
        latestNpsScore:
          typeof rawMetrics.latestNpsScore === "number"
            ? rawMetrics.latestNpsScore
            : null,
      };
      const band =
        row.band === "healthy" ||
        row.band === "at_risk" ||
        row.band === "critical"
          ? row.band
          : "at_risk";
      const factors = (row.factors ?? []) as HealthFactor[];

      return {
        organizationId: row.organizationId,
        organizationName: privacy
          ? privacy.name(row.organizationName, row.organizationId)
          : row.organizationName,
        organizationSlug: privacy
          ? privacy.email(row.organizationSlug, row.organizationId)
          : row.organizationSlug,
        plan,
        score: row.score,
        band,
        expansionReady: row.expansionReady,
        factors,
        metrics,
        computedAt: row.computedAt.toISOString(),
      };
    });

    const responses: NpsResponseItem[] = recentResponseRows
      .filter(
        (
          row,
        ): row is typeof row & {
          score: number;
          category: "promoter" | "passive" | "detractor";
        } =>
          row.score !== null &&
          (row.category === "promoter" ||
            row.category === "passive" ||
            row.category === "detractor"),
      )
      .map((row) => ({
        id: row.id,
        userId: row.userId,
        userName: privacy
          ? privacy.name(row.userName, row.userId)
          : row.userName,
        userEmail: privacy
          ? privacy.email(row.userEmail, row.userId)
          : row.userEmail,
        organizationId: row.organizationId,
        organizationName: row.organizationName
          ? privacy
            ? privacy.name(row.organizationName, row.organizationId)
            : row.organizationName
          : null,
        score: row.score,
        category: row.category,
        comment:
          row.comment && privacy
            ? privacy.text(row.comment, row.id, row.userId)
            : row.comment,
        createdAt: row.createdAt.toISOString(),
      }));

    const scores = allScoreRows
      .map((row) => row.score)
      .filter((score): score is number => typeof score === "number");
    const npsSummary = computeNpsSummary(scores);

    const totalWorkspaces = workspaces.length;
    const avgScore =
      totalWorkspaces === 0
        ? null
        : Math.round(
            workspaces.reduce((sum, item) => sum + item.score, 0) /
              totalWorkspaces,
          );
    const healthyCount = workspaces.filter(
      (item) => item.band === "healthy",
    ).length;
    const atRiskCount = workspaces.filter(
      (item) => item.band === "at_risk",
    ).length;
    const criticalCount = workspaces.filter(
      (item) => item.band === "critical",
    ).length;
    const expansionReadyCount = workspaces.filter(
      (item) => item.expansionReady,
    ).length;

    return {
      summary: {
        avgScore,
        totalWorkspaces,
        healthyCount,
        atRiskCount,
        criticalCount,
        expansionReadyCount,
        npsSummary,
      },
      workspaces,
      responses,
    };
  }

  async function getNpsPrompt(
    userId: string,
    role?: string | null,
  ): Promise<NpsPrompt> {
    if (isReadOnly(role)) {
      return { show: false, cooldownDays: npsCooldownDays };
    }
    const [latest] = await db
      .select({ createdAt: npsResponses.createdAt })
      .from(npsResponses)
      .where(eq(npsResponses.userId, userId))
      .orderBy(desc(npsResponses.createdAt))
      .limit(1);

    if (!latest) {
      return { show: true, cooldownDays: npsCooldownDays };
    }

    const elapsedMs = now().getTime() - latest.createdAt.getTime();
    return {
      show: elapsedMs >= npsCooldownDays * DAY_MS,
      cooldownDays: npsCooldownDays,
    };
  }

  async function submitNps(input: {
    userId: string;
    organizationId?: string | null;
    score: number;
    comment?: string;
  }): Promise<NpsSubmitResult> {
    const resolvedOrgId = await verifyMembership(
      input.organizationId,
      input.userId,
    );
    const category = npsCategoryOf(input.score);
    const comment = input.comment?.trim() ? input.comment.trim() : null;
    const id = `nps_${randomUUID().replaceAll("-", "")}`;
    const createdAt = now();

    await db.insert(npsResponses).values({
      id,
      userId: input.userId,
      organizationId: resolvedOrgId,
      score: input.score,
      category,
      comment,
      createdAt,
    });

    // Notify admins best-effort whenever a detractor responds.
    if (input.score <= 6 && notifications) {
      try {
        const [admins, submitterRows, orgRows] = await Promise.all([
          db
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.role, "admin")),
          db
            .select({ name: userTable.name, email: userTable.email })
            .from(userTable)
            .where(eq(userTable.id, input.userId))
            .limit(1),
          resolvedOrgId
            ? db
                .select({ name: organization.name })
                .from(organization)
                .where(eq(organization.id, resolvedOrgId))
                .limit(1)
            : Promise.resolve([]),
        ]);
        const submitter = submitterRows[0];
        const orgName = orgRows[0]?.name;
        const actorName = submitter?.name ?? submitter?.email ?? "A customer";
        const contextPart = orgName ? ` from ${orgName}` : "";
        const commentPart = comment ? ` — "${comment}"` : "";
        await Promise.all(
          admins.map((admin) =>
            notifications.notify({
              userId: admin.id,
              organizationId: resolvedOrgId,
              category: "product",
              title: `Detractor NPS feedback (${input.score}/10)`,
              body: `${actorName}${contextPart} rated ${input.score}/10${commentPart}`,
              href: "/admin/health",
              actorName,
              metadata: {
                npsResponseId: id,
                score: input.score,
                category,
              },
            }),
          ),
        );
      } catch (error) {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Health: best-effort detractor NPS admin notification failed",
        );
      }
    }

    return {
      id,
      score: input.score,
      category,
      createdAt: createdAt.toISOString(),
    };
  }

  async function dismissNps(input: {
    userId: string;
    organizationId?: string | null;
  }): Promise<NpsSubmitResult> {
    const resolvedOrgId = await verifyMembership(
      input.organizationId,
      input.userId,
    );
    const id = `nps_${randomUUID().replaceAll("-", "")}`;
    const createdAt = now();

    await db.insert(npsResponses).values({
      id,
      userId: input.userId,
      organizationId: resolvedOrgId,
      score: null,
      category: "dismissed",
      comment: null,
      createdAt,
    });

    return {
      id,
      score: null,
      category: "dismissed",
      createdAt: createdAt.toISOString(),
    };
  }

  return {
    getActivation,
    completeActivationStep,
    dismissActivation,
    refreshAllHealthSnapshots,
    getAdminOverview,
    getNpsPrompt,
    submitNps,
    dismissNps,
  };
}

export type HealthService = ReturnType<typeof createHealth>;
