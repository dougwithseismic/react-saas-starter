/*
 * Free reads (PRD 94, part B) are used by visits, not by passing over a
 * link. The router preloads a link's page on hover, focus or touch
 * (`defaultPreload: "intent"`), and a page that borrows another's header
 * and footer fetches that page too: both ask with `?preload=1`, which the
 * server answers without the meter, sealed as for anyone it doesn't count.
 */
import { meterPreloadParam } from "@repo/contracts";
import type { QueryKey } from "@tanstack/react-query";
import { queryClient } from "../../lib/query-client";

/** An API address that doesn't ask the meter. */
export const uncountedAddress = (address: string) =>
  `${address}${address.includes("?") ? "&" : "?"}${meterPreloadParam}=1`;

/** Whether a page's tree has a sealed lock a free read could open. */
export function hasMeteredSeal(content: unknown) {
  if (!content || typeof content !== "object") return false;
  return Object.values(content as Record<string, unknown>).some((node) => {
    const { type, props } = (node ?? {}) as {
      type?: { resolvedName?: string };
      props?: { sealed?: unknown; meter?: unknown };
    };
    return (
      type?.resolvedName === "Locked" &&
      props?.sealed === true &&
      props.meter === true
    );
  });
}

/**
 * A hover's preload: what's cached, or a copy fetched without the meter.
 * One that came back sealed for a lock a free read could open isn't kept,
 * so the visit itself asks the meter and opens it at once.
 */
export async function preloadUncounted<T>({
  queryKey,
  fetch,
  uncounted,
  staleTime,
}: {
  queryKey: QueryKey;
  fetch: (signal: AbortSignal) => Promise<T>;
  uncounted: (data: T) => boolean;
  staleTime: number;
}): Promise<T> {
  const cached = queryClient.getQueryData<T>(queryKey);
  if (cached !== undefined) return cached;
  const data = await queryClient.fetchQuery({
    queryKey,
    queryFn: ({ signal }) => fetch(signal),
    staleTime,
  });
  const query = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (uncounted(data) && !query?.getObserversCount())
    queryClient.removeQueries({ queryKey, exact: true });
  return data;
}
