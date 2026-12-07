/**
 * Landing on a setting (PRD 139). The command bar opens a settings page with
 * `?find=<key>`; the field marked `data-find="<key>"` (a `Field` or
 * `SettingsCard` with `find`) scrolls into view, takes focus and glows for a
 * moment. A key that isn't on the page in time lands on the nearest one it
 * falls under: `consent.text` on `consent`. A `new.*` key presses its button
 * and leaves the address, so a reload doesn't press it again.
 */
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";

export const findParam = "find";
/** How long the glow stays, in ms (the CSS animation is a little shorter). */
export const foundFor = 2000;
/**
 * How long a page may take to draw the field; after it, a key that isn't
 * there settles for the one it falls under.
 */
const waitFor = 5000;
const every = 100;

const landEvent = "admin-search:land";

/** Keys are names with dots: anything else in the address finds nothing. */
const keyPattern = /^[A-Za-z0-9][\w.-]*$/;

/** Not hidden, or on a closed tab; a browser without the check sees all. */
function shown(element: Element) {
  return typeof element.checkVisibility === "function"
    ? element.checkVisibility()
    : true;
}

/** The shown element a key marks, if it's on the page. */
function marked(root: ParentNode, key: string): HTMLElement | null {
  if (!keyPattern.test(key)) return null;
  for (const element of root.querySelectorAll<HTMLElement>(
    `[data-find="${key}"]`,
  ))
    if (shown(element)) return element;
  return null;
}

/**
 * The element a key marks, or with `nearest` the closest one it falls
 * under (`newsletter.domain` → `newsletter`).
 */
export function findTarget(
  root: ParentNode,
  key: string,
  nearest = true,
): HTMLElement | null {
  const exact = marked(root, key);
  if (exact || !nearest) return exact;
  let current = key;
  for (let dot = current.lastIndexOf("."); dot > 0; ) {
    current = current.slice(0, dot);
    const element = marked(root, current);
    if (element) return element;
    dot = current.lastIndexOf(".");
  }
  return null;
}

// A styled radio or checkbox keeps a hidden native input beside it for forms
// (aria-hidden): the visible one takes focus.
const controls = [
  'input[type="radio"]:checked:not(:disabled):not([aria-hidden="true"])',
  '[role="radio"][aria-checked="true"]',
  'input:not([type="hidden"]):not([type="radio"]):not(:disabled):not([aria-hidden="true"]), textarea:not(:disabled), select:not(:disabled), [role="switch"], [role="checkbox"], [role="combobox"]',
  'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
];

/** The control to focus in what was found: its value first, then a button. */
export function controlOf(element: HTMLElement): HTMLElement | null {
  if (element.matches(controls.join(", "))) return element;
  for (const selector of controls)
    for (const control of element.querySelectorAll<HTMLElement>(selector))
      if (shown(control)) return control;
  return null;
}

const reduced = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Keys that only modify another: holding one isn't typing. */
const modifiers = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

/**
 * Scroll to, focus and mark what a key names. Returns a stop. It looks for
 * the field itself for the whole wait, showing the card it falls under in
 * the meantime, and settles for that card only when the wait is over. Once
 * the person types or clicks, it leaves the page to them.
 */
export function land(
  key: string,
  {
    root = document,
    onPress,
  }: { root?: ParentNode; onPress?: () => void } = {},
): () => void {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let glow: ReturnType<typeof setTimeout> | undefined;
  let found: HTMLElement | null = null;
  let shown: HTMLElement | null = null;
  const motion = (): ScrollBehavior => (reduced() ? "auto" : "smooth");
  const waiting = () => Date.now() - started < waitFor;

  // Listening from the window's capture: the key or click that chose the
  // setting has passed it already, so only the next one counts.
  function leave(event: Event) {
    if (event instanceof KeyboardEvent && modifiers.has(event.key)) return;
    clearTimeout(timer);
    unlisten();
  }
  const listened = ["keydown", "pointerdown"] as const;
  for (const type of listened)
    window.addEventListener(type, leave, { capture: true });
  function unlisten() {
    for (const type of listened)
      window.removeEventListener(type, leave, { capture: true });
  }

  function arrive(element: HTMLElement) {
    found = element;
    element.scrollIntoView({ block: "center", behavior: motion() });
    if (key.startsWith("new.")) {
      unlisten();
      element.click();
      onPress?.();
      return;
    }
    element.setAttribute("data-found", "");
    glow = setTimeout(() => element.removeAttribute("data-found"), foundFor);
    focus(element);
  }
  // A card can be on the page before its fields are (they're loading): it
  // glows at once, and its field takes focus when it's drawn.
  function focus(element: HTMLElement, late = false) {
    const control = controlOf(element);
    if (control) {
      unlisten();
      control.focus({ preventScroll: true });
      // Drawn late, the field may have pushed itself out of view.
      const box = control.getBoundingClientRect();
      if (late && (box.bottom > window.innerHeight || box.top < 0))
        control.scrollIntoView({ block: "center", behavior: motion() });
      return;
    }
    if (element.isConnected && waiting())
      timer = setTimeout(() => focus(element, true), every);
    else unlisten();
  }
  function look() {
    const exact = findTarget(root, key, false);
    if (exact) return arrive(exact);
    const nearest = findTarget(root, key);
    if (!waiting()) {
      if (nearest) arrive(nearest);
      else unlisten();
      return;
    }
    // Meanwhile the card it's on comes into view, unmarked.
    if (nearest && nearest !== shown && !key.startsWith("new.")) {
      shown = nearest;
      nearest.scrollIntoView({ block: "center", behavior: motion() });
    }
    timer = setTimeout(look, every);
  }
  look();
  return () => {
    clearTimeout(timer);
    clearTimeout(glow);
    unlisten();
    found?.removeAttribute("data-found");
  };
}

/** Ask the page to land again on the key its address already names. */
export function landAgain(key: string) {
  window.dispatchEvent(new CustomEvent(landEvent, { detail: key }));
}

/**
 * Lands on `?find=` whenever the page or the key changes, and when the
 * command bar picks the place already open. Mounted once, in the admin shell.
 */
export function useLandOnSetting() {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const key = new URLSearchParams(searchStr).get(findParam);
  // The page counts as well as the key: the same key on another page lands.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname re-runs it
  useEffect(() => {
    function leave() {
      const { pathname, searchStr, hash } = router.state.location;
      const params = new URLSearchParams(searchStr);
      params.delete(findParam);
      const search = params.toString();
      void router.navigate({
        href: `${pathname}${search ? `?${search}` : ""}${hash ? `#${hash}` : ""}`,
        replace: true,
      });
    }
    let stop: (() => void) | undefined;
    function start(find: string) {
      stop?.();
      stop = land(find, { onPress: leave });
    }
    // Not again for a tab or a filter changing beside the key.
    if (key) start(key);
    function again(event: Event) {
      const find = (event as CustomEvent<string>).detail;
      if (find) start(find);
    }
    window.addEventListener(landEvent, again);
    return () => {
      window.removeEventListener(landEvent, again);
      stop?.();
    };
  }, [key, pathname, router]);
}
