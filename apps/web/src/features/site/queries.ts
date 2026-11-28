import { notFoundSlug, type SitePage, sitePageSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { ssrContext } from "../../lib/ssr";
import {
  assignOptions,
  experimentIdsFor,
  previewFromSearch,
} from "../experiments/runtime";

export type SiteResult = (SitePage & { missing: boolean }) | null;

async function fetchSite(path: string, signal?: AbortSignal) {
  const url = (address: string) =>
    `/api/pages?path=${encodeURIComponent(address)}`;
  try {
    return {
      ...(await api(url(path), sitePageSchema, signal)),
      missing: false,
    };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  try {
    const fallback = await api(url(`/${notFoundSlug}`), sitePageSchema, signal);
    return { ...fallback, missing: true };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export const siteOptions = (path: string) =>
  queryOptions<SiteResult>({
    queryKey: ["site-page", path],
    queryFn: ({ signal }) => fetchSite(path, signal),
    staleTime: 60_000,
  });

/**
 * Loads the page, then the visitor's variants for any experiment running on
 * it, so the page renders once, already in its variant. If assignment fails
 * the visitor sees the control. A preload (hovering a link) fetches only the
 * page: assigning would count a visitor who never opened it.
 */
export async function loadSite(
  pathname: string,
  search: string,
  preload = false,
) {
  const data = await queryClient.ensureQueryData(siteOptions(pathname));
  const ids = experimentIdsFor(data?.experiments ?? [], search);
  // A server render shows the control: bots get it, and the browser swaps in
  // the visitor's arm before showing the test (see SplitTest).
  if (ids.length > 0 && !preload && !ssrContext())
    await queryClient
      .ensureQueryData(assignOptions(ids, previewFromSearch(search)))
      .catch(() => undefined);
  return data;
}
