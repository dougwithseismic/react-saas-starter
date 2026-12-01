import { expect, type Locator } from "@playwright/test";

/**
 * Every visible control and badge inside `area` is on screen and clear of
 * the others: nothing overlaps at a phone's width.
 */
export async function expectControlsApart(area: Locator) {
  const width = area.page().viewportSize()?.width ?? 0;
  const boxes = await area
    .locator("button:visible, a:visible, [data-slot=badge]:visible")
    .evaluateAll((items) =>
      items.map((item) => {
        const { left, right, top, bottom } = item.getBoundingClientRect();
        const name = item.textContent || item.getAttribute("aria-label");
        return { name, left, right, top, bottom };
      }),
    );
  for (const box of boxes) {
    expect(box.left, `${box.name} is on screen`).toBeGreaterThanOrEqual(0);
    expect(box.right, `${box.name} is on screen`).toBeLessThanOrEqual(width);
  }
  for (const [index, a] of boxes.entries())
    for (const b of boxes.slice(index + 1))
      expect(
        a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top,
        `${a.name} and ${b.name} overlap`,
      ).toBe(true);
}
