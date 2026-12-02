import type { RouterHistory } from "@tanstack/react-router";

// How the visitor reached the page they're on: by a link or the address (a
// new entry), or by Back, Forward or a reload, where the router puts the
// page back where it was. Something that scrolls a page on arrival (a link
// to a card landing again once the fonts load) leaves a restored page alone.

let restored = (() => {
  if (typeof performance === "undefined") return false;
  const [load] = performance.getEntriesByType("navigation") as
    | PerformanceNavigationTiming[]
    | [];
  return load?.type === "back_forward" || load?.type === "reload";
})();

/** Follows the browser router's history; call once, as it's made. */
export function watchArrivals(history: RouterHistory) {
  return history.subscribe(({ action }) => {
    restored = action.type !== "PUSH" && action.type !== "REPLACE";
  });
}

/** Whether this page was reached by Back, Forward or a reload. */
export const arrivedRestored = () => restored;
