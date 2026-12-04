/*
 * Compare (PRD 110) as data: what an address shows, the shortcuts, where
 * the frames sit, the slider and two frames scrolling together, part B's
 * sides and share links, and part C's code variant files.
 */
import {
  codeVariantPath,
  codeVariantSlug,
  compareShareTokenOf,
  compareSideKind,
  editIdOf,
  editSide,
  isCompareShareFrame,
  isPreviewLinkPath,
  runsOnEveryPage,
  variantOf,
  variantSide,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  compareFrameSearch,
  compareShareFrameSearch,
  compareShareSearch,
  designCompareSearch,
  isCompareMessage,
  shareViewSearch,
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
import { sideLabel } from "../src/features/design/compare/view";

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

  it("names a code component's variant files by slug (part C)", () => {
    expect(
      designCompareSearch.parse({
        component: "ui:Button",
        file: "rounded-pill",
        baseFile: "flat",
      }),
    ).toMatchObject({
      component: "ui:Button",
      file: "rounded-pill",
      baseFile: "flat",
    });
    for (const bad of ["../button", "Rounded", "a/b", "-pill", "x".repeat(61)])
      expect(
        designCompareSearch.parse({ file: bad, baseFile: bad }),
        bad,
      ).toMatchObject({ file: undefined, baseFile: undefined });
  });

  it("finds a variant file's path from its slug, and back (part C)", () => {
    const path = codeVariantPath("packages/ui/src/button.tsx", "ringed");
    expect(path).toBe("packages/ui/src/button.variants/ringed.tsx");
    expect(codeVariantSlug(path)).toBe("ringed");
  });

  it("draws a header or footer section test on any page (part C)", () => {
    for (const pageSlug of ["site-header", "site-footer"])
      expect(runsOnEveryPage({ kind: "block", pageSlug })).toBe(true);
    expect(runsOnEveryPage({ kind: "page", pageSlug: "site-header" })).toBe(
      false,
    );
    expect(runsOnEveryPage({ kind: "block", pageSlug: "home" })).toBe(false);
  });

  it("gives a frame a side it can draw", () => {
    expect(
      compareFrameSearch.parse({ page: "p1", side: "live", state: "dark" }),
    ).toEqual({ page: "p1", side: "live", state: "dark" });
    expect(
      compareFrameSearch.parse({ page: "../x", side: "javascript:" }),
    ).toEqual({ page: "", side: "draft", state: "light" });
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

/* Part B: more sides, share links and main ------------------------------ */

describe("part B's sides", () => {
  it("reads a suggested edit and an experiment's variant from the address", () => {
    expect(
      designCompareSearch.parse({
        page: "p1",
        before: variantSide("exp_1", "a"),
        after: editSide("edit_9"),
      }),
    ).toMatchObject({ page: "p1", before: "x.exp_1.a", after: "e.edit_9" });
    expect(compareSideKind("e.edit_9")).toBe("proposal");
    expect(compareSideKind("x.exp_1.b")).toBe("variant");
    expect(editIdOf("e.edit_9")).toBe("edit_9");
    expect(variantOf("x.exp_1.b")).toEqual({ experimentId: "exp_1", key: "b" });
    expect(variantOf("e.edit_9")).toBeNull();
  });

  it("drops a variant past h, an empty id or anything with a dot in it", () => {
    for (const side of ["x.exp_1.z", "x..a", "e.", "e.a.b", "x.exp_1.a.b"])
      expect(
        designCompareSearch.parse({ before: side }).before,
      ).toBeUndefined();
  });

  it("names each side as the picker does", () => {
    const experiment = {
      id: "exp_1",
      variants: [
        { key: "a", name: "Control" },
        { key: "b", name: "Shorter headline" },
      ],
    } as unknown as Parameters<typeof sideLabel>[2];
    expect(sideLabel("e.edit_9", [])).toBe("Suggested edit");
    expect(sideLabel("x.exp_1.b", [], experiment)).toBe("Shorter headline");
    // Another experiment's variant, or one not loaded yet, goes by its key.
    expect(sideLabel("x.exp_2.c", [], experiment)).toBe("Variant C");
    expect(sideLabel("x.exp_1.b", [])).toBe("Variant B");
  });

  it("takes a component's workshop id, and nothing that isn't one", () => {
    expect(
      designCompareSearch.parse({ component: "ui:Button" }).component,
    ).toBe("ui:Button");
    expect(
      designCompareSearch.parse({ component: "<script>" }).component,
    ).toBeUndefined();
    expect(
      designCompareSearch.parse({ component: "a b" }).component,
    ).toBeUndefined();
  });
});

describe("a shared compare's address", () => {
  it("finds the token in the view's and a frame's address only", () => {
    expect(compareShareTokenOf("/preview/compare/tok_1")).toBe("tok_1");
    expect(compareShareTokenOf("/preview/compare/tok_1/frame")).toBe("tok_1");
    expect(compareShareTokenOf("/preview/compare/tok_1/")).toBe("tok_1");
    expect(compareShareTokenOf("/preview/tok_1")).toBeNull();
    expect(compareShareTokenOf("/preview/compare/tok_1/before")).toBeNull();
    expect(compareShareTokenOf("/admin/design/compare")).toBeNull();
  });

  it("tells a frame from the view, and any preview link from the rest", () => {
    expect(isCompareShareFrame("/preview/compare/tok_1/frame")).toBe(true);
    expect(isCompareShareFrame("/preview/compare/tok_1/frame/")).toBe(true);
    expect(isCompareShareFrame("/preview/compare/tok_1")).toBe(false);
    expect(isCompareShareFrame("/preview/compare/frame")).toBe(false);
    expect(isPreviewLinkPath("/preview/tok_1")).toBe(true);
    expect(isPreviewLinkPath("/preview/compare/tok_1")).toBe(true);
    expect(isPreviewLinkPath("/preview/compare/tok_1/frame")).toBe(true);
    expect(isPreviewLinkPath("/pricing")).toBe(false);
    expect(isPreviewLinkPath("/admin/design/compare")).toBe(false);
  });

  it("keeps how the sides are shown and never which they are", () => {
    const query = shareViewSearch({
      page: "p1",
      component: "ui:Button",
      before: "v.ver_1",
      after: "draft",
      mode: "slider",
      width: 768,
      state: "dark",
      split: 30,
    });
    expect(query).not.toMatch(/page|component|before|after|draft|ver_1/);
    expect(new URLSearchParams(query).get("mode")).toBe("slider");
    expect(compareShareSearch.parse({ before: "live", mode: "side" })).toEqual({
      mode: "side",
    });
  });

  it("gives each frame its slot and nothing else", () => {
    expect(
      compareShareFrameSearch.parse({
        slot: "after",
        state: "dark",
        page: "x",
      }),
    ).toEqual({ slot: "after", state: "dark" });
    expect(compareShareFrameSearch.parse({ slot: "middle" })).toEqual({
      slot: "before",
      state: "light",
    });
  });
});
