/*
 * How many frames Admin → Design runs (PRD 107, part B): every live frame
 * boots the app in an iframe, so the component view's frames, the cards'
 * and the pages' previews all share the same turns. A few load at once,
 * and a capped number stay drawn; one that leaves the screen gives its
 * turn back.
 */
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useState,
} from "react";
import { sessionFromParent } from "../../lib/frame-session";

/** Turns: so many at a time, first come first served. */
export function turns(limit: number) {
  const held = new Set<symbol>();
  const waiting: { key: symbol; start: () => void }[] = [];
  const next = () => {
    while (held.size < limit) {
      const turn = waiting.shift();
      if (!turn) return;
      held.add(turn.key);
      turn.start();
    }
  };
  /** Waits for a turn and calls `start`; the function returned gives it back. */
  return (start: () => void) => {
    const key = Symbol("turn");
    waiting.push({ key, start });
    next();
    return () => {
      const at = waiting.findIndex((turn) => turn.key === key);
      if (at >= 0) waiting.splice(at, 1);
      if (held.delete(key)) next();
    };
  };
}

/** At most four frames load at once. */
export const frameLoads = turns(4);
/**
 * Twenty cards and previews draw live at once; the rest wait, holding their
 * place, until one is scrolled or panned away.
 */
export const frameSlots = turns(20);

/**
 * Spread on every frame's iframe: the frame reads the admin's session from
 * this page instead of asking the server (`lib/frame-session.ts`).
 */
export const lendsSession = { [sessionFromParent]: "" };

/**
 * The box that clips the frames inside it, when that isn't the page: a
 * canvas, or a list that scrolls on its own. Nothing it clips meets the
 * page's edge, so "near the screen" is measured against this box.
 */
export const FrameRoot = createContext<RefObject<Element | null> | null>(null);

/** True while the element is within `margin` px of what can be seen. */
export function useNearScreen(box: RefObject<Element | null>, margin: number) {
  const root = useContext(FrameRoot);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // Refs are set before any effect runs, the root's included.
    const observer = new IntersectionObserver(
      ([entry]) => setNear(Boolean(entry?.isIntersecting)),
      { root: root?.current ?? null, rootMargin: `${margin}px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [box, root, margin]);
  return near;
}
