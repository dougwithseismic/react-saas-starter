import {
  type AiAgentsQuery,
  type AnalyticsConversionQuery,
  type AnalyticsWindow,
  adImportResultSchema,
  adReturnsReportSchema,
  aiAgentsReportSchema,
  analyticsContentSchema,
  analyticsConversionSchema,
  analyticsOverviewSchema,
  experimentSpeedSchema,
  firstTouchResponseSchema,
  type RevenueWindow,
  revenueReportSchema,
  type SpeedWindow,
  speedSummarySchema,
  type VitalsDevice,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, post } from "../../lib/api";

export const analyticsKey = ["admin", "analytics"] as const;

export const contentSorts = ["value", "new", "stale"] as const;
export type ContentSort = (typeof contentSorts)[number];

/** MRR, its movements and what else was paid (PRD 127). */
export const revenueOptions = (
  months: RevenueWindow,
  plan?: string,
  currency?: string,
) =>
  queryOptions({
    queryKey: [
      ...analyticsKey,
      "revenue",
      months,
      plan ?? null,
      currency ?? null,
    ],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/revenue?${new URLSearchParams({
          months: String(months),
          ...(plan ? { plan } : {}),
          ...(currency ? { currency } : {}),
        })}`,
        revenueReportSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60_000,
  });

/** Ad spend beside Stripe revenue (PRD 103, part B). */
export const adReturnsOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: [...analyticsKey, "ads", days],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/ads?days=${days}`,
        adReturnsReportSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** "Import now": the last 28 days from Meta, at once. */
export const importAdSpend = () =>
  post("/api/admin/analytics/ads/import", adImportResultSchema);

export const overviewOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: [...analyticsKey, "overview", days],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/overview?days=${days}`,
        analyticsOverviewSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** The measured baseline for a page and goal; off until both are chosen. */
export const conversionOptions = (query: AnalyticsConversionQuery | null) =>
  queryOptions({
    queryKey: [...analyticsKey, "conversion", query],
    queryFn: () =>
      post("/api/admin/analytics/conversion", analyticsConversionSchema, query),
    enabled: query !== null,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

/** The content report and funnel (PRD 38), optionally for one landing page. */
export const contentOptions = (days: AnalyticsWindow, page?: string) =>
  queryOptions({
    queryKey: [...analyticsKey, "content", days, page ?? null],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/content?${new URLSearchParams({
          days: String(days),
          ...(page ? { page } : {}),
        })}`,
        analyticsContentSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** Where an account or organisation first came from. */
export const firstTouchOptions = (
  subject: { userId: string } | { organizationId: string },
) =>
  queryOptions({
    queryKey: [...analyticsKey, "first-touch", subject],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/first-touch?${new URLSearchParams(subject)}`,
        firstTouchResponseSchema,
        signal,
      ),
    staleTime: 5 * 60_000,
  });

/** Real-user speed (PRD 69) for the site, its pages and test variants. */
export const speedOptions = (days: SpeedWindow, device?: VitalsDevice) =>
  queryOptions({
    queryKey: [...analyticsKey, "speed", days, device ?? null],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/speed?${new URLSearchParams({
          days: String(days),
          ...(device ? { device } : {}),
        })}`,
        speedSummarySchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** One test's speed per variant, over its whole run. */
export const experimentSpeedOptions = (experimentId: string) =>
  queryOptions({
    queryKey: [...analyticsKey, "speed", "experiment", experimentId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/speed/experiments/${encodeURIComponent(experimentId)}`,
        experimentSpeedSchema,
        signal,
      ),
    staleTime: 5 * 60_000,
    // The demo's sample tests aren't stored, so they have no speed: 404.
    retry: false,
  });

function aiAgentsParams(query: AiAgentsQuery) {
  return new URLSearchParams({
    days: String(query.days),
    ...(query.intent ? { intent: query.intent } : {}),
    ...(query.provider ? { provider: query.provider } : {}),
    ...(query.bot ? { bot: query.bot } : {}),
    ...(query.path ? { path: query.path } : {}),
  });
}

/** Server-side AI crawler and live assistant fetch analytics (PRD 185 & 186). */
export const aiAgentsOptions = (query: AiAgentsQuery) =>
  queryOptions({
    queryKey: [
      ...analyticsKey,
      "ai-agents",
      query.days,
      query.intent ?? null,
      query.provider ?? null,
      query.bot ?? null,
      query.path ?? null,
    ],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/ai-agents?${aiAgentsParams(query)}`,
        aiAgentsReportSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** Download URL for the AI agents CSV export matching the active filters. */
export const aiAgentsExportUrl = (query: AiAgentsQuery) =>
  `/api/admin/analytics/ai-agents/export?${aiAgentsParams(query)}`;
