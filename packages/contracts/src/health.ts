import { z } from "zod";
import { type PlanId, planIdSchema } from "./billing.js";

// Activation checklist, customer health score, churn radar & in-app NPS (PRD 170).

export const activationStepKeys = [
  "verify_email",
  "invite_teammate",
  "choose_plan",
  "create_api_key",
  "vote_roadmap",
] as const;
export type ActivationStepKey = (typeof activationStepKeys)[number];
export const activationStepKeySchema = z.enum(activationStepKeys);

export type ActivationStepDefinition = {
  key: ActivationStepKey;
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
};

export const activationSteps: readonly ActivationStepDefinition[] = [
  {
    key: "verify_email",
    title: "Verify your email",
    description:
      "Confirm your address so your account stays recoverable and ready for invites.",
    href: "/account",
    ctaLabel: "Account settings",
  },
  {
    key: "invite_teammate",
    title: "Invite a teammate",
    description:
      "Bring a colleague into your workspace to collaborate together.",
    href: "/organisation/members",
    ctaLabel: "Invite team",
  },
  {
    key: "choose_plan",
    title: "Choose a plan",
    description:
      "Start a paid plan or free trial to unlock higher limits and team controls.",
    href: "/organisation/billing",
    ctaLabel: "View plans",
  },
  {
    key: "create_api_key",
    title: "Create an API key",
    description:
      "Generate a scoped workspace key to integrate with your app or workflows.",
    href: "/organisation/api",
    ctaLabel: "API keys",
  },
  {
    key: "vote_roadmap",
    title: "Vote on the roadmap",
    description:
      "Upvote or suggest a feature so we prioritise what matters to your team.",
    href: "/roadmap",
    ctaLabel: "Open roadmap",
  },
] as const;

export const activationStepSchema = z.object({
  key: activationStepKeySchema,
  title: z.string(),
  description: z.string(),
  href: z.string(),
  ctaLabel: z.string(),
  completed: z.boolean(),
  auto: z.boolean(),
});
export type ActivationStep = z.infer<typeof activationStepSchema>;

export const activationStateSchema = z.object({
  organizationId: z.string(),
  steps: z.array(activationStepSchema),
  completedCount: z.number().int().nonnegative(),
  totalCount: z.number().int().positive(),
  percent: z.number().int().min(0).max(100),
  dismissed: z.boolean(),
  dismissedAt: z.string().nullable(),
});
export type ActivationState = z.infer<typeof activationStateSchema>;

export const activationDismissInputSchema = z.object({
  dismissed: z.boolean().default(true),
});
export type ActivationDismissInput = z.infer<
  typeof activationDismissInputSchema
>;

// Health scoring & churn radar
export const healthBands = ["healthy", "at_risk", "critical"] as const;
export type HealthBand = (typeof healthBands)[number];
export const healthBandSchema = z.enum(healthBands);

export const healthBandLabels: Record<HealthBand, string> = {
  healthy: "Healthy",
  at_risk: "At risk",
  critical: "Critical",
};

export const healthFactorImpacts = ["positive", "warning", "negative"] as const;
export type HealthFactorImpact = (typeof healthFactorImpacts)[number];

export const healthFactorSchema = z.object({
  key: z.string(),
  label: z.string(),
  impact: z.enum(healthFactorImpacts),
  detail: z.string(),
});
export type HealthFactor = z.infer<typeof healthFactorSchema>;

export type HealthSignals = {
  memberCount: number;
  activeUsers7d: number;
  activeUsers30d: number;
  activationPercent: number;
  plan: PlanId;
  subscriptionStatus: string | null;
  hasActiveDunning: boolean;
  recentlyCancelled?: boolean;
  seatLimit: number | null;
  apiCallsUsed: number;
  apiCallsIncluded: number | null;
  openSupportCount: number;
  latestNpsScore: number | null;
};

export type HealthScoreResult = {
  score: number;
  band: HealthBand;
  expansionReady: boolean;
  factors: HealthFactor[];
};

/**
 * Pure, deterministic customer health score (0..100) with risk band,
 * expansion-readiness flag, and human-readable contributing factors.
 */
export function computeHealthScore(signals: HealthSignals): HealthScoreResult {
  let raw = 55;
  const factors: HealthFactor[] = [];

  const members = Math.max(0, signals.memberCount);
  const active7d = Math.max(0, signals.activeUsers7d);
  const active30d = Math.max(active7d, Math.max(0, signals.activeUsers30d));
  const activation = Math.max(0, Math.min(100, signals.activationPercent));

  // 1. Activity recency (7d / 30d active sessions)
  if (active7d > 0) {
    const share = members > 0 ? active7d / members : 1;
    if (active7d >= 2 || share >= 0.5) {
      raw += 18;
      factors.push({
        key: "activity_7d",
        label: "Active this week",
        impact: "positive",
        detail: `${active7d} active ${active7d === 1 ? "member" : "members"} in the last 7 days`,
      });
    } else {
      raw += 10;
      factors.push({
        key: "activity_7d",
        label: "Recent activity",
        impact: "positive",
        detail: `${active7d} active ${active7d === 1 ? "member" : "members"} in the last 7 days`,
      });
    }
  } else if (active30d > 0) {
    raw -= 8;
    factors.push({
      key: "activity_30d",
      label: "Slowing activity",
      impact: "warning",
      detail: `No logins in 7 days (${active30d} active in the last 30 days)`,
    });
  } else {
    raw -= 25;
    factors.push({
      key: "inactive_30d",
      label: "Inactive 30d+",
      impact: "negative",
      detail: "No active member sessions in the last 30 days",
    });
  }

  // 2. Activation progress (0..100)
  if (activation >= 80) {
    raw += 15;
    factors.push({
      key: "activation_high",
      label: "Activated",
      impact: "positive",
      detail: `${Math.round(activation)}% of onboarding checklist complete`,
    });
  } else if (activation >= 40) {
    raw += 5;
  } else {
    raw -= 10;
    factors.push({
      key: "activation_low",
      label: "Low activation",
      impact: "warning",
      detail: `${Math.round(activation)}% of onboarding checklist complete`,
    });
  }

  // 3. Billing health
  const status = signals.subscriptionStatus;
  const billingFailing =
    signals.hasActiveDunning || status === "past_due" || status === "unpaid";
  const cancelled = Boolean(signals.recentlyCancelled) || status === "canceled";

  if (billingFailing) {
    raw -= 30;
    factors.push({
      key: "billing_failing",
      label: "Payment failing",
      impact: "negative",
      detail: signals.hasActiveDunning
        ? "Active failed-payment dunning reminders in progress"
        : `Subscription status is ${status}`,
    });
  } else if (cancelled) {
    raw -= 22;
    factors.push({
      key: "billing_cancelled",
      label: "Recently cancelled",
      impact: "negative",
      detail: "Subscription recently cancelled or scheduled to end",
    });
  } else if (signals.plan !== "free" && status === "active") {
    raw += 12;
    factors.push({
      key: "billing_active",
      label: "Paid plan active",
      impact: "positive",
      detail: `Active ${signals.plan} subscription in good standing`,
    });
  } else if (signals.plan !== "free" && status === "trialing") {
    raw += 6;
    factors.push({
      key: "billing_trial",
      label: "Active trial",
      impact: "positive",
      detail: `Currently trialing the ${signals.plan} plan`,
    });
  }

  // 4. Open unresolved support conversations
  const openSupport = Math.max(0, signals.openSupportCount);
  if (openSupport >= 3) {
    raw -= 14;
    factors.push({
      key: "support_backlog",
      label: "Open support backlog",
      impact: "negative",
      detail: `${openSupport} unresolved support conversations`,
    });
  } else if (openSupport >= 1) {
    raw -= 6;
    factors.push({
      key: "support_open",
      label: "Open support chat",
      impact: "warning",
      detail: `${openSupport} unresolved support ${openSupport === 1 ? "conversation" : "conversations"}`,
    });
  }

  // 5. Latest NPS score
  if (
    signals.latestNpsScore !== null &&
    Number.isFinite(signals.latestNpsScore)
  ) {
    const nps = signals.latestNpsScore;
    if (nps >= 9) {
      raw += 10;
      factors.push({
        key: "nps_promoter",
        label: "NPS promoter",
        impact: "positive",
        detail: `Latest NPS response rated ${nps}/10`,
      });
    } else if (nps <= 6) {
      raw -= 18;
      factors.push({
        key: "nps_detractor",
        label: "NPS detractor",
        impact: "negative",
        detail: `Latest NPS response rated ${nps}/10`,
      });
    }
  }

  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const band: HealthBand =
    score >= 70 ? "healthy" : score >= 45 ? "at_risk" : "critical";

  // 6. Seat & usage pressure (expansion readiness only when healthy)
  const seatUtil =
    signals.seatLimit !== null && signals.seatLimit > 0
      ? members / signals.seatLimit
      : null;
  const seatPressured =
    seatUtil !== null &&
    seatUtil >= 0.8 &&
    (signals.plan !== "free" || members >= 2);

  const apiUtil =
    signals.apiCallsIncluded !== null && signals.apiCallsIncluded > 0
      ? Math.max(0, signals.apiCallsUsed) / signals.apiCallsIncluded
      : null;
  const apiPressured = apiUtil !== null && apiUtil >= 0.8;

  const expansionReady = band === "healthy" && (seatPressured || apiPressured);

  if (expansionReady && seatPressured && signals.seatLimit !== null) {
    factors.push({
      key: "expansion_seats",
      label: "Seat limit nearing",
      impact: "positive",
      detail: `${members} of ${signals.seatLimit} seats used (${Math.round((seatUtil ?? 0) * 100)}%)`,
    });
  }
  if (expansionReady && apiPressured && signals.apiCallsIncluded !== null) {
    factors.push({
      key: "expansion_usage",
      label: "High API usage",
      impact: "positive",
      detail: `${signals.apiCallsUsed.toLocaleString("en-GB")} of ${signals.apiCallsIncluded.toLocaleString("en-GB")} API calls used (${Math.round((apiUtil ?? 0) * 100)}%)`,
    });
  }

  return { score, band, expansionReady, factors };
}

// In-app NPS
export const npsCooldownDays = 90;
export const npsCategories = [
  "promoter",
  "passive",
  "detractor",
  "dismissed",
] as const;
export type NpsCategory = (typeof npsCategories)[number];
export const npsCategorySchema = z.enum(npsCategories);

export type NpsAnsweredCategory = Exclude<NpsCategory, "dismissed">;

export function npsCategoryOf(score: number): NpsAnsweredCategory {
  if (score >= 9) return "promoter";
  if (score >= 7) return "passive";
  return "detractor";
}

export const npsSummarySchema = z.object({
  nps: z.number().int().min(-100).max(100).nullable(),
  total: z.number().int().nonnegative(),
  promoters: z.number().int().nonnegative(),
  passives: z.number().int().nonnegative(),
  detractors: z.number().int().nonnegative(),
});
export type NpsSummary = z.infer<typeof npsSummarySchema>;

/**
 * Pure NPS summary across 0..10 numeric scores.
 * Returns `nps: null` when there are no responses.
 */
export function computeNpsSummary(scores: readonly number[]): NpsSummary {
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  for (const score of scores) {
    if (!Number.isFinite(score) || score < 0 || score > 10) continue;
    const category = npsCategoryOf(score);
    if (category === "promoter") promoters += 1;
    else if (category === "passive") passives += 1;
    else detractors += 1;
  }
  const total = promoters + passives + detractors;
  const nps =
    total === 0 ? null : Math.round(((promoters - detractors) / total) * 100);
  return { nps, total, promoters, passives, detractors };
}

export const npsPromptSchema = z.object({
  show: z.boolean(),
  cooldownDays: z.number().int().positive(),
});
export type NpsPrompt = z.infer<typeof npsPromptSchema>;

export const npsRespondInputSchema = z.object({
  score: z.number().int().min(0).max(10),
  comment: z.string().trim().max(1000).optional(),
  organizationId: z.string().min(1).max(200).nullable().optional(),
});
export type NpsRespondInput = z.infer<typeof npsRespondInputSchema>;

export const npsDismissInputSchema = z.object({
  organizationId: z.string().min(1).max(200).nullable().optional(),
});
export type NpsDismissInput = z.infer<typeof npsDismissInputSchema>;

export const npsSubmitResultSchema = z.object({
  id: z.string(),
  score: z.number().int().min(0).max(10).nullable(),
  category: npsCategorySchema,
  createdAt: z.string(),
});
export type NpsSubmitResult = z.infer<typeof npsSubmitResultSchema>;

export const healthMetricsSchema = z.object({
  memberCount: z.number().int().nonnegative(),
  activeUsers7d: z.number().int().nonnegative(),
  activeUsers30d: z.number().int().nonnegative(),
  activationPercent: z.number().int().min(0).max(100),
  plan: planIdSchema,
  subscriptionStatus: z.string().nullable(),
  hasActiveDunning: z.boolean(),
  recentlyCancelled: z.boolean(),
  seatLimit: z.number().int().positive().nullable(),
  apiCallsUsed: z.number().int().nonnegative(),
  apiCallsIncluded: z.number().int().nonnegative().nullable(),
  openSupportCount: z.number().int().nonnegative(),
  latestNpsScore: z.number().int().min(0).max(10).nullable(),
});
export type HealthMetrics = z.infer<typeof healthMetricsSchema>;

export const workspaceHealthItemSchema = z.object({
  organizationId: z.string(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  plan: planIdSchema,
  score: z.number().int().min(0).max(100),
  band: healthBandSchema,
  expansionReady: z.boolean(),
  factors: z.array(healthFactorSchema),
  metrics: healthMetricsSchema,
  computedAt: z.string(),
});
export type WorkspaceHealthItem = z.infer<typeof workspaceHealthItemSchema>;

export const npsResponseItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  userEmail: z.string(),
  organizationId: z.string().nullable(),
  organizationName: z.string().nullable(),
  score: z.number().int().min(0).max(10),
  category: z.enum(["promoter", "passive", "detractor"]),
  comment: z.string().nullable(),
  createdAt: z.string(),
});
export type NpsResponseItem = z.infer<typeof npsResponseItemSchema>;

export const adminHealthSummarySchema = z.object({
  avgScore: z.number().int().min(0).max(100).nullable(),
  totalWorkspaces: z.number().int().nonnegative(),
  healthyCount: z.number().int().nonnegative(),
  atRiskCount: z.number().int().nonnegative(),
  criticalCount: z.number().int().nonnegative(),
  expansionReadyCount: z.number().int().nonnegative(),
  npsSummary: npsSummarySchema,
});
export type AdminHealthSummary = z.infer<typeof adminHealthSummarySchema>;

export const adminHealthOverviewSchema = z.object({
  summary: adminHealthSummarySchema,
  workspaces: z.array(workspaceHealthItemSchema),
  responses: z.array(npsResponseItemSchema),
});
export type AdminHealthOverview = z.infer<typeof adminHealthOverviewSchema>;

export const adminHealthRefreshResponseSchema = z.object({
  refreshed: z.number().int().nonnegative(),
  computedAt: z.string(),
});
export type AdminHealthRefreshResponse = z.infer<
  typeof adminHealthRefreshResponseSchema
>;
