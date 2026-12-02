/*
 * The in-place overlays for an address the site's own pages don't answer
 * (PRD 106), apart from what draws them (in-place-at.tsx), so a route's
 * loader can fetch them without loading the site's blocks.
 */
import { siteInPlaceSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";

export const inPlaceAtOptions = (path: string, language?: string | null) =>
  queryOptions({
    queryKey: ["site", "in-place", path, language ?? null],
    queryFn: ({ signal }) =>
      api(
        `/api/site/in-place?path=${encodeURIComponent(path)}${
          language ? `&language=${encodeURIComponent(language)}` : ""
        }`,
        siteInPlaceSchema,
        signal,
      ),
    staleTime: 60_000,
  });

/** For a loader: never blocks the page, which reads well without them. */
export const ensureInPlaceAt = (path: string, language?: string | null) =>
  queryClient
    .ensureQueryData(inPlaceAtOptions(path, language))
    .catch(() => null);
