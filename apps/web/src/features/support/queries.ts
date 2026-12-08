/*
 * The support bubble's remote data (PRD 140): `GET /api/support/me` is the
 * whole state (the site's switches, who they are to support, and their
 * latest conversation), and sending or leaving an email answers with it
 * again, so the cache is simply replaced. Keyed by who's signed in: signing
 * in moves a visitor's conversation to their account on the server, and
 * the new key asks again.
 *
 * This is in the app's entry (host.tsx asks `me`), so it holds `me` alone;
 * what the panel and the app's Support page send and ask is in
 * chat-queries.ts.
 */
import { supportMeSchema } from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const supportKey = ["support"] as const;
export const supportMeKey = (userId: string | null) =>
  [...supportKey, "me", userId ?? "visitor"] as const;

export const supportMeOptions = (userId: string | null) =>
  queryOptions({
    queryKey: supportMeKey(userId),
    queryFn: ({ signal }) => api("/api/support/me", supportMeSchema, signal),
    // Live events and the polling fallback keep it current.
    staleTime: 30_000,
  });

/**
 * Whether Chat in the app is on, for the app's Support link (the sidebar,
 * ⌘K): asked as the bubble asks, so they share one request.
 */
export function useAppChat(userId: string | null | undefined) {
  const me = useQuery({
    ...supportMeOptions(userId ?? null),
    enabled: !!userId,
    select: (data) => data.widget.appChat,
  });
  return me.data === true;
}
