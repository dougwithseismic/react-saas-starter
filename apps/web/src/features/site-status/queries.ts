/*
 * Coming soon and maintenance mode (PRD 92) in the browser. The server
 * decides who sees what: the pages API answers a visitor with the coming
 * soon or maintenance page, and an admin with the real one. These read the
 * status for the admin bar and the settings page, and let an admin look at
 * the site as visitors do with `?view=visitor`.
 */
import {
  type PublicSiteStatus,
  publicSiteStatusSchema,
  sitePreviewLinksSchema,
  siteStatusSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { isBrowser, ssrContext } from "../../lib/ssr";

/**
 * Whether this tab shows the site as visitors see it: opened with
 * `?view=visitor`, and kept until the tab reloads without it, so following
 * a link inside the site doesn't drop it.
 */
const visitor =
  isBrowser &&
  new URLSearchParams(window.location.search).get("view") === "visitor";
export const visitorView = () => !ssrContext() && visitor;
/** The query to add to a site request in visitor view. */
export const visitorQuery = () => (visitorView() ? "&view=visitor" : "");
/** The address that shows the site as visitors do. */
export const visitorPath = (path = "/") => `${path}?view=visitor`;

export const siteStatusKey = ["admin", "site", "status"] as const;

/** The status as the admin panel shows it (admins and the read-only demo). */
export const siteStatusOptions = queryOptions({
  queryKey: siteStatusKey,
  queryFn: ({ signal }) =>
    api("/api/admin/site/status", siteStatusSchema, signal),
});

export const sitePreviewLinksPath = "/api/admin/site/preview-links";
export const sitePreviewLinksOptions = queryOptions({
  queryKey: [...siteStatusKey, "preview-links"],
  queryFn: ({ signal }) =>
    api(sitePreviewLinksPath, sitePreviewLinksSchema, signal),
});

/**
 * Whether this visitor sees a system page instead of the site. Never
 * retried, and a failure counts as live: the pages API still answers with
 * the right page.
 */
export const publicSiteStatusOptions = queryOptions({
  queryKey: ["site-status", visitorView()],
  queryFn: async ({ signal }): Promise<PublicSiteStatus> => {
    try {
      return await api(
        `/api/site/status${visitorView() ? "?view=visitor" : ""}`,
        publicSiteStatusSchema,
        signal,
      );
    } catch {
      return { mode: "live", closed: false };
    }
  },
  staleTime: 30_000,
  retry: false,
});

/**
 * The coming soon and maintenance pages ask now and then whether the site
 * is back, and reload onto it when it is. Unlike the check above, a failure
 * stays a failure, so a flaky connection never reloads the page.
 */
export const siteBackOptions = (every: number) =>
  queryOptions({
    queryKey: ["site-status", "back", visitorView()],
    queryFn: ({ signal }) =>
      api(
        `/api/site/status${visitorView() ? "?view=visitor" : ""}`,
        publicSiteStatusSchema,
        signal,
      ),
    refetchInterval: every,
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: false,
  });
