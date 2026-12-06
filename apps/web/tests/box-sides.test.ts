import type { StyleMap, Styles } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  fromShorthand,
  parts,
  readBox,
  readCorners,
  setAll,
  setContainer,
  setSide,
  writeCorners,
} from "../src/features/editor/box-sides";
import {
  readUnit,
  sizeMode,
  writeUnit,
} from "../src/features/editor/style-controls";

describe("padding and margin as the Style panel reads them", () => {
  it("reads one value as every side, not split", () => {
    const box = readBox({ desktop: { padding: 24 } }, "desktop", "padding");
    expect(box.sides).toEqual({ top: 24, right: 24, bottom: 24, left: 24 });
    expect(box.split).toBe(false);
  });

  it("follows the order the keys were written, as CSS does", () => {
    // A shorthand written after a side undoes it.
    const late: Styles = { desktop: { paddingTop: 40, padding: 8 } };
    expect(readBox(late, "desktop", "padding").sides.top).toBe(8);
    const early: Styles = { desktop: { padding: 8, paddingTop: 40 } };
    const box = readBox(early, "desktop", "padding");
    expect(box.sides).toEqual({ top: 40, right: 8, bottom: 8, left: 8 });
    expect(box.split).toBe(true);
  });

  it("cascades desktop to tablet to phone", () => {
    const styles: Styles = {
      desktop: { paddingTop: 132, paddingBottom: 132, paddingInline: "wrap" },
      tablet: { paddingTop: 96 },
    };
    const tablet = readBox(styles, "tablet", "padding");
    expect(tablet.sides.top).toBe(96);
    expect(tablet.sides.bottom).toBe(132);
    expect(tablet.container).toBe("wrap");
    expect(tablet.own).toEqual({
      top: true,
      right: false,
      bottom: false,
      left: false,
    });
    // A narrower shorthand is one value again.
    const phone = readBox(
      { ...styles, phone: { padding: 16 } },
      "phone",
      "padding",
    );
    expect(phone.split).toBe(false);
    expect(phone.container).toBeUndefined();
    expect(phone.sides.left).toBe(16);
  });

  it("reads pairs, several-value shorthands and px strings", () => {
    expect(fromShorthand("8px 16px")).toEqual({
      top: 8,
      right: 16,
      bottom: 8,
      left: 16,
    });
    expect(parts("var(--a, 4px) calc(1px + 2px)")).toEqual([
      "var(--a, 4px)",
      "calc(1px + 2px)",
    ]);
    const box = readBox(
      { desktop: { marginBlock: 10, marginInline: "auto" } },
      "desktop",
      "margin",
    );
    expect(box.sides).toEqual({
      top: 10,
      right: "auto",
      bottom: 10,
      left: "auto",
    });
  });
});

describe("padding and margin as the Style panel writes them", () => {
  it("sets one side, spreading this bucket's shorthand first", () => {
    const map: StyleMap = { padding: "8px 16px" };
    setSide(map, "padding", "left", 40);
    expect(map).toEqual({
      paddingTop: 8,
      paddingRight: 16,
      paddingBottom: 8,
      paddingLeft: 40,
    });
    setSide(map, "padding", "left", undefined);
    expect(map.paddingLeft).toBeUndefined();
  });

  it("goes back to one value and keeps the container", () => {
    const map: StyleMap = {
      paddingTop: 132,
      paddingBottom: 132,
      paddingInline: "wrap",
    };
    setAll(map, "padding", 40);
    expect(Object.entries(map)).toEqual([
      ["padding", 40],
      ["paddingInline", "wrap"],
    ]);
    setAll(map, "padding", undefined);
    expect(map).toEqual({ paddingInline: "wrap" });
  });

  it("writes the shorthand before the sides whatever came first", () => {
    const map: StyleMap = { paddingTop: 40 };
    map.padding = 8;
    setSide(map, "padding", "bottom", 12);
    // The bucket's own cascade (the shorthand had won) is kept, then the side.
    expect(readBox({ desktop: map }, "desktop", "padding").sides).toEqual({
      top: 8,
      right: 8,
      bottom: 12,
      left: 8,
    });
  });

  it("keeps a wider breakpoint's container when a narrower one takes one value", () => {
    const styles: Styles = {
      desktop: { paddingTop: 132, paddingBottom: 132, paddingInline: "wrap" },
      tablet: { paddingTop: 96, paddingBottom: 96 },
    };
    const tablet: StyleMap = { ...styles.tablet };
    setAll(
      tablet,
      "padding",
      96,
      readBox(styles, "tablet", "padding").container,
    );
    expect(Object.entries(tablet)).toEqual([
      ["padding", 96],
      ["paddingInline", "wrap"],
    ]);
    const after = readBox({ ...styles, tablet }, "tablet", "padding");
    expect(after.container).toBe("wrap");
    expect(after.split).toBe(false);
    // Taking the container off below desktop needs a value of its own.
    setContainer(tablet, undefined, "wrap");
    expect(tablet.paddingInline).toBe(0);
    expect(
      readBox({ ...styles, tablet }, "tablet", "padding").container,
    ).toBeUndefined();
    setContainer(tablet, "wrap", "wrap");
    expect(tablet.paddingInline).toBeUndefined();
  });

  it("leaves a container an older shorthand had already undone", () => {
    // Written by the panel before it kept the order: the shorthand wins.
    const map: StyleMap = { paddingInline: "wrap" };
    map.padding = 24;
    expect(
      readBox({ desktop: map }, "desktop", "padding").container,
    ).toBeUndefined();
    setAll(map, "padding", 32);
    expect(map).toEqual({ padding: 32 });
  });

  it("puts the sides in the container and takes them out", () => {
    const map: StyleMap = { padding: 24 };
    setContainer(map, "wrap");
    expect(map).toEqual({
      paddingInline: "wrap",
      paddingTop: 24,
      paddingBottom: 24,
    });
    const box = readBox({ desktop: map }, "desktop", "padding");
    expect(box.container).toBe("wrap");
    setContainer(map, undefined);
    expect(map).toEqual({ paddingTop: 24, paddingBottom: 24 });
  });
});

describe("corners and sizes", () => {
  it("reads and writes a radius by corner", () => {
    expect(readCorners(8)).toEqual([8, 8, 8, 8]);
    expect(readCorners("20px 8px")).toEqual([20, 8, 20, 8]);
    expect(readCorners("50% / 20%")).toBeNull();
    expect(writeCorners([8, 8, 8, 8])).toBe(8);
    expect(writeCorners([20, 8, 0, 8])).toBe("20px 8px 0 8px");
  });

  it("names how a width is sized", () => {
    expect(sizeMode(undefined)).toBe("auto");
    expect(sizeMode(400)).toBe("fixed");
    expect(sizeMode("100%")).toBe("fill");
    expect(sizeMode("fit-content")).toBe("fit");
    expect(sizeMode("50%")).toBe("relative");
    expect(sizeMode("var(--container)")).toBe("custom");
  });

  it("reads a size as a number and its unit, and writes it back", () => {
    // A bare number is pixels for a length and a multiple for a line height.
    expect(readUnit(18, "px")).toEqual({ number: 18, unit: "px" });
    expect(readUnit(1.4, "×")).toEqual({ number: 1.4, unit: "×" });
    expect(readUnit("1.25rem", "px")).toEqual({ number: 1.25, unit: "rem" });
    expect(readUnit("120%", "×")).toEqual({ number: 120, unit: "%" });
    expect(readUnit(undefined, "px")).toEqual({
      number: undefined,
      unit: "px",
    });
    // A token or a calc keeps a plain field.
    expect(readUnit("var(--step)", "px")).toBeNull();
    expect(readUnit("calc(1rem + 2px)", "px")).toBeNull();
    expect(writeUnit(18, "px", "px")).toBe(18);
    expect(writeUnit(1.25, "rem", "px")).toBe("1.25rem");
    expect(writeUnit(1.4, "×", "×")).toBe(1.4);
    expect(writeUnit(24, "px", "×")).toBe("24px");
    expect(writeUnit(undefined, "rem", "px")).toBeUndefined();
  });
});
