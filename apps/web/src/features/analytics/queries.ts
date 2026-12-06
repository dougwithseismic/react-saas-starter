import {
  type AnalyticsConversionQuery,
  type AnalyticsWindow,
  adImportResultSchema,
  adReturnsReportSchema,
  analyticsContentSchema,
  analyticsConversionSchema,
  analyticsOverviewSchema,
  analyticsWindowSchema,
  experimentSpeedSchema,
  firstTouchResponseSchema,
  type RevenueWindow,
  revenueReportSchema,
  revenueWindows,
  type SpeedWindow,
  speedSummarySchema,
  speedWindows,
  type VitalsDevice,
  videoKeySchema,
  vitalsDevices,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post } from "../../lib/api";

export const analyticsKey = ["admin", "analytics"] as const;

export const contentSorts = ["value", "new", "stale"] as const;
export type ContentSort = (typeof contentSorts)[number];

export const analyticsSearch = z.object({
  days: analyticsWindowSchema.optional(),
  // Traffic is the default view.
  view: z
    .enum([
      "content",
      "speed",
      "revenue",
      "store",
      "ads",
      "newsletter",
      "community",
      "videos",
    ])
    .optional()
    .catch(undefined),
  // The speed view's own window (PRD 69): 7 or 28 days, 28 by default.
  range: z.coerce
    .number()
    .refine((days) => (speedWindows as readonly number[]).includes(days))
    .transform((days) => days as SpeedWindow)
    .optional()
    .catch(undefined),
  device: z.enum(vitalsDevices).optional().catch(undefined),
  // The content view's funnel, narrowed to one landing page.
  page: z.string().startsWith("/").max(300).optional().catch(undefined),
  sort: z.enum(["new", "stale"]).optional().catch(undefined),
  // The newsletter view's credit (PRD 100, part B): last touch by default.
  touch: z.enum(["first"]).optional().catch(undefined),
  // The ads view's open campaign (PRD 103, part B): Meta's campaign id, or
  // "none" for the visits matched to no campaign.
  campaign: z.string().max(100).optional().catch(undefined),
  // The videos view's open video (PRD 132): its key, `youtube:<id>` etc.
  video: videoKeySchema.optional().catch(undefined),
  // That video's curves from one page's views: the page's path.
  videoPage: z.string().max(300).startsWith("/").optional().catch(undefined),
  // The revenue view (PRD 127): its window in months (12 by default), one
  // plan's MRR, and the currency when the site has sold in several.
  months: z.coerce
    .number()
    .refine((months) => (revenueWindows as readonly number[]).includes(months))
    .transform((months) => months as RevenueWindow)
    .optional()
    .catch(undefined),
  plan: z.string().max(60).optional().catch(undefined),
  currency: z.string().max(10).optional().catch(undefined),
});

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
