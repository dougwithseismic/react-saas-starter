/*
 * Where the support bubble shows (PRD 140): on the site's public pages
 * while Chat on the site is on, and on the app shell's pages for someone
 * signed in while Chat in the app is on. Never in the admin, the page
 * editor, a preview, the sign-in and sign-up screens (they aren't site
 * pages or in the app shell), checkout, or inside a frame (Admin → Design's
 * live renders, the demo's editor frames, anyone embedding the site).
 */
import {
  isSitePath,
  overlayPreviewParam,
  type SupportSurface,
} from "@repo/contracts";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import type { SiteResult } from "../site/queries";

/** The router's id for the app shell's layout (router.tsx, `protected`). */
export const appShellRouteId = "/protected";

export function inFrame() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Where this address would show the bubble, before the site's switches. */
export function supportSurface({
  pathname,
  search,
  inAppShell,
  signedIn,
  framed,
}: {
  pathname: string;
  /** The address's query, as in `location.search`. */
  search: string;
  inAppShell: boolean;
  signedIn: boolean;
  framed: boolean;
}): SupportSurface | null {
  if (framed) return null;
  if (inAppShell) return signedIn ? "app" : null;
  if (!isSitePath(pathname)) return null;
  const params = new URLSearchParams(search);
  // An admin's preview of a split test's variant or of an overlay's draft.
  if (
    (params.has("experiment") && params.has("variant")) ||
    params.has(overlayPreviewParam)
  )
    return null;
  return "site";
}

/**
 * Chat on the site, from the page's own data (every public page carries
 * the site's switches): true or false, or undefined while the page that
 * would say is still loading. A page that doesn't load the site's data
 * at all counts it as on.
 */
export function useSiteChat(): boolean | undefined {
  const client = useQueryClient();
  const subscribe = useCallback(
    // Deferred, as TanStack's own hooks do: the cache tells its listeners
    // at once, even when a query is created while another component is
    // rendering, and React refuses an update to this one then.
    (change: () => void) =>
      client.getQueryCache().subscribe(notifyManager.batchCalls(change)),
    [client],
  );
  const read = useCallback(() => {
    let waiting = false;
    let latest: { at: number; on: boolean } | null = null;
    for (const query of client
      .getQueryCache()
      .findAll({ queryKey: ["site-page"] })) {
      const data = query.state.data as SiteResult | undefined;
      if (data?.site) {
        if (!latest || query.state.dataUpdatedAt > latest.at)
          latest = {
            at: query.state.dataUpdatedAt,
            on: data.site.support?.siteChat ?? true,
          };
      } else if (query.state.status === "pending") waiting = true;
    }
    if (latest) return latest.on;
    return waiting ? undefined : true;
  }, [client]);
  return useSyncExternalStore(subscribe, read, () => undefined);
}
