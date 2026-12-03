/*
 * The in-place overlays for an address the site's own pages don't answer
 * (PRD 106), apart from what draws them (in-place-at.tsx), so a route's
 * loader can fetch them without loading the site's blocks.
 */
import { siteInPlaceSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { formIdsIn, publicFormOptions } from "../../forms/api";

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

/**
 * For a loader: they and their forms, so the server's HTML holds them
 * whole and nothing jumps as the page hydrates. A failure never blocks the
 * page, which reads well without them.
 */
export async function ensureInPlaceAt(path: string, language?: string | null) {
  const placed = await queryClient
    .ensureQueryData(inPlaceAtOptions(path, language))
    .catch(() => null);
  await Promise.all(
    (placed?.inPlace ?? [])
      .flatMap((overlay) => formIdsIn(overlay.content))
      .map((id) =>
        queryClient
          .ensureQueryData(publicFormOptions(id))
          .catch(() => undefined),
      ),
  );
  return placed;
}
