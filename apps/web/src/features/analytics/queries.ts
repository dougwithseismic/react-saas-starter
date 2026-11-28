import {
  type AnalyticsConversionQuery,
  type AnalyticsWindow,
  analyticsConversionSchema,
  analyticsOverviewSchema,
  analyticsWindowSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post } from "../../lib/api";

export const analyticsKey = ["admin", "analytics"] as const;

export const analyticsSearch = z.object({
  days: analyticsWindowSchema.optional(),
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
