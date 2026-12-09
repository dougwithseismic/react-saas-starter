/*
 * The community's live updates (live.tsx), mounted once at the router's
 * root. Only someone signed in can have any, so a visitor's page never
 * loads their code.
 */
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Optional } from "../../components/optional";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";

const LiveUpdates = lazy(() =>
  import("./live").then((module) => ({ default: module.LiveUpdates })),
);

export function LiveUpdatesHost() {
  // Only in the browser: the server render doesn't know who's reading.
  const hydrated = useHydrated();
  const session = useQuery({ ...sessionOptions, enabled: hydrated });
  return hydrated && session.data?.user ? (
    <Optional>
      <Suspense fallback={null}>
        <LiveUpdates />
      </Suspense>
    </Optional>
  ) : null;
}
