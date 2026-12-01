/*
 * The public addresses that aren't pages (docs, answers, free tools) while
 * the site is in coming soon or maintenance mode (PRD 92): visitors see the
 * system page there too, at the same address. The server already answers
 * these addresses with the right status code; this keeps the browser's
 * router from drawing the docs page over it.
 */
import { useRouteContext } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { queryClient } from "../../lib/query-client";
import { siteHead } from "../site/head";
import { loadSite, type SiteResult, siteOptions } from "../site/queries";
import { publicSiteStatusOptions } from "./queries";

/**
 * A route's beforeLoad: whether this visitor sees a system page instead of
 * the site here. When they do, it's loaded for this address, and the
 * route's loader steps aside (it checks `context.siteClosed`) and its page
 * draws the system page (`closedOr`).
 */
export async function closedGuard({
  location,
}: {
  location: { pathname: string; searchStr: string };
}): Promise<{ siteClosed: boolean }> {
  const status = await queryClient.ensureQueryData(publicSiteStatusOptions);
  if (!status.closed) return { siteClosed: false };
  await loadSite(location.pathname, location.searchStr);
  return { siteClosed: true };
}

type Lazy = ComponentType & { preload?: () => Promise<void> | undefined };

/** A route's page, or the system page while it shows instead. */
export function closedOr(Page: Lazy, Site: Lazy) {
  function ClosedOr() {
    const closed = useRouteContext({
      strict: false,
      select: (context) =>
        (context as { siteClosed?: boolean }).siteClosed === true,
    });
    return closed ? <Site /> : <Page />;
  }
  // Both load with the route, so neither suspends as it draws.
  ClosedOr.preload = async () => {
    await Promise.all([Page.preload?.(), Site.preload?.()]);
  };
  return ClosedOr;
}

/** Whether the system page is showing at this address. */
function closedData(pathname: string): SiteResult | undefined {
  const status = queryClient.getQueryData(publicSiteStatusOptions.queryKey);
  if (!status?.closed) return undefined;
  return queryClient.getQueryData(siteOptions(pathname).queryKey) ?? undefined;
}

/**
 * The system page's head while it shows at this address instead of the
 * route's page, or undefined: `closedHead(match.pathname) ?? docHead(...)`.
 */
export function closedHead(pathname: string) {
  const data = closedData(pathname);
  return data ? siteHead(data, pathname) : undefined;
}
