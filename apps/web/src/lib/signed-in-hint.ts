/*
 * Whether someone is signed in on this browser, as a hint for the first
 * paint. The site's pages are rendered on the server without cookies and
 * shared by every visitor, so their HTML can't say who is reading. The
 * header draws both of its buttons (the visitor's, and "Your account"),
 * and `<html data-signed-in>` picks which shows (blocks/nav.css):
 *
 * - index.html's inline script sets it before anything paints, from this
 *   hint in localStorage;
 * - the server sets it itself on a page it rendered for a signed-in
 *   visitor (`signedInAttribute`, a members-only page);
 * - and each time the session is read in the browser it's set to match,
 *   so a stale hint (signed out in another browser, an expired session)
 *   is corrected.
 *
 * It's a boolean and nothing else: no name, no id. It grants nothing; the
 * server still checks the session for every protected request. A frame in
 * Admin → Design draws the site as a visitor sees it, so it's left alone
 * there.
 */
import { signedInAttribute, signedInHintKey } from "@repo/contracts";

/** Keeps the hint and `<html data-signed-in>` in step with the session. */
export function noteSignedIn(signedIn: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.toggleAttribute(signedInAttribute, signedIn);
  try {
    if (signedIn) localStorage.setItem(signedInHintKey, "1");
    else localStorage.removeItem(signedInHintKey);
  } catch {
    // Storage is off (private mode, blocked): the session read still sets
    // the attribute, after the page hydrates.
  }
}
