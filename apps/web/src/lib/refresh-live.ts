/*
 * Reading again what the real-time stream (realtime.ts) says changed, or
 * may have missed: on its `ready` and `reset`, and on a change event.
 *
 * Marking a query old (`invalidateQueries`) restarts a read under way once
 * the query has data, but a first read under way is only waited for. That
 * read may have been answered before the change, or before the stream
 * opened, and nothing would read it again. `refreshLive` starts those
 * again (they're still loading, so nothing shown is lost) and marks the
 * rest old: read again at once where they're on screen, and when they
 * next are where they aren't.
 */
import type { Query, QueryClient, QueryFilters } from "@tanstack/react-query";

/** Still on its first read, and reading now. */
const firstUnderWay = (query: Query) =>
  query.state.data === undefined && query.state.fetchStatus === "fetching";

export function refreshLive(client: QueryClient, filters: QueryFilters) {
  const { predicate } = filters;
  return Promise.all([
    client.resetQueries({
      ...filters,
      predicate: (query) =>
        firstUnderWay(query) && (predicate ? predicate(query) : true),
    }),
    client.invalidateQueries(filters),
  ]).then(() => undefined);
}
