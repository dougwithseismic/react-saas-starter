/*
 * How many previews Admin → Design draws at once (PRD 107, part B). A
 * frame boots the app in an iframe and a page's draft draws in the page
 * itself; either costs the main thread, so the component view's frames,
 * the cards' and the pages' previews all share the same turns.
 *
 * - Four load at once, frames that can be seen first.
 * - Every frame that can be seen draws. Frames only near the screen draw
 *   ahead of it while fewer than twenty are drawn, and give their place up
 *   to one that comes into sight. One that leaves the screen lets go.
 * - A frame that hasn't drawn after twenty seconds stops loading and says so.
 * - Frames draw in the top window only: a screen drawn inside a frame (Admin
 *   → Pages among the app screens) shows its previews' placeholders, so
 *   frames never nest and each window's turns are the only ones.
 */
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { sessionFromParent } from "../../lib/frame-session";

/*
 * Motion. While a canvas pans or zooms, nothing new starts to draw and
 * nothing drawn is let go: booting a frame, tearing one down or drawing a
 * page takes the main thread the canvas moves on. Each new view says the
 * canvas moved (`markMoving`); a canvas still for `settleAfter` ms is still,
 * and whatever waited goes ahead.
 */
export const settleAfter = 180;
let movingUntil = 0;
let settling = false;
const stillListeners = new Set<() => void>();

function checkStill() {
  const left = movingUntil - performance.now();
  if (left > 0) {
    setTimeout(checkStill, left);
    return;
  }
  settling = false;
  for (const listener of [...stillListeners]) listener();
}

/** A canvas's view changed: it's moving until it has been still a moment. */
export function markMoving() {
  movingUntil = performance.now() + settleAfter;
  if (settling) return;
  settling = true;
  setTimeout(checkStill, settleAfter);
}

/** Whether a canvas is moving now. */
export function isMoving() {
  return performance.now() < movingUntil;
}

/** Calls `listener` each time the canvas comes to rest; the function returned stops it. */
export function onStill(listener: () => void) {
  stillListeners.add(listener);
  return () => {
    stillListeners.delete(listener);
  };
}

/** Calls `apply` now if the canvas is still, else once it comes to rest; the function returned cancels it. */
export function whenStill(apply: () => void) {
  if (!isMoving()) {
    apply();
    return () => {};
  }
  const stop = onStill(() => {
    stop();
    apply();
  });
  return stop;
}

/**
 * Turns: so many at a time, first come first served, except that one whose
 * `seen` says it can be seen goes ahead of those that can't. While `paused`
 * says so, none starts; `resume` calls back when they may again.
 */
export function turns(
  limit: number,
  wait?: { paused: () => boolean; resume: (go: () => void) => unknown },
) {
  const held = new Set<symbol>();
  const waiting: { key: symbol; start: () => void; seen: () => boolean }[] = [];
  const next = () => {
    if (wait?.paused()) return;
    while (held.size < limit && waiting.length > 0) {
      const at = Math.max(
        0,
        waiting.findIndex((turn) => turn.seen()),
      );
      const [turn] = waiting.splice(at, 1);
      if (!turn) return;
      held.add(turn.key);
      turn.start();
    }
  };
  wait?.resume(next);
  /** Waits for a turn and calls `start`; the function returned gives it back. */
  return (start: () => void, seen: () => boolean = () => false) => {
    const key = Symbol("turn");
    waiting.push({ key, start, seen });
    next();
    return () => {
      const at = waiting.findIndex((turn) => turn.key === key);
      if (at >= 0) waiting.splice(at, 1);
      if (held.delete(key)) next();
    };
  };
}

/**
 * Places to draw in. Every frame that can be seen has one; frames only near
 * the screen take what's left of `limit`, first come first served. When a
 * frame comes into sight and more than `limit` are drawn, the frames only
 * near the screen give their places up, the first to ask first, and wait.
 */
export function places(limit: number) {
  type Claim = { seen: boolean; held: boolean; tell: (held: boolean) => void };
  const claims: Claim[] = [];
  const give = (claim: Claim, held: boolean) => {
    claim.held = held;
    claim.tell(held);
  };
  const settle = () => {
    for (const claim of claims)
      if (claim.seen && !claim.held) give(claim, true);
    let drawn = claims.filter((claim) => claim.held).length;
    for (const claim of claims) {
      if (drawn <= limit) break;
      if (claim.held && !claim.seen) {
        give(claim, false);
        drawn -= 1;
      }
    }
    for (const claim of claims) {
      if (drawn >= limit) break;
      if (!claim.held) {
        give(claim, true);
        drawn += 1;
      }
    }
  };
  /** Asks for a place; `tell` hears whether it has one, now and whenever that changes. */
  return (seen: boolean, tell: (held: boolean) => void) => {
    const claim: Claim = { seen, held: false, tell };
    claims.push(claim);
    settle();
    return {
      /** The frame came into sight, or left it but is still near. */
      see(now: boolean) {
        if (claim.seen === now) return;
        claim.seen = now;
        settle();
      },
      /** Gives the place back, or stops waiting for one. */
      release() {
        const at = claims.indexOf(claim);
        if (at < 0) return;
        claims.splice(at, 1);
        if (claim.held) settle();
      },
    };
  };
}

/** At most four frames load at once, none while a canvas moves. */
export const frameLoads = turns(4, { paused: isMoving, resume: onStill });
/** Twenty frames draw at once, and every frame that can be seen. */
export const framePlaces = places(20);
/** How long a frame may load before it stops and says it couldn't draw. */
export const tooLong = 20_000;
export const tooLongMessage = "It took too long to draw.";

/**
 * True in the top window. Elsewhere (an app screen drawn in a frame) no
 * frame draws: see the top of this file.
 */
export function isTopWindow(win: Window | null | undefined) {
  if (!win) return false;
  try {
    return win.self === win.top;
  } catch {
    return false;
  }
}

/**
 * Spread on every frame's iframe: the frame reads the admin's session from
 * this page instead of asking the server (`lib/frame-session.ts`).
 */
export const lendsSession = { [sessionFromParent]: "" };

/**
 * The box that clips the frames inside it, when that isn't the page: a
 * canvas, or a list that scrolls on its own. Nothing it clips meets the
 * page's edge, so what can be seen is measured against this box.
 */
export const FrameRoot = createContext<RefObject<Element | null> | null>(null);

/** The element's width as it changes, for the scale frames draw at; 0 until measured. */
export function useRoom(box: RefObject<Element | null>) {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom(item?.contentRect.width ?? 0),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return room;
}

/**
 * Where the element is: `seen` while any of it can be seen, `near` while
 * it's within `margin` px of that. Neither, ever, outside the top window.
 * One that leaves while a canvas moves is still where it was until the
 * canvas comes to rest: what it draws is let go then, not mid-pan.
 */
export function useOnScreen(box: RefObject<Element | null>, margin: number) {
  const root = useContext(FrameRoot);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element || !isTopWindow(element.ownerDocument.defaultView)) return;
    // Refs are set before any effect runs, the root's included.
    const within = root?.current ?? null;
    const follow = (set: (now: boolean) => void) => {
      let waiting = () => {};
      return {
        hear: ([entry]: IntersectionObserverEntry[]) => {
          waiting();
          if (entry?.isIntersecting) set(true);
          else waiting = whenStill(() => set(false));
        },
        stop: () => waiting(),
      };
    };
    const nearNow = follow(setNear);
    const seenNow = follow(setSeen);
    const nearby = new IntersectionObserver(nearNow.hear, {
      root: within,
      rootMargin: `${margin}px`,
    });
    const inSight = new IntersectionObserver(seenNow.hear, { root: within });
    nearby.observe(element);
    inSight.observe(element);
    return () => {
      nearby.disconnect();
      inSight.disconnect();
      nearNow.stop();
      seenNow.stop();
    };
  }, [box, root, margin]);
  return { near: near || seen, seen };
}

/**
 * Whether a frame may draw: it asks for one of `framePlaces` while
 * `wanted`, as one that can be `seen` or one only near the screen, and
 * keeps its place in the queue as that changes.
 */
export function useFramePlace(wanted: boolean, seen: boolean) {
  const [held, setHeld] = useState(false);
  const claim = useRef<ReturnType<typeof framePlaces> | null>(null);
  const seenNow = useRef(seen);
  seenNow.current = seen;
  useEffect(() => {
    if (!wanted) return;
    const asked = framePlaces(seenNow.current, setHeld);
    claim.current = asked;
    return () => {
      asked.release();
      claim.current = null;
      setHeld(false);
    };
  }, [wanted]);
  useEffect(() => {
    claim.current?.see(seen);
  }, [seen]);
  return wanted && held;
}
