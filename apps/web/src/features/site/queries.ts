import { notFoundSlug, type SitePage, sitePageSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";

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
