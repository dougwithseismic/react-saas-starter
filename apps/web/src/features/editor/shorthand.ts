/*
 * A border and a shadow as the Style panel edits them (PRD 130, part C): the
 * CSS a layer holds ("1px solid var(--line)", "0 8px 24px rgb(0 0 0 / 0.12)")
 * read into its parts and written back. A value that isn't that plain shape
 * (two shadows, a border with no width) reads as null, and the panel then
 * shows it as typed.
 */
import {
  type Breakpoint,
  breakpoints,
  type StyleMap,
  type Styles,
  type StyleValue,
} from "@repo/contracts";
import { parts } from "./box-sides";

export const borderStyles = ["solid", "dashed", "dotted", "double"] as const;
export type BorderStyle = (typeof borderStyles)[number];
export type Border = { width: number; style: BorderStyle; color: string };

/** Nothing set, or set to nothing. */
export const isNone = (value: StyleValue | undefined) =>
  value === undefined || value === "" || value === "none" || value === 0;

const px = (token: StyleValue) => {
  if (typeof token === "number") return token;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(token);
  return match ? Number(match[1]) : null;
};
const css = (value: number) => (value === 0 ? "0" : `${value}px`);

/** A width, a line style and a colour, in any order; else null. */
export function readBorder(value: StyleValue | undefined): Border | null {
  if (isNone(value) || typeof value !== "string") return null;
  let width: number | undefined;
  let style: BorderStyle | undefined;
  let color: string | undefined;
  for (const token of parts(value)) {
    const number = px(token);
    if (number !== null && width === undefined && number >= 0) width = number;
    else if (
      typeof token === "string" &&
      style === undefined &&
      (borderStyles as readonly string[]).includes(token)
    )
      style = token as BorderStyle;
    else if (typeof token === "string" && color === undefined) color = token;
    else return null;
  }
  if (width === undefined || style === undefined || color === undefined)
    return null;
  return { width, style, color };
}

export const writeBorder = ({ width, style, color }: Border) =>
  `${css(width)} ${style} ${color}`;

export type Shadow = {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  inset: boolean;
};

/** Splits on commas outside brackets: a shadow list's layers. */
function layers(value: string) {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      out.push(current);
      current = "";
    } else current += char;
  }
  out.push(current);
  return out.map((each) => each.trim()).filter(Boolean);
}

/** One shadow: two to four lengths, a colour, and maybe `inset`; else null. */
export function readShadow(value: StyleValue | undefined): Shadow | null {
  if (isNone(value) || typeof value !== "string") return null;
  const list = layers(value);
  if (list.length !== 1) return null;
  const lengths: number[] = [];
  let color: string | undefined;
  let inset = false;
  for (const token of parts(list[0] ?? "")) {
    const number = px(token);
    if (number !== null && color === undefined && lengths.length < 4)
      lengths.push(number);
    else if (token === "inset" && !inset) inset = true;
    else if (typeof token === "string" && color === undefined) color = token;
    else return null;
  }
  const [x, y, blur = 0, spread = 0] = lengths;
  if (x === undefined || y === undefined || color === undefined || blur < 0)
    return null;
  return { x, y, blur, spread, color, inset };
}

export const writeShadow = ({ x, y, blur, spread, color, inset }: Shadow) =>
  `${inset ? "inset " : ""}${css(x)} ${css(y)} ${css(blur)}${
    spread === 0 ? "" : ` ${css(spread)}`
  } ${color}`;

export const borderSideKeys = [
  "borderTop",
  "borderRight",
  "borderBottom",
  "borderLeft",
] as const;
type FourSides = [
  StyleValue | undefined,
  StyleValue | undefined,
  StyleValue | undefined,
  StyleValue | undefined,
];

/**
 * Each side's border as CSS draws it at a breakpoint: the buckets from
 * desktop down to it, their keys in the order they were written, `border`
 * setting all four and a side's key its own.
 */
export function resolveBorderSides(
  styles: Styles | undefined,
  breakpoint: Breakpoint | null,
): FourSides {
  const sides: FourSides = [undefined, undefined, undefined, undefined];
  if (!breakpoint) return sides;
  for (const at of breakpoints.slice(0, breakpoints.indexOf(breakpoint) + 1))
    for (const [key, value] of Object.entries(styles?.[at] ?? {})) {
      if (value === undefined || value === "") continue;
      if (key === "border") sides.fill(value);
      else {
        const index = (borderSideKeys as readonly string[]).indexOf(key);
        if (index >= 0) sides[index] = value;
      }
    }
  return sides;
}

/**
 * The sides as the panel edits them: one border (a colour, a width and a
 * line) on some of them. "none" with no border anywhere, and null when the
 * sides differ or one is typed some other way.
 */
export function readBorderSides(
  sides: readonly (StyleValue | undefined)[],
): { border: Border; on: boolean[] } | "none" | null {
  const on = sides.map((value) => !isNone(value));
  if (!on.some(Boolean)) return "none";
  const parsed = sides.map((value) =>
    isNone(value) ? null : readBorder(value),
  );
  const first = parsed.find((border) => border !== null);
  if (
    !first ||
    parsed.some(
      (border, index) =>
        on[index] && (!border || writeBorder(border) !== writeBorder(first)),
    )
  )
    return null;
  return { border: first, on };
}

/**
 * Writes one border on the sides that are on into a bucket. `wider` is what
 * the breakpoints above give each side: with a border up there, this
 * bucket says "none" first and then its own sides, so a side turned off
 * here is off whatever is inherited.
 */
export function writeBorderSides(
  map: StyleMap,
  border: Border | null,
  on: readonly boolean[],
  wider: readonly (StyleValue | undefined)[],
) {
  delete map.border;
  for (const key of borderSideKeys) delete map[key];
  const any = border !== null && on.some(Boolean);
  const all = border !== null && on.every(Boolean);
  const inherits = wider.some((value) => !isNone(value));
  if (!any) {
    if (inherits) map.border = "none";
    return;
  }
  const css = writeBorder(border);
  if (all) {
    map.border = css;
    return;
  }
  if (inherits) map.border = "none";
  borderSideKeys.forEach((key, index) => {
    if (on[index]) map[key] = css;
  });
}
