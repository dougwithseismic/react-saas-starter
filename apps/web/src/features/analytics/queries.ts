import {
  type AnalyticsConversionQuery,
  type AnalyticsWindow,
  analyticsContentSchema,
  analyticsConversionSchema,
  analyticsOverviewSchema,
  analyticsWindowSchema,
  firstTouchResponseSchema,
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
  view: z.enum(["content"]).optional().catch(undefined),
  // The content view's funnel, narrowed to one landing page.
  page: z.string().startsWith("/").max(300).optional().catch(undefined),
  sort: z.enum(["new", "stale"]).optional().catch(undefined),
});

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
