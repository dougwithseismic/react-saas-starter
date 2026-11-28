/*
 * A layer's styles become one class, named after a hash of its CSS, injected
 * once into a single stylesheet before the browser paints. Layers with the
 * same styles share the class. Tablet and phone rules sit in the site's
 * container queries, so the editor's device frames show them too.
 */
import { compileStyles, type Styles } from "@repo/contracts";
import { useInsertionEffect, useMemo } from "react";
import { ssrContext } from "../../../lib/ssr";

const injected = new Set<string>();
let sheet: CSSStyleSheet | null = null;

function styleSheet() {
  if (sheet) return sheet;
  const element = document.createElement("style");
  element.dataset.layers = "";
  document.head.append(element);
  sheet = element.sheet;
  return sheet;
}

// FNV-1a, 32 bits, in base 36: short and stable.
function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Splits compiled CSS into top-level rules for insertRule (which takes one at
 * a time). Values never contain braces, so counting them is enough.
 */
function splitRules(css: string) {
  const rules: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      rules.push(css.slice(start, i + 1));
      start = i + 1;
    }
  }
  return rules;
}

type Compiled = { className: string; css: string };
const compiled = new Map<string, Compiled>();

/** These styles' class and CSS, compiled once per distinct set of styles. */
function compile(styles: Styles | undefined): Compiled {
  const key = JSON.stringify(styles ?? {});
  let hit = compiled.get(key);
  if (!hit) {
    const body = compileStyles(styles ?? {}, ".__");
    const name = body ? `lp-${hash(body)}` : "";
    hit = { className: name, css: body.replaceAll(".__", `.${name}`) };
    compiled.set(key, hit);
  }
  return hit;
}

/** The class for these styles ("" when there are none). */
export function useStyleClass(styles: Styles | undefined) {
  const { className, css } = useMemo(() => compile(styles), [styles]);
  // A server render inlines the styles it used in the page's head.
  const server = ssrContext();
  if (server && css) server.styles.set(className, css);
  useInsertionEffect(() => {
    if (!css || injected.has(className)) return;
    injected.add(className);
    const target = styleSheet();
    if (!target) return;
    for (const rule of splitRules(css)) {
      try {
        target.insertRule(rule, target.cssRules.length);
      } catch {
        // A value the browser can't parse drops that rule only.
      }
    }
  }, [className, css]);
  return className;
}
