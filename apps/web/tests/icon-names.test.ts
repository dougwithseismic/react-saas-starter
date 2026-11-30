import { describe, expect, it } from "vitest";
import { iconNames } from "../src/features/site/primitives";

describe("iconNames", () => {
  // The icon picker keys its options by name: a name listed twice (like
  // `mail`, a feature icon and a template glyph) warned and drew twice.
  it("lists each icon once", () => {
    expect(new Set(iconNames).size).toBe(iconNames.length);
    expect(iconNames).toContain("mail");
    expect(iconNames).toContain("check");
  });
});
