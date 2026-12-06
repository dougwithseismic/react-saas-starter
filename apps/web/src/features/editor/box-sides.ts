/*
 * Padding and margin as the Style panel shows them (PRD 130): one value, or
 * top, right, bottom and left. A layer's styles hold them the way CSS does
 * (a shorthand, the block and inline pairs, and each side), per breakpoint,
 * so reading follows the cascade and writing keeps the keys in the order
 * that makes the narrower one win.
 */
import {
  type Breakpoint,
  breakpoints,
  type StyleKey,
  type StyleMap,
  type Styles,
  type StyleValue,
} from "@repo/contracts";

export type BoxKind = "padding" | "margin";
export const sideNames = ["top", "right", "bottom", "left"] as const;
export type Side = (typeof sideNames)[number];
export type Sides = Record<Side, StyleValue | undefined>;

type Family = {
  all: StyleKey;
  block: StyleKey;
  inline: StyleKey;
  side: Record<Side, StyleKey>;
};
export const families: Record<BoxKind, Family> = {
  padding: {
    all: "padding",
    block: "paddingBlock",
    inline: "paddingInline",
    side: {
      top: "paddingTop",
      right: "paddingRight",
      bottom: "paddingBottom",
      left: "paddingLeft",
    },
  },
  margin: {
    all: "margin",
    block: "marginBlock",
    inline: "marginInline",
    side: {
      top: "marginTop",
      right: "marginRight",
      bottom: "marginBottom",
      left: "marginLeft",
    },
  },
};

/** The site's container and gutter: `paddingInline` values that aren't sizes. */
export const containerValues = ["wrap", "gutter"] as const;
export type ContainerValue = (typeof containerValues)[number];
export const isContainer = (value: unknown): value is ContainerValue =>
  value === "wrap" || value === "gutter";

/** "24px" and "24" are the number 24; anything else is kept as typed. */
export function tidy(value: StyleValue): StyleValue {
  if (typeof value === "number") return value;
  const match = /^(-?\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim());
  return match ? Number(match[1]) : value.trim();
}

/** A shorthand's parts, split on spaces outside brackets. */
export function parts(value: StyleValue): StyleValue[] {
  if (typeof value === "number") return [value];
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value.trim()) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(char) && depth === 0) {
      if (current) out.push(current);
      current = "";
    } else current += char;
  }
  if (current) out.push(current);
  return out.map(tidy);
}

/** One to four values as CSS reads them: top, right, bottom, left. */
export function fromShorthand(value: StyleValue): Sides {
  const [a, b = a, c = a, d = b] = parts(value);
  return { top: a, right: b, bottom: c, left: d };
}

const emptySides = (): Sides => ({
  top: undefined,
  right: undefined,
  bottom: undefined,
  left: undefined,
});

type Shape = { split: boolean; container: ContainerValue | undefined };

/**
 * What one bucket sets, in the order its keys were written (CSS's order),
 * on top of `into` and the shape so far.
 */
function apply(
  map: StyleMap | undefined,
  family: Family,
  into: Sides,
  shape: Shape = { split: false, container: undefined },
): Shape {
  for (const [key, value] of Object.entries(map ?? {})) {
    if (value === undefined || value === "") continue;
    if (key === family.all) {
      Object.assign(into, fromShorthand(value));
      // A shorthand of several values is already one per side.
      shape.split = parts(value).length > 1;
      shape.container = undefined;
    } else if (key === family.block) {
      const [a, b = a] = parts(value);
      into.top = a;
      into.bottom = b;
      shape.split = true;
    } else if (key === family.inline) {
      if (isContainer(value)) {
        shape.container = value;
        into.left = value;
        into.right = value;
      } else {
        const [a, b = a] = parts(value);
        into.left = a;
        into.right = b;
        shape.container = undefined;
        shape.split = true;
      }
    } else
      for (const side of sideNames)
        if (key === family.side[side]) {
          into[side] = tidy(value);
          if (side === "left" || side === "right") shape.container = undefined;
          shape.split = true;
        }
  }
  return shape;
}

export type BoxRead = {
  sides: Sides;
  /** Set side by side, not as one value. */
  split: boolean;
  /** The left and right follow the site container or gutter. */
  container: ContainerValue | undefined;
  /** The sides this breakpoint sets itself (an override below desktop). */
  own: Record<Side, boolean>;
};

/** Padding or margin where the panel is editing: desktop, then narrower. */
export function readBox(
  styles: Styles | undefined,
  breakpoint: Breakpoint,
  kind: BoxKind,
): BoxRead {
  const family = families[kind];
  const sides = emptySides();
  const shape: Shape = { split: false, container: undefined };
  for (const at of breakpoints.slice(0, breakpoints.indexOf(breakpoint) + 1))
    apply(styles?.[at], family, sides, shape);
  const mine = emptySides();
  apply(styles?.[breakpoint], family, mine);
  return {
    sides,
    split: shape.split,
    container: shape.container,
    own: {
      top: mine.top !== undefined,
      right: mine.right !== undefined,
      bottom: mine.bottom !== undefined,
      left: mine.left !== undefined,
    },
  };
}

/**
 * Rewrites a bucket's keys for one family in CSS's widest-first order, so
 * the shorthand never undoes a side written before it.
 */
function order(map: StyleMap, family: Family) {
  const keys = [
    family.all,
    family.block,
    family.inline,
    ...sideNames.map((side) => family.side[side]),
  ];
  const kept = keys.map((key) => [key, map[key]] as const);
  for (const key of keys) delete map[key];
  for (const [key, value] of kept)
    if (value !== undefined && value !== "") map[key] = value;
}

/** Turns this bucket's shorthand and pairs into its four sides. */
function spread(map: StyleMap, family: Family) {
  const mine = emptySides();
  const { container } = apply(map, family, mine);
  delete map[family.all];
  delete map[family.block];
  if (!container) delete map[family.inline];
  for (const side of sideNames) {
    const value = mine[side];
    // The container holds the left and right itself.
    const held = container && (side === "left" || side === "right");
    if (value === undefined || held) delete map[family.side[side]];
    else map[family.side[side]] = value;
  }
}

/**
 * One value for every side, in this bucket. A container on the left and
 * right stays: this bucket's own, or `container`, the one a wider
 * breakpoint gives, which the shorthand would otherwise undo.
 */
export function setAll(
  map: StyleMap,
  kind: BoxKind,
  value: StyleValue | undefined,
  container?: ContainerValue,
) {
  const family = families[kind];
  const own = apply(map, family, emptySides()).container;
  delete map[family.block];
  delete map[family.inline];
  for (const side of sideNames) delete map[family.side[side]];
  if (value === undefined || value === "") {
    delete map[family.all];
    if (own) map[family.inline] = own;
  } else {
    map[family.all] = value;
    const keep = own ?? container;
    if (keep) map[family.inline] = keep;
  }
  order(map, family);
}

/** One side, in this bucket; an unset value goes back to what's wider. */
export function setSide(
  map: StyleMap,
  kind: BoxKind,
  side: Side,
  value: StyleValue | undefined,
) {
  const family = families[kind];
  spread(map, family);
  if (value === undefined || value === "") delete map[family.side[side]];
  else map[family.side[side]] = value;
  order(map, family);
}

/**
 * The site container or gutter on the left and right, or neither. `wider`
 * is what the next wider breakpoint has there: taking that one off needs a
 * value of this bucket's own, and choosing it again needs none.
 */
export function setContainer(
  map: StyleMap,
  value: ContainerValue | undefined,
  wider?: ContainerValue,
) {
  const family = families.padding;
  spread(map, family);
  delete map[family.side.left];
  delete map[family.side.right];
  if (value === wider) delete map[family.inline];
  else map[family.inline] = value ?? 0;
  order(map, family);
}

export const cornerNames = [
  "top left",
  "top right",
  "bottom right",
  "bottom left",
] as const;

/** A radius as its four corners, or null when it isn't plain sizes. */
export function readCorners(
  value: StyleValue | undefined,
): [StyleValue, StyleValue, StyleValue, StyleValue] | null {
  if (value === undefined || value === "") return [0, 0, 0, 0];
  if (typeof value === "string" && value.includes("/")) return null;
  const list = parts(value);
  const [a, b = a, c = a, d = b] = list;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined ||
    list.length > 4
  )
    return null;
  return [a, b, c, d];
}

/** Four corners as one value: a number when they match. */
export function writeCorners(corners: readonly StyleValue[]): StyleValue {
  const css = (value: StyleValue) =>
    typeof value === "number" ? (value === 0 ? "0" : `${value}px`) : value;
  const [a, b, c, d] = corners;
  if (a === b && b === c && c === d) return a ?? 0;
  return corners.map(css).join(" ");
}
