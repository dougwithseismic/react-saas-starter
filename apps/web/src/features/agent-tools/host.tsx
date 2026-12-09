/*
 * The page's tools for the browser's agent (WebMCP, provider.tsx), mounted
 * once at the router's root. Only a browser that has WebMCP loads the
 * provider's code, once the page is hydrated.
 */
import { lazy, Suspense, useMemo } from "react";
import { Optional } from "../../components/optional";
import { useHydrated } from "../../lib/ssr";
import { findModelContext } from "./model-context";

const AgentTools = lazy(() =>
  import("./provider").then((module) => ({ default: module.AgentTools })),
);

export function AgentToolsHost() {
  const hydrated = useHydrated();
  const found = useMemo(
    () => (hydrated ? findModelContext() : null),
    [hydrated],
  );
  return found ? (
    <Optional>
      <Suspense fallback={null}>
        <AgentTools />
      </Suspense>
    </Optional>
  ) : null;
}
