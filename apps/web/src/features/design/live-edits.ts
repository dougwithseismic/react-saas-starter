/*
 * Live edits in the workshop (PRD 108, part B): props and tokens changed in
 * the component view, kept in its address until Reset and sent to its
 * frames. Nothing here is saved: a site token is saved only by the tokens
 * panel's Save, through the site styles' own flow.
 *
 * In the address an edit is its JSON, base64url-encoded: only what differs
 * from the state or the stylesheet, so it stays short. Longer than
 * `workshopEditLimit`, it's shown but not kept, and the view says so.
 */
import { siteStylesSchema } from "@repo/contracts";
import { workshopEditLimit } from "./search";
import type { LiveMessage, LiveToken } from "./workshop";

export type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/** An edit as the address keeps it. */
export function encodeEdits(value: Json): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** What the address keeps, read back; null when it's unreadable. */
export function decodeEdits(text: string | undefined): Json | null {
  if (!text) return null;
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * An edit for the address: nothing when there's nothing to keep, and
 * `tooLarge` when it's over the limit (shown, not kept).
 */
export function editsParam(value: Json | null): {
  param: string | undefined;
  tooLarge: boolean;
} {
  if (!value || Object.keys(value).length === 0)
    return { param: undefined, tooLarge: false };
  const param = encodeEdits(value);
  return param.length > workshopEditLimit
    ? { param: undefined, tooLarge: true }
    : { param, tooLarge: false };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The props that differ from `base`, top level: a list changes whole. */
export function propsPatch(base: Json, next: Json): Json {
  const patch: Json = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    if (same(base[key], next[key])) continue;
    // A prop taken away is null: JSON keeps no undefined.
    patch[key] = next[key] === undefined ? null : next[key];
  }
  return patch;
}

/** Plain data only: what JSON keeps and a frame can be sent. */
export function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (value === null) return true;
  if (["string", "boolean"].includes(typeof value)) return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value))
    return value.every((item) => isJsonValue(item, depth + 1));
  return (
    isPlainObject(value) &&
    Object.values(value).every((item) => isJsonValue(item, depth + 1))
  );
}

/* In the frame ------------------------------------------------------ */

const tokenName = /^--[a-z0-9-]+$/i;
// A value can't end the declaration or the rule it's written into.
const tokenValue = /^[^;{}<>\\]{1,300}$/;
const scopes = new Set(["all", "light", "dark"]);

/** A live message as a frame takes it: anything malformed is dropped. */
export function readLiveMessage(data: LiveMessage): {
  props?: LiveMessage["props"];
  tokens: LiveToken[];
  site?: LiveMessage["site"];
} {
  const tokens = Array.isArray(data.tokens)
    ? data.tokens.filter(
        (token) =>
          isPlainObject(token) &&
          scopes.has(token.scope) &&
          typeof token.name === "string" &&
          tokenName.test(token.name) &&
          typeof token.value === "string" &&
          tokenValue.test(token.value),
      )
    : [];
  const props =
    isPlainObject(data.props) &&
    typeof data.props.state === "string" &&
    isPlainObject(data.props.patch) &&
    isJsonValue(data.props.patch)
      ? { state: data.props.state, patch: data.props.patch }
      : undefined;
  const site = data.site ? siteStylesSchema.safeParse(data.site) : null;
  return { props, tokens, site: site?.success ? site.data : undefined };
}

/**
 * The CSS a frame adds for changed tokens. Each beats tokens.css by
 * weight, wherever the sheets sit: a token with one value for both themes
 * (`:root:root`), its light value only while the theme isn't dark, and its
 * dark value over the stylesheet's dark one.
 */
export function liveTokensCss(tokens: readonly LiveToken[]): string {
  const rules: Record<LiveToken["scope"], string[]> = {
    all: [],
    light: [],
    dark: [],
  };
  for (const token of tokens)
    if (tokenName.test(token.name) && tokenValue.test(token.value))
      rules[token.scope].push(`${token.name}:${token.value};`);
  const selectors: Record<LiveToken["scope"], string> = {
    all: ":root:root",
    light: ':root:not([data-theme="dark"])',
    dark: ':root:root[data-theme="dark"]',
  };
  return (["all", "light", "dark"] as const)
    .filter((scope) => rules[scope].length)
    .map((scope) => `${selectors[scope]}{${rules[scope].join("")}}`)
    .join("");
}
