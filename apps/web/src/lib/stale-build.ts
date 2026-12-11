/**
 * A tab opened before a deploy keeps running the old build. Two things then
 * break: a code-split file it asks for is gone (the new build replaced it),
 * or the API answers in a shape the old code doesn't know yet (a new kind of
 * overlay, say). Either way the fix is the same: load the page again, onto
 * the new build.
 */

/** The API answered in a shape this build can't read. */
export class ResponseShapeError extends Error {
  constructor(public path: string) {
    super("This page has changed since it was opened.");
    this.name = "ResponseShapeError";
  }
}

const chunkLoadPatterns = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /loading (?:css )?chunk [\w-]+ failed/i,
  /unable to preload css/i,
];

/**
 * Whether `error` came from a code-split module failing to load (most often a
 * tab opened before a deploy asking for an asset hash the new build replaced,
 * or a browser cancelling a lazy chunk request during navigation).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  if (candidate.name === "ChunkLoadError") return true;
  if (
    typeof candidate.message === "string" &&
    chunkLoadPatterns.some((pattern) =>
      pattern.test(candidate.message as string),
    )
  )
    return true;
  return candidate.cause ? isChunkLoadError(candidate.cause) : false;
}

/** Whether `error` indicates this tab is running a stale frontend build. */
export function isStaleBuildError(error: unknown): boolean {
  return error instanceof ResponseShapeError || isChunkLoadError(error);
}

const key = "stale-build-reload";

/**
 * Reloads the page once, onto the new build. Returns false, and does
 * nothing, when it already reloaded in the last ten seconds, so a file
 * that is really missing or an answer that really is wrong can't reload in
 * a loop.
 */
export function reloadOntoNewBuild() {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 10_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // Storage is blocked: reloading without the guard could loop.
    return false;
  }
  window.location.reload();
  return true;
}
