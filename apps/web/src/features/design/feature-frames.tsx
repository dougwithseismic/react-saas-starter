/*
 * What feature components' workshop files wrap a state in (PRD 108, part
 * C1): a table for a row, the site's scope for a public page's piece, a
 * box that holds a panel the app pins to the window, and a query cache of
 * its own, filled from typed fixtures, for a component that reads one.
 * None of them reaches the server.
 */
import { Table, TableBody } from "@repo/ui";
import type { WorkshopFrame } from "@repo/ui/workshop";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import "../site/kit/site.css";

/** A row in a table's body, as the admin lists draw them. */
export const inTable: WorkshopFrame = (children) => (
  <Table>
    <TableBody>{children}</TableBody>
  </Table>
);

/**
 * Inside the site's scope, as a public page draws it: the template's
 * tokens and type (kit/site.css) and the page's container queries.
 */
export const onSite: WorkshopFrame = (children) => (
  <div className="site @container/page w-full">{children}</div>
);

/** On the site with room around it: a button, a label, a form. */
export const onSiteInset: WorkshopFrame = (children) => (
  <div className="site @container/page w-full p-6">{children}</div>
);

/**
 * A box that holds what the app pins to the window below a width (an
 * inspector): a transform makes it the panel's containing block, so the
 * panel stays inside the frame, `height` tall, at the right.
 */
export const pinnedIn =
  (height: number): WorkshopFrame =>
  (children) => (
    <div
      className="flex justify-end overflow-hidden rounded-lg border border-border bg-canvas [transform:translateZ(0)]"
      style={{ height }}
    >
      {children}
    </div>
  );

/** A query's key and the data it holds, typed where it's written. */
export type Seed = readonly [key: readonly unknown[], data: unknown];

/**
 * A query cache of the state's own, filled with `seed`. Nothing in it
 * fetches: a query it wasn't given stays waiting rather than asking the
 * server, and nothing goes stale or retries.
 */
export function SeededQueries({
  seed,
  children,
}: {
  seed: readonly Seed[];
  children: ReactNode;
}) {
  const [client] = useState(() => {
    const queries = new QueryClient({
      defaultOptions: {
        queries: {
          enabled: false,
          staleTime: Number.POSITIVE_INFINITY,
          retry: false,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
        mutations: { retry: false },
      },
    });
    for (const [key, data] of seed) queries.setQueryData(key, data);
    return queries;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
