import { type RefObject, useLayoutEffect } from "react";

/**
 * While `shown`, the room `element` takes at the foot of the window, as
 * `variable` on the root, for what else sits there (the support bubble,
 * Feature spotting's bar) to rise above it. Measured as laid out, never
 * through its entrance's transform, and again only when its size changes.
 */
export function useFootRoom(
  element: RefObject<HTMLElement | null>,
  shown: boolean,
  variable: string,
) {
  useLayoutEffect(() => {
    const node = element.current;
    if (!shown || !node) return;
    const { style } = document.documentElement;
    const measure = () => {
      const below = Number.parseFloat(getComputedStyle(node).bottom) || 0;
      style.setProperty(variable, `${Math.ceil(node.offsetHeight + below)}px`);
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(node);
    return () => {
      sizes.disconnect();
      style.removeProperty(variable);
    };
  }, [element, shown, variable]);
}
