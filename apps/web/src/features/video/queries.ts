import {
  type AnalyticsWindow,
  type VideoKey,
  videoDetailSchema,
  videoListSchema,
  videoTimelineSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

const path = (key: VideoKey) => encodeURIComponent(key);

/** A video's public markers, for visitors' timelines. */
export const videoTimelineOptions = (key: VideoKey) =>
  queryOptions({
    queryKey: ["video-timeline", key],
    queryFn: ({ signal }) =>
      api(`/api/videos/${path(key)}/timeline`, videoTimelineSchema, signal),
    staleTime: 5 * 60_000,
  });

/** Admin → Analytics → Videos. */
export const adminVideosOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: ["admin", "videos", "list", days],
    queryFn: ({ signal }) =>
      api(`/api/admin/videos?days=${days}`, videoListSchema, signal),
  });

/** Every query of one video's admin numbers, whatever the window or page. */
export const adminVideosKey = (key: VideoKey) =>
  ["admin", "videos", key] as const;

/**
 * One video's numbers, curves and every marker, for admins: from every page
 * it plays on, or from one page's views when `page` is its path. The pages
 * and markers are the video's whatever the page.
 */
export const adminVideoOptions = (
  key: VideoKey,
  days: AnalyticsWindow = 30,
  page: string | null = null,
) =>
  queryOptions({
    queryKey: [...adminVideosKey(key), days, page],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/videos/${path(key)}?days=${days}${page ? `&path=${encodeURIComponent(page)}` : ""}`,
        videoDetailSchema,
        signal,
      ),
    staleTime: 60_000,
  });
