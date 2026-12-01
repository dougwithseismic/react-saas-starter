/*
 * A paywall counts as shown once per page view (PRD 94): several locks
 * showing the same paywall, or one drawn again (the page refetched, a
 * block remounted), send one paywall_shown. Leaving the page starts
 * afresh, so coming back is a new view.
 */
let shown = new Set<string>();

/** True the first time a paywall shows on this page view. */
export function firstShowing(paywall: string) {
  if (shown.has(paywall)) return false;
  shown.add(paywall);
  return true;
}

/** A new page view: the router calls this when the address's path changes. */
export function forgetShown() {
  shown = new Set();
}
