/*
 * The page behind a drawer or dialog doesn't scroll while it's open.
 * Counted, so with two open at once (the phone menu and search) the page
 * scrolls again only once both have closed, in whatever order.
 */
import { useEffect } from "react";

let locks = 0;
let before = "";

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (locks++ === 0) {
      before = root.style.overflow;
      root.style.overflow = "hidden";
    }
    return () => {
      if (--locks === 0) root.style.overflow = before;
    };
  }, [active]);
}
