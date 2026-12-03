/*
 * A layer's styles become one class, named after a hash of its CSS, injected
 * once into a single stylesheet before the browser paints. Layers with the
 * same styles share the class. Tablet and phone rules sit in the site's
 * container queries, so the editor's device frames show them too. Visitors
 * get the layer's states and scroll effect (PRD 79); the editor's canvas
 * shows the layer at rest, or the selected one in the state or effect its
 * Style panel is previewing.
 */
import { useNode } from "@craftjs/core";
import {
  compileStyles,
  type Styles,
  type StyleView,
  stateGroupClass,
  stateGroupPattern,
} from "@repo/contracts";
import {
  createContext,
  useContext,
  useInsertionEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { ssrContext } from "../../../lib/ssr";
import { useEditing, useStill } from "../kit/motion";

/**
 * The layer the editor previews in a state or effect, and which. `id` "*"
 * is every layer on the canvas: a component's whole state (PRD 78, part B).
 */
export type StylePreview = { id: string; view: StyleView } | null;
export const everyLayer = "*";

/**
 * Where the editor keeps its preview. Each layer subscribes to whether it is
 * the one previewed, so a new selection re-renders the two layers it
 * concerns, not every layer on the page.
 */
export function createStylePreview() {
  let current: StylePreview = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next: StylePreview) {
      if (next?.id === current?.id && next?.view === current?.view) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type StylePreviewStore = ReturnType<typeof createStylePreview>;
/** The editor's preview store (visitors never have one). */
export const StylePreviewContext = createContext<StylePreviewStore | null>(
  null,
);
const unsubscribed = () => () => {};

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

/**
 * These styles' class and CSS as drawn in `view`, compiled once per distinct
 * set of styles and view. The class is a hash of the CSS. A scroll effect
 * only shows live or in its preview, so the canvas and the states leave it
 * out of the key; where it shows, its keyframes are named after the class,
 * so the CSS is compiled again under it.
 */
function compile(styles: Styles | undefined, view: StyleView): Compiled {
  const scrolls = view === "live" || view === "scroll";
  const { scroll, ...still } = styles ?? {};
  const source: Styles = scrolls ? (styles ?? {}) : still;
  const key = `${view}:${JSON.stringify(source)}`;
  let hit = compiled.get(key);
  if (!hit) {
    const body = compileStyles(source, ".__", view);
    const name = body ? `lp-${hash(body)}` : "";
    const css = !name
      ? ""
      : scrolls && scroll
        ? compileStyles(source, `.${name}`, view)
        : body.replaceAll(".__", `.${name}`);
    hit = { className: name, css };
    compiled.set(key, hit);
  }
  return hit;
}

/**
 * The class for these styles ("" when there are none). A still preview
 * (StillMotion) draws them as the canvas does, with no scroll effect.
 */
export function useStyleClass(styles: Styles | undefined) {
  const editing = useEditing();
  const still = useStill();
  const store = useContext(StylePreviewContext);
  const { id } = useNode();
  const previewed = useSyncExternalStore(
    store?.subscribe ?? unsubscribed,
    () => {
      const preview = store?.get();
      return preview?.id === id || preview?.id === everyLayer
        ? preview.view
        : null;
    },
    () => null,
  );
  return useCompiledClass(
    styles,
    editing ? (previewed ?? "canvas") : still ? "canvas" : "live",
  );
}

/**
 * The class for these styles drawn in `view`, outside a layer: an
 * overlay's frame (PRD 88), whose styles are its root layer's. A state
 * group (PRD 78, part B) carries its group's class too, which the rules of
 * the layers that play with it name.
 */
export function useCompiledClass(styles: Styles | undefined, view: StyleView) {
  const { className, css } = useMemo(
    () => compile(styles, view),
    [styles, view],
  );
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
  const group = styles?.group;
  return typeof group === "string" && stateGroupPattern.test(group)
    ? `${className} ${stateGroupClass(group)}`.trim()
    : className;
}
