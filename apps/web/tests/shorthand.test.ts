import type { StyleMap, Styles } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  readBorder,
  readBorderSides,
  readShadow,
  resolveBorderSides,
  writeBorder,
  writeBorderSides,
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

describe("a border's sides through the breakpoints", () => {
  const line = "1px solid var(--line)";
  const border = { width: 1, style: "solid" as const, color: "var(--line)" };

  it("resolves each side as CSS draws it", () => {
    const styles: Styles = {
      desktop: { border: line },
      tablet: { borderTop: "none" },
    };
    expect(resolveBorderSides(styles, "desktop")).toEqual([
      line,
      line,
      line,
      line,
    ]);
    expect(resolveBorderSides(styles, "tablet")).toEqual([
      "none",
      line,
      line,
      line,
    ]);
    expect(resolveBorderSides(styles, null)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    // A shorthand written after a side undoes it, as in CSS.
    const late: StyleMap = { borderTop: "none" };
    late.border = line;
    expect(resolveBorderSides({ desktop: late }, "desktop")[0]).toBe(line);
  });

  it("reads one border on some sides, or says it isn't that", () => {
    expect(readBorderSides([undefined, "none", undefined, undefined])).toBe(
      "none",
    );
    expect(readBorderSides(["none", line, line, line])).toEqual({
      border,
      on: [false, true, true, true],
    });
    expect(readBorderSides([line, "2px solid red", line, line])).toBeNull();
    expect(readBorderSides(["thin solid red", line, line, line])).toBeNull();
  });

  it("writes a bucket that draws exactly the sides that are on", () => {
    const none = [undefined, undefined, undefined, undefined];
    const desktop: StyleMap = { gap: 8 };
    writeBorderSides(desktop, border, [true, true, true, true], none);
    expect(desktop).toEqual({ gap: 8, border: line });
    writeBorderSides(desktop, border, [false, true, true, true], none);
    expect(desktop).toEqual({
      gap: 8,
      borderRight: line,
      borderBottom: line,
      borderLeft: line,
    });
    writeBorderSides(desktop, border, [false, false, false, false], none);
    expect(desktop).toEqual({ gap: 8 });

    // Below a breakpoint that has a border, a side off is off for real.
    for (const wider of [
      [line, line, line, line],
      [undefined, line, line, line],
    ]) {
      const base: Styles = {
        desktop:
          wider[0] === line
            ? { border: line }
            : { borderRight: line, borderBottom: line, borderLeft: line },
      };
      const tablet: StyleMap = {};
      writeBorderSides(tablet, border, [false, true, true, false], wider);
      expect(Object.keys(tablet)).toEqual([
        "border",
        "borderRight",
        "borderBottom",
      ]);
      expect(resolveBorderSides({ ...base, tablet }, "tablet")).toEqual([
        "none",
        line,
        line,
        "none",
      ]);
      // All four on, and off altogether.
      writeBorderSides(tablet, border, [true, true, true, true], wider);
      expect(tablet).toEqual({ border: line });
      writeBorderSides(tablet, null, [true, true, true, true], wider);
      expect(tablet).toEqual({ border: "none" });
      expect(
        readBorderSides(resolveBorderSides({ ...base, tablet }, "tablet")),
      ).toBe("none");
    }
  });
});
