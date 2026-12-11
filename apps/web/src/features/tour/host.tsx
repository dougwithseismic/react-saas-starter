import { opensAdmin } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Suspense } from "react";
import { Optional } from "../../components/optional";
import { lazyOptional } from "../../lib/lazy";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { parseTourParam } from "./steps";

const Tour = lazyOptional(() =>
  import("./tour").then(({ Tour }) => ({ default: Tour })),
);

/**
 * Shows the demo tour (PRD 56) while the URL has `?tour=`, to anyone who can
 * open the admin panel. The tour itself loads only when it's asked for.
 */
export function TourHost() {
  const hydrated = useHydrated();
  // The step and the screen come from the same location: matches update
  // after a navigation's location does, and the two must never disagree.
  const param = useRouterState({
    select: (state) =>
      parseTourParam((state.location.search as { tour?: unknown }).tour),
  });
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const session = useQuery(sessionOptions);
  if (!hydrated || !param || !opensAdmin(session.data?.user.role)) return null;
  return (
    <Optional>
      <Suspense fallback={null}>
        <Tour param={param} pathname={pathname} />
      </Suspense>
    </Optional>
  );
}
