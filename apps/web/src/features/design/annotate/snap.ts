/*
 * Where a note's pin goes (PRD 111): the element under the pointer, snapped
 * to the nearest component boundary around it (a button, a card, a field, a
 * heading) and named for it, with a path of child indexes from its state's
 * root, so the pin finds it again at any width. A frame drawing every state
 * has a root per state (`[data-workshop-cell]`); any other frame's root is
 * the component it draws.
 */

import { annotationPathPattern } from "@repo/contracts";

/**
 * What a path doesn't count: a state's name above it in a frame of every
 * state, and the styles a frame puts beside what it draws, so a path reads
 * the same in the workshop's frame and in compare's.
 */
const unseen = new Set(["STYLE", "SCRIPT", "LINK", "TEMPLATE", "NOSCRIPT"]);
const skipped = (element: Element) =>
  element.hasAttribute("data-workshop-label") ||
  unseen.has(element.tagName.toUpperCase());

/** What drew a component, as named roles and tags read. */
const tagNames: Record<string, string> = {
  BUTTON: "Button",
  A: "Link",
  IMG: "Image",
  PICTURE: "Image",
  VIDEO: "Video",
  SVG: "Icon",
  INPUT: "Field",
  SELECT: "Field",
  TEXTAREA: "Field",
  LABEL: "Label",
  H1: "Heading",
  H2: "Heading",
  H3: "Heading",
  H4: "Heading",
  H5: "Heading",
  H6: "Heading",
  P: "Text",
  LI: "List item",
  UL: "List",
  OL: "List",
  TABLE: "Table",
  FORM: "Form",
  NAV: "Navigation",
  HEADER: "Header",
  FOOTER: "Footer",
  DIALOG: "Dialog",
};
const roleNames: Record<string, string> = {
  button: "Button",
  link: "Link",
  checkbox: "Checkbox",
  switch: "Switch",
  tab: "Tab",
  tablist: "Tabs",
  dialog: "Dialog",
  menu: "Menu",
  menuitem: "Menu item",
  alert: "Alert",
  status: "Status",
};

/** A class that names a part: `pages-price-card` reads "Price card". */
const partClass =
  /(?:^|-)(card|btn|button|badge|chip|tag|tile|banner|cta|hero|nav|menu|tab|tabs|field|input|avatar|alert|toast|dialog|modal|sheet|panel|toolbar|price|plan|feature|logo|icon|quote|stat)(?:$|-)/;
const sitePrefix = /^(?:pages|site|fr|ui|co|st)-/;

const words = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .trim()
    .toLowerCase();
const sentence = (value: string) => {
  const text = words(value);
  return text ? text[0]?.toUpperCase() + text.slice(1) : "";
};
const clip = (value: string) => value.slice(0, 80);

/**
 * What an element is called as a component, or null when it's only a
 * wrapper. Slots (`data-slot`) and button-like classes come first, then
 * roles, then tags.
 */
export function nameOf(element: Element): string | null {
  const slot = element.getAttribute("data-slot");
  if (slot) return clip(sentence(slot));
  const classes = Array.from(element.classList);
  if (classes.some((name) => /(?:^|-)(btn|button)(?:$|-)/.test(name)))
    return "Button";
  const role = element.getAttribute("role");
  if (role && roleNames[role]) return roleNames[role];
  const tag = tagNames[element.tagName.toUpperCase()];
  if (tag) return tag;
  const part = classes.find((name) => partClass.test(name));
  if (part) return clip(sentence(part.replace(sitePrefix, "")));
  return null;
}

/** The root a pin's path starts from, and the state it's drawn in. */
export function rootOf(element: Element): {
  root: Element;
  state: string | null;
} {
  const cell = element.closest("[data-workshop-cell]");
  if (cell)
    return { root: cell, state: cell.getAttribute("data-workshop-cell") };
  const frame =
    element.closest("[data-workshop-frame]") ??
    element.closest("#main-content") ??
    element.ownerDocument.body;
  return { root: frame, state: null };
}

/** An element's children that count for a path: its state's label doesn't. */
const counted = (parent: Element) =>
  Array.from(parent.children).filter((child) => !skipped(child));

/** Child indexes from `root` down to `element`: `0.2.1`, or "" for the root. */
export function elementPath(root: Element, element: Element): string {
  const steps: number[] = [];
  let at: Element | null = element;
  while (at && at !== root) {
    const parent: Element | null = at.parentElement;
    if (!parent) return "";
    steps.unshift(counted(parent).indexOf(at));
    at = parent;
  }
  if (at !== root || steps.some((step) => step < 0 || step > 9999)) return "";
  return steps.slice(0, 41).join(".");
}

/** The element a path leads to from `root`, or null once it's gone. */
export function resolvePath(root: Element, path: string): Element | null {
  if (!annotationPathPattern.test(path)) return null;
  if (path === "") return root;
  let at: Element | undefined = root;
  for (const step of path.split(".")) {
    at = at ? counted(at)[Number(step)] : undefined;
    if (!at) return null;
  }
  return at ?? null;
}

/** The root in a frame's document for a state (null: the frame's only root). */
export function stateRoot(document: Document, state: string | null) {
  if (state !== null) {
    const cell = document.querySelector(
      `[data-workshop-cell="${CSS.escape(state)}"]`,
    );
    if (cell) return cell;
  }
  // A frame of one state still has its cell; a component's frame has none.
  const cells = document.querySelectorAll("[data-workshop-cell]");
  if (cells.length === 1 && state === null) return cells[0] ?? null;
  if (cells.length) return null;
  return (
    document.querySelector("[data-workshop-frame]") ??
    document.querySelector("#main-content") ??
    document.body
  );
}

export type Snapped = {
  /** The component the pin snapped to. */
  element: Element;
  name: string;
  path: string;
  root: Element;
  state: string | null;
};

/**
 * The component under the pointer: the nearest named element at or above
 * `target`, inside its state's root. With none, the whole component, named
 * `fallback` (the component's own name).
 */
export function snap(target: Element, fallback: string): Snapped {
  const { root, state } = rootOf(target);
  let at: Element | null = target;
  while (at && at !== root && root.contains(at)) {
    const name = nameOf(at);
    if (name && !skipped(at))
      return { element: at, name, path: elementPath(root, at), root, state };
    at = at.parentElement;
  }
  // The component itself: the first thing its root draws.
  const whole = counted(root)[0] ?? root;
  return {
    element: whole,
    name: clip(fallback) || "Component",
    path: elementPath(root, whole),
    root,
    state,
  };
}
