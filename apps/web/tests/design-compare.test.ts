/*
 * Compare (PRD 110, part A) as data: what an address shows, the shortcuts,
 * where the frames sit, the slider and two frames scrolling together.
 */
import { describe, expect, it } from "vitest";
import {
  compareFrameSearch,
  designCompareSearch,
  isCompareMessage,
} from "../src/features/design/compare/search";
import {
  applyShortcut,
  clampScroll,
  clampSplit,
  clampWidth,
  resolveCompare,
  scrollLink,
  shortcutFor,
  splitByKey,
  splitFromPointer,
  stageLayout,
  stepWidth,
  typingIn,
} from "../src/features/design/compare/state";

describe("compare's address", () => {
  it("keeps what's valid", () => {
    expect(
      designCompareSearch.parse({
        page: "page_pricing",
        before: "v.ver_1",
        after: "draft",
        mode: "overlay",
        width: 768,
        state: "dark",
        split: 33.33,
        opacity: 72.4,
        diff: true,
      }),
    ).toEqual({
      page: "page_pricing",
      before: "v.ver_1",
      after: "draft",
      mode: "overlay",
      width: 768,
      state: "dark",
      split: 33.3,
      opacity: 72,
      diff: true,
    });
  });

  it("drops anything that isn't an id, a side or an enum", () => {
    expect(
      designCompareSearch.parse({
        page: "<img src=x onerror=alert(1)>",
        before: "published",
        after: "v.<script>",
        mode: "wipe",
        width: 99999,
        state: "hover",
        split: 140,
        opacity: -3,
        diff: "yes",
      }),
    ).toEqual({
      page: undefined,
      before: undefined,
      after: undefined,
      mode: undefined,
      width: undefined,
      state: undefined,
      split: undefined,
      opacity: undefined,
      diff: undefined,
    });
    expect(designCompareSearch.parse({ width: 390.5 }).width).toBeUndefined();
    expect(designCompareSearch.parse({ width: "768" }).width).toBe(768);
  });

  it("gives a frame a side it can draw", () => {
    expect(
      compareFrameSearch.parse({ page: "p1", side: "live", state: "dark" }),
    ).toEqual({ page: "p1", side: "live", state: "dark" });
    expect(
      compareFrameSearch.parse({ page: "../x", side: "javascript:" }),
    ).toEqual({ page: "", side: "draft", state: undefined });
  });

  it("recognises its own messages only", () => {
    expect(isCompareMessage({ source: "compare", type: "ready" })).toBe(true);
    expect(isCompareMessage({ source: "workshop", type: "ready" })).toBe(false);
    expect(isCompareMessage({ source: "compare" })).toBe(false);
    expect(isCompareMessage("compare")).toBe(false);
    expect(isCompareMessage(null)).toBe(false);
  });
});

describe("filling an address's gaps", () => {
  it("opens side by side at a desktop's width, live before the draft", () => {
    expect(resolveCompare({ page: "p1" }, { phone: false })).toEqual({
      page: "p1",
      before: "live",
      after: "draft",
      mode: "side",
      width: 1280,
      state: "light",
      split: 50,
      opacity: 50,
      diff: false,
    });
  });

  it("opens a phone on the slider at a phone's width", () => {
    const view = resolveCompare({ page: "p1" }, { phone: true });
    expect(view.mode).toBe("slider");
    expect(view.width).toBe(390);
  });

  it("lets the address win", () => {
    const view = resolveCompare(
      { mode: "overlay", width: 768, split: 10 },
      { phone: true },
    );
    expect(view).toMatchObject({ mode: "overlay", width: 768, split: 10 });
  });
});

describe("widths", () => {
  it("steps through the presets and stops at either end", () => {
    expect(stepWidth(390, 1)).toBe(768);
    expect(stepWidth(768, 1)).toBe(1280);
    expect(stepWidth(1280, 1)).toBe(1280);
    expect(stepWidth(1280, -1)).toBe(768);
    expect(stepWidth(390, -1)).toBe(390);
  });

  it("steps from a custom width to the nearest preset that way", () => {
    expect(stepWidth(500, 1)).toBe(768);
    expect(stepWidth(500, -1)).toBe(390);
    expect(stepWidth(1600, -1)).toBe(1280);
    expect(stepWidth(1600, 1)).toBe(1600);
    expect(stepWidth(300, -1)).toBe(300);
  });

  it("keeps a custom width in range", () => {
    expect(clampWidth(100)).toBe(240);
    expect(clampWidth(9000)).toBe(2560);
    expect(clampWidth(1000.6)).toBe(1001);
    expect(clampWidth(Number.NaN)).toBe(1280);
  });
});

describe("shortcuts", () => {
  it("maps the keys", () => {
    expect(shortcutFor({ key: "1" })).toEqual({ mode: "side" });
    expect(shortcutFor({ key: "2" })).toEqual({ mode: "slider" });
    expect(shortcutFor({ key: "3" })).toEqual({ mode: "overlay" });
    expect(shortcutFor({ key: "[" })).toEqual({ step: -1 });
    expect(shortcutFor({ key: "]" })).toEqual({ step: 1 });
    expect(shortcutFor({ key: "d" })).toEqual({ difference: true });
    expect(shortcutFor({ key: "D" })).toEqual({ difference: true });
    expect(shortcutFor({ key: "4" })).toBeNull();
    expect(shortcutFor({ key: "1", metaKey: true })).toBeNull();
    expect(shortcutFor({ key: "d", ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: "2", altKey: true })).toBeNull();
    // A bracket typed with AltGr or Option, as European keyboards need.
    expect(shortcutFor({ key: "[", altKey: true })).toEqual({ step: -1 });
    expect(shortcutFor({ key: "]", ctrlKey: true, altKey: true })).toEqual({
      step: 1,
    });
    expect(shortcutFor({ key: "[", metaKey: true })).toBeNull();
  });

  it("shows the overlay for Difference, then turns it off and on", () => {
    const side = { mode: "side" as const, width: 1280, diff: false };
    expect(applyShortcut(side, { difference: true })).toEqual({
      mode: "overlay",
      diff: true,
    });
    const overlay = { mode: "overlay" as const, width: 1280, diff: true };
    expect(applyShortcut(overlay, { difference: true })).toEqual({
      diff: false,
    });
    expect(applyShortcut(side, { step: -1 })).toEqual({ width: 768 });
    expect(applyShortcut(side, { mode: "slider" })).toEqual({
      mode: "slider",
    });
  });

  it("leaves keys typed into fields alone", () => {
    const input = document.createElement("input");
    const div = document.createElement("div");
    const button = document.createElement("button");
    expect(typingIn(input)).toBe(true);
    expect(typingIn(div)).toBe(false);
    expect(typingIn(button)).toBe(false);
    expect(typingIn(null)).toBe(false);
    // The opacity slider takes arrows only, so the shortcuts still work.
    const range = document.createElement("input");
    range.type = "range";
    expect(typingIn(range)).toBe(false);
  });
});

describe("the stage", () => {
  it("puts two frames side by side, shrunk to fit", () => {
    const layout = stageLayout("side", { width: 1016, height: 600 }, 1280);
    // (1016 - 16) / 2 = 500 per column.
    expect(layout.scale).toBeCloseTo(500 / 1280);
    expect(layout.before).toEqual({ left: 0, top: 0, width: 500, height: 600 });
    expect(layout.after.left).toBe(516);
    expect(layout.frameHeight).toBeCloseTo(600 / (500 / 1280));
  });

  it("draws a narrow page at full size, centred in its column", () => {
    const layout = stageLayout("side", { width: 1016, height: 600 }, 390);
    expect(layout.scale).toBe(1);
    expect(layout.before.left).toBe(55);
    expect(layout.after.left).toBe(516 + 55);
    expect(layout.frameHeight).toBe(600);
  });

  it("draws both sides in the same place for the slider and the overlay", () => {
    for (const mode of ["slider", "overlay"] as const) {
      const layout = stageLayout(mode, { width: 390, height: 700 }, 390);
      expect(layout.scale).toBe(1);
      expect(layout.before).toEqual(layout.after);
      expect(layout.before).toEqual({
        left: 0,
        top: 0,
        width: 390,
        height: 700,
      });
    }
    const wide = stageLayout("slider", { width: 640, height: 400 }, 1280);
    expect(wide.scale).toBe(0.5);
    expect(wide.frameHeight).toBe(800);
  });

  it("never divides by nothing", () => {
    const layout = stageLayout("side", { width: 0, height: 0 }, 1280);
    expect(Number.isFinite(layout.scale)).toBe(true);
    expect(layout.scale).toBeGreaterThan(0);
  });
});

describe("the slider", () => {
  it("follows the pointer across the frame", () => {
    expect(splitFromPointer(150, 100, 400)).toBe(12.5);
    expect(splitFromPointer(0, 100, 400)).toBe(0);
    expect(splitFromPointer(900, 100, 400)).toBe(100);
    expect(splitFromPointer(10, 0, 0)).toBe(50);
  });

  it("moves with the keys", () => {
    expect(splitByKey(50, "ArrowLeft")).toBe(49);
    expect(splitByKey(50, "ArrowRight")).toBe(51);
    expect(splitByKey(50, "ArrowRight", true)).toBe(60);
    expect(splitByKey(5, "PageDown")).toBe(0);
    expect(splitByKey(95, "PageUp")).toBe(100);
    expect(splitByKey(42, "Home")).toBe(0);
    expect(splitByKey(42, "End")).toBe(100);
    expect(splitByKey(42, "Enter")).toBeNull();
  });

  it("rounds to a tenth and stays in range", () => {
    expect(clampSplit(33.333)).toBe(33.3);
    expect(clampSplit(-1)).toBe(0);
    expect(clampSplit(101)).toBe(100);
    expect(clampSplit(Number.NaN)).toBe(50);
  });
});

describe("scrolling together", () => {
  it("moves the other frame and ignores the echo", () => {
    const link = scrollLink();
    // The before frame scrolls; the after frame is moved to match.
    expect(link.moved(0, 400)).toBe(400);
    link.placed(1, 400);
    // The after frame's own scroll event for that move is the echo.
    expect(link.moved(1, 400)).toBeNull();
    expect(link.top).toBe(400);
    // Then the reader scrolls the after frame, and the before one follows.
    expect(link.moved(1, 900)).toBe(900);
    expect(link.top).toBe(900);
  });

  it("passes on a scroll that lands somewhere else than placed", () => {
    const link = scrollLink();
    link.placed(1, 400);
    // A short page couldn't go as far, then the reader scrolled it.
    expect(link.moved(1, 250)).toBe(250);
    expect(link.moved(1, 260)).toBe(260);
  });

  it("stops a short side at its end", () => {
    expect(clampScroll(5000, 3000, 800)).toBe(2200);
    expect(clampScroll(-20, 3000, 800)).toBe(0);
    expect(clampScroll(100, 500, 800)).toBe(0);
  });
});
