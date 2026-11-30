/*
 * Comment pins over the page editor's canvas (PRD 83, part A): where a pin
 * and its card are drawn so they stay whole and clear of the canvas
 * toolbar, and when closing a thread steps back in the browser's history.
 */
import { describe, expect, it } from "vitest";
import {
  closesBack,
  openedFrom,
  withoutThread,
} from "../src/features/editor/comments/history";
import {
  type Box,
  pinGap,
  placeCard,
  placePin,
} from "../src/features/editor/comments/pins";

const area = { width: 800, height: 600 };
// The canvas toolbar: centred along the bottom, 10px up.
const toolbar: Box = { left: 200, top: 538, right: 560, bottom: 590 };
const size = 30;
const bubble = (at: { x: number; y: number }): Box => ({
  left: at.x,
  top: at.y - size,
  right: at.x + size,
  bottom: at.y,
});
const clear = (a: Box, b: Box) =>
  a.right <= b.left ||
  a.left >= b.right ||
  a.bottom <= b.top ||
  a.top >= b.bottom;

describe("placePin", () => {
  it("leaves a pin with room around it on its point", () => {
    expect(placePin({ x: 300, y: 200 }, size, area, [toolbar])).toEqual({
      x: 300,
      y: 200,
      nudged: false,
      hidden: false,
    });
  });

  it("lifts a pin under the toolbar to just above it", () => {
    const at = placePin({ x: 380, y: 560 }, size, area, [toolbar]);
    expect(at).toMatchObject({ x: 380, nudged: true, hidden: false });
    expect(at.y).toBe(toolbar.top - pinGap);
    expect(clear(bubble(at), toolbar)).toBe(true);
  });

  it("moves a pin at the toolbar's end the shorter way, to its side", () => {
    // The bubble only just reaches the toolbar's left end.
    const at = placePin({ x: 180, y: 570 }, size, area, [toolbar]);
    expect(at.nudged).toBe(true);
    expect(at.x).toBe(toolbar.left - pinGap - size);
    expect(at.y).toBe(570);
    expect(clear(bubble(at), toolbar)).toBe(true);
  });

  it("keeps a pin at the top or an edge of the canvas whole", () => {
    // At the very top: the bubble would stick out above.
    expect(placePin({ x: 100, y: 2 }, size, area)).toMatchObject({
      x: 100,
      y: pinGap + size,
      nudged: true,
    });
    // At the right edge: it would stick out to the right.
    expect(placePin({ x: 799, y: 300 }, size, area)).toMatchObject({
      x: area.width - pinGap - size,
      y: 300,
      nudged: true,
    });
    // In the corner by the left edge and the bottom.
    expect(placePin({ x: 0, y: 600 }, size, area)).toMatchObject({
      x: pinGap,
      y: area.height - pinGap,
    });
  });

  it("hides a pin whose point is scrolled out of the canvas", () => {
    expect(placePin({ x: 300, y: -40 }, size, area).hidden).toBe(true);
    expect(placePin({ x: 840, y: 300 }, size, area).hidden).toBe(true);
    expect(placePin({ x: 300, y: 650 }, size, area, [toolbar]).hidden).toBe(
      true,
    );
  });

  it("stays clear of every piece of chrome, not just the nearest", () => {
    // A panel sits right above the toolbar's middle, so up is taken.
    const panel: Box = { left: 340, top: 440, right: 460, bottom: 532 };
    const at = placePin({ x: 380, y: 560 }, size, area, [toolbar, panel]);
    expect(clear(bubble(at), toolbar)).toBe(true);
    expect(clear(bubble(at), panel)).toBe(true);
    expect(at.x).toBeGreaterThanOrEqual(pinGap);
    expect(at.y).toBeLessThanOrEqual(area.height - pinGap);
  });

  it("puts a small pin outside comment mode just as clear", () => {
    const at = placePin({ x: 380, y: 560 }, 18, area, [toolbar]);
    expect(at.y).toBe(toolbar.top - pinGap);
  });
});

describe("placeCard", () => {
  const card = { width: 300, height: 200 };

  it("opens to the right of its pin, else to its left", () => {
    expect(placeCard({ x: 100, y: 200 }, card, area)).toEqual({
      left: 124,
      top: 176,
    });
    expect(placeCard({ x: 700, y: 200 }, card, area).left).toBe(384);
  });

  it("sits above the toolbar when it would run into it", () => {
    const at = placeCard({ x: 250, y: 500 }, card, area, [toolbar]);
    expect(at.top + card.height).toBeLessThanOrEqual(toolbar.top - 10);
  });

  it("moves up past the toolbar from a pin beside it, near the foot", () => {
    // A pin right of the toolbar, low down: its card opens to the left,
    // over the toolbar's end, so it goes up above it.
    const at = placeCard({ x: 740, y: 590 }, card, area, [toolbar]);
    expect(at.left).toBe(740 - card.width - 16);
    expect(at.top + card.height).toBeLessThanOrEqual(toolbar.top - 10);
  });

  it("goes over a panel's side rather than under it", () => {
    // Suggested edits along the right: the card takes the pin's left.
    const panel: Box = { left: 430, top: 10, right: 790, bottom: 400 };
    const at = placeCard({ x: 300, y: 100 }, card, area, [panel, toolbar]);
    expect(at.left + card.width).toBeLessThanOrEqual(panel.left);
  });

  it("only makes room for chrome that's in its way", () => {
    // Off to the side of the toolbar, a card can reach the canvas's foot.
    const at = placeCard({ x: 0, y: 500 }, { width: 150, height: 200 }, area, [
      toolbar,
    ]);
    expect(at.top + 200).toBe(area.height - 10);
  });
});

describe("closing a thread in the browser's history", () => {
  const editor = "/admin/pages/page_pricing/edit";

  it("steps back to the entry it was opened from", () => {
    const opened = openedFrom({ index: 3, href: editor });
    expect(
      closesBack(opened, { index: 4, href: `${editor}?comment=thread_lin` }),
    ).toBe(true);
  });

  it("replaces the entry when it didn't come from there", () => {
    // Opened by a link: nothing was opened from here.
    expect(
      closesBack(null, { index: 0, href: `${editor}?comment=thread_lin` }),
    ).toBe(false);
    const opened = openedFrom({ index: 3, href: editor });
    // Moved on to another thread, an entry further on.
    expect(
      closesBack(opened, { index: 5, href: `${editor}?comment=thread_ada` }),
    ).toBe(false);
    // Something else in the address changed since.
    expect(
      closesBack(opened, {
        index: 4,
        href: `${editor}?comment=thread_lin&language=fr`,
      }),
    ).toBe(false);
  });

  it("compares addresses without the thread, in any order", () => {
    expect(withoutThread(`${editor}?language=fr&comment=thread_lin`)).toBe(
      `${editor}?language=fr`,
    );
    const opened = openedFrom({
      index: 1,
      href: `${editor}?language=fr&history=true`,
    });
    expect(
      closesBack(opened, {
        index: 2,
        href: `${editor}?history=true&comment=thread_lin&language=fr`,
      }),
    ).toBe(true);
  });
});
