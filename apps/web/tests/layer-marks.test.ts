import type { Styles } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  layerMarks,
  searchLayers,
  stackFlow,
} from "../src/features/editor/layer-marks";

describe("what a Layers row says about its layer", () => {
  it("names how a stack runs at each breakpoint", () => {
    const style: Styles = {
      desktop: { flexDirection: "row", flexWrap: "wrap" },
      tablet: { flexWrap: "nowrap" },
      phone: { flexDirection: "column" },
    };
    expect(stackFlow(undefined, "desktop")).toBe("column");
    expect(stackFlow(style, "desktop")).toBe("wrap");
    expect(stackFlow(style, "tablet")).toBe("row");
    expect(stackFlow(style, "phone")).toBe("column");
  });

  it("marks a link, a motion, states, and what a breakpoint changes", () => {
    const props = {
      href: "/pricing",
      motion: { type: "reveal" },
      style: {
        desktop: { gap: 8 },
        tablet: { display: "none" },
        hover: { opacity: 0.8 },
      } satisfies Styles,
    };
    expect(layerMarks(props, "desktop").map((mark) => mark.key)).toEqual([
      "link",
      "motion",
      "states",
    ]);
    const tablet = layerMarks(props, "tablet");
    expect(tablet.map((mark) => mark.key)).toEqual([
      "hidden",
      "link",
      "motion",
      "states",
      "override",
    ]);
    expect(tablet[0]?.label).toBe("Hidden on Tablet");
    // Hidden on tablet is hidden on phone too, with nothing of phone's own.
    expect(layerMarks(props, "phone").map((mark) => mark.key)).toEqual([
      "hidden",
      "link",
      "motion",
      "states",
    ]);
  });

  it("reads nothing from props that aren't what it expects", () => {
    expect(
      layerMarks({ href: 4, motion: "x", style: "red" }, "tablet"),
    ).toEqual([]);
    expect(layerMarks({ style: { hover: {}, tablet: {} } }, "tablet")).toEqual(
      [],
    );
  });

  it("searches names and text, keeping each match's parents", () => {
    const layers = {
      ROOT: { name: "Page", children: ["hero", "faq"] },
      hero: { name: "Section", children: ["title", "box"] },
      title: { name: "Text", hint: "Launch plans", children: [] },
      box: { name: "Stack", children: ["cta"] },
      cta: { name: "Button", hint: "Get started", children: [] },
      faq: { name: "FAQ", children: [] },
    };
    expect(searchLayers(layers, "ROOT", "  ")).toBeNull();
    expect([...(searchLayers(layers, "ROOT", "get") ?? [])].sort()).toEqual([
      "ROOT",
      "box",
      "cta",
      "hero",
    ]);
    expect(
      [...(searchLayers(layers, "ROOT", "text launch") ?? [])].sort(),
    ).toEqual(["ROOT", "hero", "title"]);
    expect(searchLayers(layers, "ROOT", "nothing")?.size).toBe(0);
    // The page itself is never a match.
    expect(searchLayers(layers, "ROOT", "page")?.size).toBe(0);
  });
});
