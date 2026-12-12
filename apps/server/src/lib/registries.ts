/*
 * Small composable registries used by the HTTP app wiring (apps/server/src/app.ts).
 *
 * Adding a new module's cache clearer, upload body-limit bypass, cross-origin
 * media header path, or admin draft preview opener becomes a one-line registry
 * entry instead of editing scattered boolean chains and clear functions.
 */

/** Collects cache-clearing callbacks so one `clearAll()` invalidates them all. */
export function createCacheRegistry(initial: ReadonlyArray<() => void> = []) {
  const clearers: Array<() => void> = [...initial];
  return {
    register(...fns: Array<() => void>) {
      clearers.push(...fns);
    },
    clearAll() {
      for (const clear of clearers) clear();
    },
    size: () => clearers.length,
  };
}

export type CacheRegistry = ReturnType<typeof createCacheRegistry>;

export type RequestMatcher = (method: string, path: string) => boolean;
export type PathMatcher = (path: string) => boolean;

/** True when any registered `(method, path)` matcher accepts the request. */
export function matchAnyRequest(
  matchers: readonly RequestMatcher[],
): RequestMatcher {
  return (method, path) => matchers.some((match) => match(method, path));
}

/** True when any registered `path` matcher accepts the path. */
export function matchAnyPath(matchers: readonly PathMatcher[]): PathMatcher {
  return (path) => matchers.some((match) => match(path));
}

/** Short-circuiting async predicate over an ordered list of checks. */
export function anyAsync<Args extends unknown[]>(
  checks: ReadonlyArray<(...args: Args) => Promise<boolean>>,
): (...args: Args) => Promise<boolean> {
  return async (...args) => {
    for (const check of checks) {
      if (await check(...args)) return true;
    }
    return false;
  };
}
