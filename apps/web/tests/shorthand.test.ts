import { describe, expect, it } from "vitest";
import {
  readBorder,
  readShadow,
  writeBorder,
  writeShadow,
} from "../src/features/editor/shorthand";

describe("a border as the Style panel edits it", () => {
  it("reads a width, a line and a colour in any order", () => {
    expect(readBorder("1px solid var(--line)")).toEqual({
      width: 1,
      style: "solid",
      color: "var(--line)",
    });
    expect(readBorder("dashed rgb(0 0 0 / 0.2) 2px")).toEqual({
      width: 2,
      style: "dashed",
      color: "rgb(0 0 0 / 0.2)",
    });
  });

  it("leaves anything else as typed", () => {
    for (const value of [
      undefined,
      "",
      "none",
      "solid red",
      "thin solid red",
      "1px solid red blue",
    ])
      expect(readBorder(value)).toBeNull();
  });

  it("writes what it read", () => {
    const border = readBorder("1px solid var(--line)");
    expect(border && writeBorder({ ...border, width: 0 })).toBe(
      "0 solid var(--line)",
    );
    expect(border && writeBorder(border)).toBe("1px solid var(--line)");
  });
});

describe("a shadow as the Style panel edits it", () => {
  it("reads the presets and an inset one", () => {
    expect(readShadow("0 8px 24px rgb(0 0 0 / 0.12)")).toEqual({
      x: 0,
      y: 8,
      blur: 24,
      spread: 0,
      color: "rgb(0 0 0 / 0.12)",
      inset: false,
    });
    expect(readShadow("inset 0 0 0 1px #ddd")).toEqual({
      x: 0,
      y: 0,
      blur: 0,
      spread: 1,
      color: "#ddd",
      inset: true,
    });
  });

  it("leaves two shadows, or one with no colour, as typed", () => {
    expect(
      readShadow("0 1px 2px #000, 0 8px 24px rgb(0 0 0 / 0.1)"),
    ).toBeNull();
    expect(readShadow("0 1px 2px")).toBeNull();
    expect(readShadow("none")).toBeNull();
  });

  it("writes what it read", () => {
    for (const value of [
      "0 8px 24px rgb(0 0 0 / 0.12)",
      "inset 0 0 0 1px #ddd",
      "4px -2px 0 var(--ink)",
    ]) {
      const shadow = readShadow(value);
      expect(shadow && writeShadow(shadow)).toBe(value);
    }
  });
});
