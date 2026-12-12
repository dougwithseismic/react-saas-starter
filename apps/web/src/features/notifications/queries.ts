import {
  type NotificationCategory,
  notificationListSchema,
  notificationPreferencesResponseSchema,
  notificationUnreadCountSchema,
} from "@repo/contracts";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../../lib/api";

export const notificationsKey = ["notifications"] as const;

export function notificationsOptions(
  params: {
    limit?: number;
    unreadOnly?: boolean;
    category?: NotificationCategory;
  } = {},
) {
  const search = new URLSearchParams();
  if (params.limit) search.set("limit", String(params.limit));
  if (params.unreadOnly) search.set("unreadOnly", "true");
  if (params.category) search.set("category", params.category);
  const qs = search.toString();
  const path = qs ? `/api/notifications?${qs}` : "/api/notifications";
  return queryOptions({
    queryKey: [
      ...notificationsKey,
      "list",
      params.unreadOnly ?? false,
      params.category ?? "all",
      params.limit ?? 30,
    ] as const,
    queryFn: ({ signal }) => api(path, notificationListSchema, signal),
    retry: false,
  });
}

export const notificationUnreadCountOptions = queryOptions({
  queryKey: [...notificationsKey, "unread-count"] as const,
  queryFn: ({ signal }) =>
    api(
      "/api/notifications/unread-count",
      notificationUnreadCountSchema,
      signal,
    ),
  retry: false,
  staleTime: 15_000,
});

export const notificationPreferencesOptions = queryOptions({
  queryKey: [...notificationsKey, "preferences"] as const,
  queryFn: ({ signal }) =>
    api(
      "/api/notifications/preferences",
      notificationPreferencesResponseSchema,
      signal,
    ),
  retry: false,
});

/**
 * Subscribes to `/api/notifications/stream` over Server-Sent Events while
 * signed in, invalidating notification queries whenever a notification is
 * created or marked read. Safely no-ops offline, in SSR, or when signed out.
 */
export function useNotificationsStream(userId?: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId || typeof EventSource === "undefined") return;
    let closed = false;
    let source: EventSource | null = null;
    try {
      source = new EventSource("/api/notifications/stream", {
        withCredentials: true,
      });
    } catch {
      return;
    }
    const invalidate = () => {
      if (closed) return;
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
    };
    source.addEventListener("notification.created", invalidate);
    source.addEventListener("notification.read", invalidate);
    source.addEventListener("reset", invalidate);
    source.onerror = () => {
      // Quietly ignore transient network/stub errors; EventSource handles backoff.
    };
    return () => {
      closed = true;
      source?.close();
    };
  }, [queryClient, userId]);
}
