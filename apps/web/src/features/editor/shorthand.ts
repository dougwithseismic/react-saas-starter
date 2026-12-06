/*
 * A border and a shadow as the Style panel edits them (PRD 130, part C): the
 * CSS a layer holds ("1px solid var(--line)", "0 8px 24px rgb(0 0 0 / 0.12)")
 * read into its parts and written back. A value that isn't that plain shape
 * (two shadows, a border with no width) reads as null, and the panel then
 * shows it as typed.
 */
import type { StyleValue } from "@repo/contracts";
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
