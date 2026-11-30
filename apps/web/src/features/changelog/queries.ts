// The public changelog (CHANGELOG.md, served at /api/changelog) and the "New"
// marker: a visitor who hasn't opened the changelog since its latest day sees
// one, for a month after that day.
import { changelogSchema, latestChangelogDate } from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../../lib/api";
import { useHydrated } from "../../lib/ssr";
import { useUiStore } from "../../stores/ui-store";

export const changelogOptions = queryOptions({
  queryKey: ["changelog"],
  queryFn: ({ signal }) => api("/api/changelog", changelogSchema, signal),
  staleTime: 5 * 60_000,
  retry: false,
});

/** How long after its latest day the changelog counts as news. */
const freshDays = 30;

export function isChangelogNews(
  latest: string | null,
  seen: string | null,
  today = new Date(),
) {
  if (!latest) return false;
  const since = new Date(today.getTime() - freshDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return latest >= since && (!seen || latest > seen);
}

/**
 * Whether to show the "New" marker next to links to the changelog. Only
 * once the page has hydrated: what this browser has seen is stored in it,
 * and the server render (which may hold the changelog) can't know.
 */
export function useChangelogNews() {
  const hydrated = useHydrated();
  const seen = useUiStore((state) => state.changelogSeen);
  const { data } = useQuery(changelogOptions);
  return (
    hydrated && isChangelogNews(data ? latestChangelogDate(data) : null, seen)
  );
}

/** Opening the changelog clears the marker until the next day's entries. */
export function useMarkChangelogSeen(latest: string | null) {
  const markSeen = useUiStore((state) => state.markChangelogSeen);
  useEffect(() => {
    if (latest) markSeen(latest);
  }, [latest, markSeen]);
}
