/*
 * Where the support bubble shows (PRD 140): on the site's public pages
 * while Chat on the site is on, and on the app shell's pages for someone
 * signed in while Chat in the app is on. Never in the admin, the page
 * editor, a preview, the sign-in and sign-up screens (they aren't site
 * pages or in the app shell), checkout, or inside a frame (Admin → Design's
 * live renders, the demo's editor frames, anyone embedding the site).
 *
 * Part B1: Which pages narrows the site bubble to some paths (or all but
 * some), read from the page's own data so a page without it never loads
 * the bubble's code. The app bubble follows Chat in the app alone, and the
 * app's own Support page (`supportPagePath`) has no bubble: it is the chat.
 * Its route says so (`staticData.supportChat`), and so does any under it.
 */
import {
  isSitePath,
  overlayPreviewParam,
  type SupportPages,
  type SupportPlacement,
  type SupportSurface,
  supportPathShows,
} from "@repo/contracts";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import type { SiteResult } from "../site/queries";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** This page is the support chat itself: no bubble on it. */
    supportChat?: boolean;
  }
}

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
  chatPage = false,
  signedIn,
  framed,
}: {
  pathname: string;
  /** The address's query, as in `location.search`. */
  search: string;
  inAppShell: boolean;
  /** A route that is the chat itself (`staticData.supportChat`). */
  chatPage?: boolean;
  signedIn: boolean;
  framed: boolean;
}): SupportSurface | null {
  if (framed || chatPage) return null;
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

type SitePlacement = Pick<SupportPlacement, "siteChat"> & {
  /** Absent from a server before part B1: every page. */
  pages?: SupportPages;
};
const everywhere: SitePlacement = { siteChat: true };

/** Whether the site bubble shows on this path, by the site's settings. */
export function siteShows(placement: SitePlacement, pathname: string) {
  return (
    placement.siteChat &&
    (!placement.pages || supportPathShows(placement.pages, pathname))
  );
}

/**
 * Chat on the site and Which pages, from the page's own data (every public
 * page carries them), or undefined while the page that would say is still
 * loading. A page that doesn't load the site's data at all counts as one
 * with the bubble on every page. The same object while it's unchanged.
 */
export function useSitePlacement(): SitePlacement | undefined {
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
    let latest: { at: number; placement: SitePlacement } | null = null;
    for (const query of client
      .getQueryCache()
      .findAll({ queryKey: ["site-page"] })) {
      const data = query.state.data as SiteResult | undefined;
      if (data?.site) {
        if (!latest || query.state.dataUpdatedAt > latest.at)
          latest = {
            at: query.state.dataUpdatedAt,
            // The cached object itself, so the snapshot stays the same.
            placement: data.site.support ?? everywhere,
          };
      } else if (query.state.status === "pending") waiting = true;
    }
    if (latest) return latest.placement;
    return waiting ? undefined : everywhere;
  }, [client]);
  return useSyncExternalStore(subscribe, read, () => undefined);
}
