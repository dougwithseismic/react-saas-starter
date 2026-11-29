/*
 * Server rendering (PRD 33). The server renders public routes with this app's
 * own router and blocks. While it does, `ssrContext()` returns that request's
 * query client, an in-process fetch for `/api/...`, the site's origin and the
 * layer styles collected so far. In the browser it is always undefined.
 */
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

export type SsrContext = {
  queryClient: QueryClient;
  /** Serves a relative `/api/...` request in-process, without cookies. */
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  /** The public origin, for canonical and share URLs. */
  origin: string;
  /** Layer styles (`lp-<hash>` → CSS) the render used. */
  styles: Map<string, string>;
};

let current: () => SsrContext | undefined = () => undefined;

/** Set by the server entry: how to find the current request's context. */
export function setSsrContextGetter(getter: () => SsrContext | undefined) {
  current = getter;
}

export function ssrContext(): SsrContext | undefined {
  return current();
}

export const isBrowser = typeof window !== "undefined";

/** The site's origin, in the browser or during a server render. */
export function siteOrigin(): string {
  return ssrContext()?.origin ?? (isBrowser ? window.location.origin : "");
}

const subscribe = () => () => {};
/**
 * False on the server and while the browser hydrates its HTML (PRD 50), true
 * from the render after that, and from the start when nothing was hydrated.
 * For output only the browser can draw, which hydration must not see.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
