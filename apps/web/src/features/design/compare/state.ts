import type { ComparePageSide } from "@repo/contracts";
import {
  type CompareMode,
  type CompareSearch,
  type CompareState,
  compareWidthRange,
  compareWidths,
} from "./search";

/*
 * Compare's arithmetic, kept apart from React so it can be tested alone:
 * what an address shows once its gaps are filled, which width a shortcut
 * moves to, where the frames sit on the stage, where the slider is and how
 * two frames scroll together without echoing each other.
 */

/** What the view shows: the address with every gap filled. */
export type CompareView = {
  page: string | undefined;
  before: ComparePageSide;
  after: ComparePageSide;
  mode: CompareMode;
  width: number;
  state: CompareState;
  split: number;
  opacity: number;
  diff: boolean;
};

/**
 * Fills an address's gaps. A phone opens on the slider at a phone's width,
 * since two frames side by side don't fit in 390px; anything wider opens
 * side by side at a desktop's. With no sides named, live is before and the
 * draft after: what the next publish would change.
 */
export function resolveCompare(
  search: CompareSearch,
  { phone }: { phone: boolean },
): CompareView {
  return {
    page: search.page,
    before: search.before ?? "live",
    after: search.after ?? "draft",
    mode: search.mode ?? (phone ? "slider" : "side"),
    width: search.width ?? (phone ? 390 : 1280),
    state: search.state ?? "light",
    split: search.split ?? 50,
    opacity: search.opacity ?? 50,
    diff: search.diff ?? false,
  };
}

/**
 * The next preset width up (`1`) or down (`-1`). From a custom width it
 * goes to the nearest preset that way; at either end it stays.
 */
export function stepWidth(width: number, direction: 1 | -1): number {
  if (direction === 1)
    return compareWidths.find((preset) => preset > width) ?? width;
  return [...compareWidths].reverse().find((preset) => preset < width) ?? width;
}

export function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return compareWidths[2];
  return Math.round(
    Math.min(compareWidthRange.max, Math.max(compareWidthRange.min, width)),
  );
}

/* Shortcuts ------------------------------------------------------------- */

/** What a key asks of the view, or null when it isn't a compare shortcut. */
type CompareShortcut =
  | { mode: CompareMode }
  | { step: 1 | -1 }
  | { difference: true };

export function shortcutFor(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}): CompareShortcut | null {
  // `[` and `]` need AltGr or Option on many European keyboards, so a key
  // that already reads as a bracket counts with them held.
  const bracket = event.key === "[" || event.key === "]";
  if (event.metaKey || (!bracket && (event.ctrlKey || event.altKey)))
    return null;
  switch (event.key) {
    case "1":
      return { mode: "side" };
    case "2":
      return { mode: "slider" };
    case "3":
      return { mode: "overlay" };
    case "[":
      return { step: -1 };
    case "]":
      return { step: 1 };
    case "d":
    case "D":
      return { difference: true };
    default:
      return null;
  }
}

/**
 * Whether a key press belongs to a field, so typing a custom width or a
 * version's name never switches modes. A range takes only arrows, so the
 * opacity slider keeps the shortcuts.
 */
export function typingIn(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function")
    return false;
  const element = target as HTMLElement;
  if (element.isContentEditable) return true;
  return Boolean(
    element.closest(
      'input:not([type="range"]), textarea, select, [role="combobox"], [role="listbox"]',
    ),
  );
}

/**
 * What a shortcut changes. `D` turns Difference on and shows the overlay
 * it works in; in the overlay it turns Difference off and on.
 */
export function applyShortcut(
  view: Pick<CompareView, "mode" | "width" | "diff">,
  shortcut: CompareShortcut,
): Partial<Pick<CompareView, "mode" | "width" | "diff">> {
  if ("mode" in shortcut) return { mode: shortcut.mode };
  if ("step" in shortcut)
    return { width: stepWidth(view.width, shortcut.step) };
  if (view.mode !== "overlay") return { mode: "overlay", diff: true };
  return { diff: !view.diff };
}

/* The stage -------------------------------------------------------------- */

export type Box = { left: number; top: number; width: number; height: number };

/** The room between two frames side by side. */
const gap = 16;

/**
 * Where the two frames sit on a stage of the given size, drawing a page
 * `width` wide. Side by side, each takes half the stage less the gap
 * between them; the slider and the overlay draw both in the same place.
 * A frame narrower than its room draws at full size, centred; a wider one
 * shrinks to fit. A frame is always as tall as its room, and scrolls inside.
 */
export function stageLayout(
  mode: CompareMode,
  stage: { width: number; height: number },
  width: number,
): { scale: number; frameHeight: number; before: Box; after: Box } {
  const columns = mode === "side" ? 2 : 1;
  const room = Math.max(1, (stage.width - (columns - 1) * gap) / columns);
  const scale = Math.min(1, room / width);
  const shown = width * scale;
  const height = Math.max(1, stage.height);
  const box = (column: number): Box => ({
    left: Math.round(column * (room + gap) + (room - shown) / 2),
    top: 0,
    width: shown,
    height,
  });
  const before = box(0);
  return {
    scale,
    // The frame's own height before scaling, so it fills its box scaled.
    frameHeight: height / scale,
    before,
    after: columns === 2 ? box(1) : before,
  };
}

/* The slider -------------------------------------------------------------- */

export function clampSplit(split: number): number {
  if (!Number.isFinite(split)) return 50;
  return Math.round(Math.min(100, Math.max(0, split)) * 10) / 10;
}

/** The split under a pointer at `x`, across a box from `left`, `width` wide. */
export function splitFromPointer(x: number, left: number, width: number) {
  if (width <= 0) return 50;
  return clampSplit(((x - left) / width) * 100);
}

/**
 * Where a key moves the slider: the arrows by 1%, by 10% with Shift, Page
 * Up and Down by 10%, Home and End to either edge. Null for other keys.
 */
export function splitByKey(
  split: number,
  key: string,
  shift = false,
): number | null {
  const step = shift ? 10 : 1;
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clampSplit(split - step);
    case "ArrowRight":
    case "ArrowUp":
      return clampSplit(split + step);
    case "PageDown":
      return clampSplit(split - 10);
    case "PageUp":
      return clampSplit(split + 10);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}

/* Scrolling together ---------------------------------------------------- */

/**
 * Keeps two frames scrolled to the same place. When one scrolls, the other
 * is moved to match, and the scroll that move causes is recognised as an
 * echo rather than passed back. `top` is where both last were.
 */
export function scrollLink() {
  const placed: [number | null, number | null] = [null, null];
  let top = 0;
  return {
    get top() {
      return top;
    },
    /**
     * Frame `from` scrolled to `y`. Returns where to move the other frame,
     * or null when this scroll was the echo of a move made here.
     */
    moved(from: 0 | 1, y: number): number | null {
      const expected = placed[from];
      placed[from] = null;
      if (expected !== null && Math.abs(expected - y) < 1) return null;
      top = y;
      return y;
    },
    /** Frame `at` is about to be moved to `y` by the link. */
    placed(at: 0 | 1, y: number) {
      placed[at] = y;
    },
    /**
     * Moves frame `at`'s window to `y`, or as far as it scrolls, unless
     * it's there already. The scroll that causes is then an echo.
     */
    place(at: 0 | 1, target: Window, y: number) {
      const to = clampScroll(
        y,
        target.document.documentElement.scrollHeight,
        target.innerHeight,
      );
      if (Math.abs(target.scrollY - to) < 1) return;
      placed[at] = to;
      target.scrollTo({ top: to, behavior: "instant" });
    },
  };
}

/** The furthest a document can scroll, so a short side stops at its end. */
export function clampScroll(y: number, scrollHeight: number, height: number) {
  return Math.max(0, Math.min(y, Math.max(0, scrollHeight - height)));
}
