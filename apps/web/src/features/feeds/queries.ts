/*
 * Admin → Store → Feeds' reads (PRD 103, parts A and C2): the feeds with
 * Meta's and Google's connections, one feed's health and preview, a
 * product's and the categories' feed details, and the ad platforms' events.
 */
import {
  feedCategoriesSchema,
  feedDetailSchema,
  feedProductSchema,
  feedSchema,
  merchantStatusSchema,
  metaEventsSchema,
  metaStatusSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query-client";

export const feedListSchema = z.object({
  feeds: z.array(feedSchema),
  meta: metaStatusSchema,
  merchant: merchantStatusSchema,
});

export const feedsOptions = queryOptions({
  queryKey: ["admin-feeds"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/feeds", feedListSchema, signal),
});

export const feedOptions = (feedId: string) =>
  queryOptions({
    queryKey: ["admin-feeds", feedId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/feeds/${encodeURIComponent(feedId)}`,
        feedDetailSchema,
        signal,
      ),
  });

export const feedProductOptions = (productId: string) =>
  queryOptions({
    queryKey: ["admin-feed-product", productId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/feed-products/${encodeURIComponent(productId)}`,
        feedProductSchema,
        signal,
      ),
  });

export const feedCategoriesOptions = queryOptions({
  queryKey: ["admin-feed-categories"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/feed-categories", feedCategoriesSchema, signal),
});

export const metaEventsOptions = queryOptions({
  queryKey: ["admin-meta-events"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/meta", metaEventsSchema, signal),
});

/** After a change: every feed reads again (each is built at once). */
export const refreshFeeds = () =>
  queryClient.invalidateQueries({ queryKey: ["admin-feeds"] });
