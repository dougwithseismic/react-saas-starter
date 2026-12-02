/*
 * The tokens panel's model (PRD 108, part B): every CSS custom property in
 * the UI kit's tokens.css, grouped by the comments above them, with its
 * light and dark values; and the site's colour styles (PRD 77B). Edits are
 * kept apart from both and sent to the frames; app tokens are only ever
 * copied as CSS, and site colours saved through the site styles' flow.
 */
import {
  hexColorPattern,
  type SiteColorStyle,
  type SiteStyles,
} from "@repo/contracts";
import { isSafeTokenValue, type Json } from "./live-edits";
import type { LiveToken } from "./workshop";

export type TokenKind = "color" | "length" | "number" | "text";

export type AppToken = {
  name: string;
  group: string;
  /** Its value, light; for both themes when it has no `dark`. */
  light: string;
  dark?: string;
  /**
   * In `@theme inline`: Tailwind writes its value into each utility, so
   * the property itself isn't on the page. An alias (`var(--accent)`)
   * edits the token it names; anything else is shown, not edited.
   */
  theme?: boolean;
  alias?: string;
};

/** The theme block's tokens, under one group. */
export const themeGroup = "Tailwind theme";

const blockStart = /(:root\[data-theme="dark"\]|:root|@theme inline)\s*\{/g;
const entry = /\/\*([\s\S]*?)\*\/|(--[\w-]+)\s*:\s*([^;]*);/g;
const aliasOf = /^var\((--[\w-]+)\)$/;

/** A group's name from the comment above it: up to its first colon, comma or bracket. */
function groupName(comment: string) {
  const name = comment
    .replace(/\s+/g, " ")
    .trim()
    .split(/[:,(]/)[0]
    ?.replace(/\.$/, "")
    .trim();
  return name || "Other";
}

/** Every custom property in a tokens.css, in its order. */
export function parseTokens(css: string): AppToken[] {
  const tokens = new Map<string, AppToken>();
  const dark = new Map<string, string>();
  for (const start of css.matchAll(blockStart)) {
    const selector = start[1];
    const from = (start.index ?? 0) + start[0].length;
    const body = css.slice(from, css.indexOf("}", from));
    let group = selector === "@theme inline" ? themeGroup : "Other";
    for (const match of body.matchAll(entry)) {
      if (match[1] !== undefined) {
        if (selector === ":root") group = groupName(match[1]);
        continue;
      }
      const name = match[2] as string;
      const value = (match[3] as string).replace(/\s+/g, " ").trim();
      if (selector === ':root[data-theme="dark"]') dark.set(name, value);
      else if (selector === "@theme inline")
        tokens.set(`theme:${name}`, {
          name,
          group,
          light: value,
          theme: true,
          alias: aliasOf.exec(value)?.[1],
        });
      else tokens.set(name, { name, group, light: value });
    }
  }
  for (const [name, value] of dark) {
    const token = tokens.get(name);
    if (token) token.dark = value;
  }
  return [...tokens.values()];
}

/** The groups, in the order they first appear. */
export function tokenGroups(tokens: readonly AppToken[]) {
  const groups = new Map<string, AppToken[]>();
  for (const token of tokens) {
    const list = groups.get(token.group) ?? [];
    list.push(token);
    groups.set(token.group, list);
  }
  return [...groups].map(([name, list]) => ({ name, tokens: list }));
}

/* Edits ---------------------------------------------------------------- */

/** Edits to the tokens, as the address keeps them. */
export type TokenEdits = {
  /** App tokens: light, or both themes for a token with one value. */
  a?: Record<string, string>;
  /** App tokens' dark values. */
  d?: Record<string, string>;
  /** Site colours by id: light and dark. */
  s?: Record<string, { l?: string; d?: string }>;
};

const tokenName = /^--[\w-]+$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One side of the app token edits, each value checked on its own. */
function appEdits(value: unknown) {
  if (!isRecord(value)) return undefined;
  const kept = Object.entries(value).filter(
    (item): item is [string, string] =>
      tokenName.test(item[0]) &&
      typeof item[1] === "string" &&
      isSafeTokenValue(item[1]),
  );
  return kept.length ? Object.fromEntries(kept) : undefined;
}

const siteColour = (value: unknown) =>
  typeof value === "string" && hexColorPattern.test(value) ? value : undefined;

/**
 * Token edits from the address, one by one: a value that's malformed, or
 * would load a file, is dropped and the others kept.
 */
export function readTokenEdits(value: Json | null): TokenEdits {
  const out: TokenEdits = {};
  const light = appEdits(value?.a);
  const dark = appEdits(value?.d);
  if (light) out.a = light;
  if (dark) out.d = dark;
  if (isRecord(value?.s)) {
    const site: NonNullable<TokenEdits["s"]> = {};
    for (const [id, edit] of Object.entries(value.s)) {
      if (id.length > 60 || !isRecord(edit)) continue;
      const l = siteColour(edit.l);
      const d = siteColour(edit.d);
      if (l !== undefined || d !== undefined)
        site[id] = {
          ...(l !== undefined && { l }),
          ...(d !== undefined && { d }),
        };
    }
    if (Object.keys(site).length) out.s = site;
  }
  return out;
}

/**
 * A value typed for a token, tidied: a trailing `;` is let go, and one
 * that would break out of its declaration or load a file is refused, with
 * the reason. Empty puts the token back.
 */
export function tidyTokenValue(
  typed: string,
): { value: string; error?: undefined } | { error: string } {
  const value = typed.trim().replace(/[\s;]+$/, "");
  if (!value) return { value };
  if (value.length > 300) return { error: "Up to 300 characters" };
  if (/[;{}<>\\]/.test(value)) return { error: "Can't hold ; { } < > or \\" };
  if (!isSafeTokenValue(value)) return { error: "Can't load a file (url)" };
  return { value };
}

/** Edits with empty parts left out, or null when there are none. */
export function compactEdits(edits: TokenEdits): TokenEdits | null {
  const out: TokenEdits = {};
  if (edits.a && Object.keys(edits.a).length) out.a = edits.a;
  if (edits.d && Object.keys(edits.d).length) out.d = edits.d;
  const site = Object.fromEntries(
    Object.entries(edits.s ?? {}).filter(
      ([, value]) => value.l !== undefined || value.d !== undefined,
    ),
  );
  if (Object.keys(site).length) out.s = site;
  return Object.keys(out).length ? out : null;
}

/** Which half of the edits a token's value in `theme` lives in. */
export const editSide = (token: AppToken, theme: "light" | "dark") =>
  theme === "dark" && token.dark !== undefined ? "d" : "a";

/** The token whose value an edit to `token` changes: an alias's target. */
export function editTarget(
  token: AppToken,
  byName: ReadonlyMap<string, AppToken>,
): AppToken | null {
  if (!token.theme) return token;
  return token.alias ? (byName.get(token.alias) ?? null) : null;
}

/** Every token's value in a theme, edits included, by name. */
export function themeValues(
  tokens: readonly AppToken[],
  theme: "light" | "dark",
  edits: TokenEdits,
) {
  const values = new Map<string, string>();
  for (const token of tokens) {
    if (token.theme) continue;
    const own = theme === "dark" ? (token.dark ?? token.light) : token.light;
    values.set(token.name, edits[editSide(token, theme)]?.[token.name] ?? own);
  }
  return values;
}

/** A value with its `var()` chain followed, as far as it goes. */
export function resolveValue(
  value: string,
  values: ReadonlyMap<string, string>,
  depth = 0,
): string {
  const match = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(value.trim());
  if (!match || depth > 10) return value;
  const next = values.get(match[1] as string);
  if (next === undefined) return match[2] ?? value;
  return resolveValue(next, values, depth + 1);
}

const colorValue =
  /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(.+\)|transparent|white|black)$/i;
const lengthValue = /^(-?\d*\.?\d+)(px|rem|em|ms|s|%|vh|vw|dvh)$/;
const numberValue = /^-?\d*\.?\d+$/;

/** How a token's value is edited: a colour picker, a number, or text. */
export function tokenKind(resolved: string): TokenKind {
  if (colorValue.test(resolved)) return "color";
  if (lengthValue.test(resolved)) return "length";
  if (numberValue.test(resolved)) return "number";
  return "text";
}

/** A length's number and unit. */
export function splitLength(value: string) {
  const match = lengthValue.exec(value);
  return match ? { amount: Number(match[1]), unit: match[2] as string } : null;
}

/** The changed tokens, as a frame takes them. */
export function liveTokens(
  tokens: readonly AppToken[],
  edits: TokenEdits,
): LiveToken[] {
  const byName = new Map(
    tokens.filter((token) => !token.theme).map((token) => [token.name, token]),
  );
  const out: LiveToken[] = [];
  for (const [name, value] of Object.entries(edits.a ?? {})) {
    const token = byName.get(name);
    if (token)
      out.push({
        scope: token.dark === undefined ? "all" : "light",
        name,
        value,
      });
  }
  for (const [name, value] of Object.entries(edits.d ?? {}))
    if (byName.get(name)?.dark !== undefined)
      out.push({ scope: "dark", name, value });
  return out;
}

/** Only the changed lines, as CSS to paste into tokens.css. */
export function changedTokensCss(
  tokens: readonly AppToken[],
  edits: TokenEdits,
): string {
  const lines = (side: "a" | "d") =>
    tokens
      .filter(
        (token) => !token.theme && edits[side]?.[token.name] !== undefined,
      )
      .filter((token) => side === "a" || token.dark !== undefined)
      .map((token) => `  ${token.name}: ${edits[side]?.[token.name]};`);
  const light = lines("a");
  const dark = lines("d");
  const blocks: string[] = [];
  if (light.length) blocks.push(`:root {\n${light.join("\n")}\n}`);
  if (dark.length)
    blocks.push(`:root[data-theme="dark"] {\n${dark.join("\n")}\n}`);
  return blocks.length ? `${blocks.join("\n\n")}\n` : "";
}

/* Site colours ---------------------------------------------------------- */

/** The site's styles with its colour edits. */
export function withSiteEdits(
  styles: SiteStyles,
  edits: TokenEdits["s"],
): SiteStyles {
  if (!edits || !Object.keys(edits).length) return styles;
  return {
    ...styles,
    colors: styles.colors.map((color): SiteColorStyle => {
      const edit = edits[color.id];
      if (!edit) return color;
      return {
        ...color,
        light: edit.l ?? color.light,
        dark: edit.d ?? color.dark,
      };
    }),
  };
}

/** How many tokens an edit changes. */
export const editCount = (edits: TokenEdits) =>
  Object.keys(edits.a ?? {}).length +
  Object.keys(edits.d ?? {}).length +
  Object.values(edits.s ?? {}).reduce(
    (sum, value) => sum + (value.l ? 1 : 0) + (value.d ? 1 : 0),
    0,
  );
