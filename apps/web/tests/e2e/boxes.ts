import { expect, type Locator } from "@playwright/test";

/** Whether two things on screen sit on each other. */
export async function overlaps(a: Locator, b: Locator) {
  const one = await a.boundingBox();
  const two = await b.boundingBox();
  if (!one || !two) throw new Error("One of the two isn't on screen.");
  return (
    one.x < two.x + two.width &&
    two.x < one.x + one.width &&
    one.y < two.y + two.height &&
    two.y < one.y + one.height
  );
}

/** That two things on screen don't sit on each other. */
export async function apart(a: Locator, b: Locator) {
  expect(await overlaps(a, b), "the two overlap").toBe(false);
}
