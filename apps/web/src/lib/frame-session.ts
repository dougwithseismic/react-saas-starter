/*
 * Admin → Design draws pages and components in frames on the app's own
 * origin, each a whole copy of the app (PRD 107, part B; PRD 108), and so
 * does the site's /ui-kit page (part C2). Booting, a copy asks the server
 * for the session a few times; a grid of them spends the auth rate limit
 * the page itself shares, and then the page's own session check fails. So
 * the page lends its frames the session it holds, or that there's none (a
 * visitor's): it publishes a reader, and a frame whose element carries
 * `sessionFromParent` reads it instead of asking the server.
 */

const reader = "__starterSession";

/** The attribute that marks a frame as taking its page's session. */
export const sessionFromParent = "data-session-from-parent";

/** Whether this window is a frame its page marked. */
export const framedSession =
  typeof window !== "undefined" &&
  (() => {
    try {
      // null, not a throw, when the page around it is on another origin.
      return Boolean(window.frameElement?.hasAttribute(sessionFromParent));
    } catch {
      return false;
    }
  })();

/** In the page: what its frames read. */
export function lendSession(read: () => unknown) {
  if (typeof window === "undefined") return;
  (window as unknown as Record<string, unknown>)[reader] = read;
}

/**
 * In a marked frame: the page's session, copied into this window (a Date
 * from another window fails `instanceof Date` here), null when the page
 * knows there's none, or undefined when it doesn't know yet.
 */
export function borrowedSession(): unknown {
  if (!framedSession) return undefined;
  try {
    const read = (window.parent as unknown as Record<string, unknown>)[reader];
    const session = typeof read === "function" ? read() : undefined;
    return session === undefined ? undefined : structuredClone(session);
  } catch {
    return undefined;
  }
}
