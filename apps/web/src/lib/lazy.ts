/*
 * Resilient lazy-loading helpers (PRD 161).
 *
 * Optional ambient hosts (the PWA install prompt, demo tour, support bubble)
 * load on demand after the page has already rendered. If a deploy replaced
 * their chunk hash or the browser aborted the fetch, React.lazy would
 * otherwise cache the rejected promise and crash the entire page into the
 * root error screen. `lazyOptional` degrades chunk-load failures to a no-op
 * component so the host page stays completely intact.
 */
import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import { isChunkLoadError } from "./stale-build";

type ModuleWithDefault<P extends object> = { default: ComponentType<P> };

const Empty = () => null;

/**
 * Lazy-loads an optional ambient UI component, degrading cleanly to `null` if
 * its dynamic chunk fails to fetch (e.g. deploy skew or aborted load).
 */
export function lazyOptional<P extends object>(
  loader: () => Promise<ModuleWithDefault<P>>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    loader().catch((error: unknown) => {
      if (isChunkLoadError(error))
        return { default: Empty as ComponentType<P> };
      throw error;
    }),
  );
}
