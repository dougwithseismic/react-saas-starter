/**
 * Where comment pins and the open thread's card are drawn over the canvas
 * (PRD 83, part A), in the comments layer's own coordinates.
 */

/** A box on screen, relative to the comments layer. */
export type Box = { left: number; top: number; right: number; bottom: number };

/** Room kept between a pin and the canvas's edges or the chrome over it. */
export const pinGap = 6;
/** How far past the canvas an anchor can be and its pin still show. */
const reach = 8;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

const overlaps = (a: Box, b: Box, gap = 0) =>
  a.left < b.right + gap &&
  a.right > b.left - gap &&
  a.top < b.bottom + gap &&
  a.bottom > b.top - gap;

/**
 * Where a pin is drawn. Its anchor is the bubble's bottom-left corner, the
 * point it was dropped on. The bubble stays whole inside the canvas and
 * clear of the chrome over it (the canvas toolbar, a panel), moved as
 * little as it can be; `nudged` says it's off its point. An anchor scrolled
 * out of the canvas hides its pin.
 */
export function placePin(
  anchor: { x: number; y: number },
  size: number,
  area: { width: number; height: number },
  chrome: readonly Box[] = [],
): { x: number; y: number; nudged: boolean; hidden: boolean } {
  if (
    anchor.x < -reach ||
    anchor.y < -reach ||
    anchor.x > area.width + reach ||
    anchor.y > area.height + reach
  )
    return { ...anchor, nudged: false, hidden: true };
  const minX = pinGap;
  const maxX = area.width - pinGap - size;
  const minY = pinGap + size;
  const maxY = area.height - pinGap;
  const bubble = (x: number, y: number): Box => ({
    left: x,
    top: y - size,
    right: x + size,
    bottom: y,
  });
  const blocked = (x: number, y: number) =>
    chrome.some((box) => overlaps(bubble(x, y), box, pinGap));
  const inside = (x: number, y: number) =>
    x >= minX - 0.5 && x <= maxX + 0.5 && y >= minY - 0.5 && y <= maxY + 0.5;

  let x = clamp(anchor.x, minX, maxX);
  let y = clamp(anchor.y, minY, maxY);
  if (blocked(x, y)) {
    // Beside whichever piece of chrome is in the way: above, below, left
    // or right of it, the nearest spot that's clear of all of them.
    const spots: [number, number][] = [];
    for (const box of chrome) {
      const above = box.top - pinGap;
      const below = box.bottom + pinGap + size;
      const left = box.left - pinGap - size;
      const right = box.right + pinGap;
      spots.push([x, above], [x, below], [left, y], [right, y]);
      spots.push([left, above], [right, above], [left, below], [right, below]);
    }
    let best: [number, number] | null = null;
    let distance = Number.POSITIVE_INFINITY;
    for (const [sx, sy] of spots) {
      if (!inside(sx, sy) || blocked(sx, sy)) continue;
      const far = Math.hypot(sx - x, sy - y);
      if (far < distance) {
        distance = far;
        best = [sx, sy];
      }
    }
    if (best) [x, y] = best;
  }
  return {
    x,
    y,
    nudged: Math.abs(x - anchor.x) > 1 || Math.abs(y - anchor.y) > 1,
    hidden: false,
  };
}

/**
 * Where the open thread's card goes: beside its pin (right, else left),
 * level with it, inside the canvas. When that runs into chrome (the canvas
 * toolbar, a panel) it moves to the nearest place clear of all of it: up
 * or down past the chrome, or to the pin's other side.
 */
export function placeCard(
  pin: { x: number; y: number },
  size: { width: number; height: number },
  area: { width: number; height: number },
  chrome: readonly Box[] = [],
): { left: number; top: number } {
  const margin = 10;
  const within = (left: number, top: number) => ({
    left: clamp(left, margin, area.width - size.width - margin),
    top: clamp(top, margin, area.height - size.height - margin),
  });
  const right = pin.x + 24;
  const left = pin.x - size.width - 16;
  const sides =
    right + size.width > area.width - margin ? [left, right] : [right, left];
  const wanted = within(sides[0] as number, pin.y - 24);
  const clearOf = (at: { left: number; top: number }) =>
    !chrome.some((box) =>
      overlaps(
        {
          left: at.left,
          top: at.top,
          right: at.left + size.width,
          bottom: at.top + size.height,
        },
        box,
      ),
    );
  if (clearOf(wanted)) return wanted;
  let best = wanted;
  let distance = Number.POSITIVE_INFINITY;
  for (const side of sides) {
    const tries = [within(side, pin.y - 24)];
    for (const box of chrome)
      tries.push(
        within(side, box.top - margin - size.height),
        within(side, box.bottom + margin),
      );
    for (const at of tries) {
      if (!clearOf(at)) continue;
      const far = Math.hypot(at.left - wanted.left, at.top - wanted.top);
      if (far < distance) {
        distance = far;
        best = at;
      }
    }
  }
  return best;
}
