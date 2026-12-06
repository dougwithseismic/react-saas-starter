/*
 * What a row in Layers says about its layer beyond its name (PRD 130, part
 * B): how a Stack lays its children out, and small marks for what the
 * layer carries at the breakpoint the canvas shows.
 */
import { type Breakpoint, effectiveStyle, type Styles } from "@repo/contracts";

export type StackFlow = "column" | "row" | "wrap";

/** How a Stack runs at this breakpoint: down, across, or across in rows. */
export function stackFlow(
  style: Styles | undefined,
  breakpoint: Breakpoint,
): StackFlow {
  const row = effectiveStyle(style, breakpoint, "flexDirection") === "row";
  if (!row) return "column";
  return effectiveStyle(style, breakpoint, "flexWrap") === "wrap"
    ? "wrap"
    : "row";
}

export type LayerMark = {
  key: "hidden" | "link" | "motion" | "states" | "override";
  /** Read out, and shown on hover. */
  label: string;
};

const breakpointName: Record<Breakpoint, string> = {
  desktop: "Desktop",
  tablet: "Tablet",
  phone: "Phone",
};

const filled = (value: unknown) =>
  typeof value === "object" && value !== null && Object.keys(value).length > 0;

/**
 * The marks a layer's row shows, in a fixed order. Only what's read from
 * the layer's own props: a saved page or a paste could hold anything.
 */
export function layerMarks(
  props: Record<string, unknown>,
  breakpoint: Breakpoint,
): LayerMark[] {
  const style = (
    typeof props.style === "object" && props.style !== null ? props.style : {}
  ) as Styles;
  const marks: LayerMark[] = [];
  if (effectiveStyle(style, breakpoint, "display") === "none")
    marks.push({
      key: "hidden",
      label: `Hidden on ${breakpointName[breakpoint]}`,
    });
  if (typeof props.href === "string" && props.href.trim() !== "")
    marks.push({ key: "link", label: `Links to ${props.href.slice(0, 80)}` });
  const motion = props.motion as { type?: unknown } | undefined;
  const moves = typeof motion?.type === "string" && motion.type !== "";
  if (moves || style.scroll)
    marks.push({
      key: "motion",
      label:
        moves && style.scroll
          ? "Has a motion and a scroll effect"
          : style.scroll
            ? "Has a scroll effect"
            : "Has a motion",
    });
  const hover = filled(style.hover);
  const pressed = filled(style.pressed);
  if (hover || pressed)
    marks.push({
      key: "states",
      label:
        hover && pressed
          ? "Has hover and pressed states"
          : hover
            ? "Has a hover state"
            : "Has a pressed state",
    });
  if (breakpoint !== "desktop" && filled(style[breakpoint]))
    marks.push({
      key: "override",
      label: `Has its own styles on ${breakpointName[breakpoint]}`,
    });
  return marks;
}

type Layer = { name: string; hint?: string; children: string[] };

/**
 * The layers a search shows: those whose name or text has every word, and
 * their parents, so each match keeps its place in the tree. Null with no
 * search.
 */
export function searchLayers(
  layers: Record<string, Layer>,
  root: string,
  text: string,
): Set<string> | null {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const shown = new Set<string>();
  const walk = (id: string, seen: Set<string>): boolean => {
    const layer = layers[id];
    if (!layer || seen.has(id)) return false;
    seen.add(id);
    const own = `${layer.name} ${layer.hint ?? ""}`.toLowerCase();
    let found = id !== root && words.every((word) => own.includes(word));
    for (const child of layer.children) if (walk(child, seen)) found = true;
    if (found) shown.add(id);
    return found;
  };
  walk(root, new Set());
  return shown;
}
