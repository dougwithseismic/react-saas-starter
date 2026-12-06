/*
 * The editor's shortcuts (PRD 77, part A), one table for the keys, the
 * shortcuts sheet, the quick actions and the menus. "mod" is ⌘ on a Mac and
 * Ctrl elsewhere; keys held with ⌥ match by position, since ⌥ changes the
 * letter a Mac types.
 */
import { isMac } from "../../lib/platform";

export type ShortcutId =
  | "undo"
  | "redo"
  | "save"
  | "copy"
  | "cut"
  | "paste"
  | "duplicate"
  | "delete"
  | "group"
  | "ungroup"
  | "rename"
  | "lock"
  | "hide"
  | "copyStyle"
  | "pasteStyle"
  | "selectPrevious"
  | "selectNext"
  | "selectChild"
  | "selectParent"
  | "moveUp"
  | "moveDown"
  | "zoomIn"
  | "zoomOut"
  | "zoomFit"
  | "zoom100"
  | "palette"
  | "sheet"
  | "createComponent"
  | "detach";

type Key = string;
export type Shortcut = {
  id: ShortcutId | null;
  label: string;
  /** Each way to press it, as keys: "mod", "alt", "shift", then the key. */
  keys: readonly (readonly Key[])[];
};
export type ShortcutGroup = { title: string; items: readonly Shortcut[] };

const at = (id: ShortcutId, label: string, ...keys: Key[][]): Shortcut => ({
  id,
  label,
  keys,
});
const shown = (label: string, ...keys: Key[][]): Shortcut => ({
  id: null,
  label,
  keys,
});

/** Every shortcut, grouped as the sheet lists them. */
export const shortcutGroups: readonly ShortcutGroup[] = [
  {
    title: "Edit",
    items: [
      at("undo", "Undo", ["mod", "Z"]),
      at("redo", "Redo", ["shift", "mod", "Z"]),
      at("copy", "Copy", ["mod", "C"]),
      at("cut", "Cut", ["mod", "X"]),
      at("paste", "Paste", ["mod", "V"]),
      at("copyStyle", "Copy style", ["alt", "mod", "C"]),
      at("pasteStyle", "Paste style", ["alt", "mod", "V"]),
      at("duplicate", "Duplicate", ["mod", "D"]),
      at("delete", "Delete", ["⌫"]),
      at("save", "Save now", ["mod", "S"]),
    ],
  },
  {
    title: "Layers",
    items: [
      at("group", "Group in a stack", ["alt", "mod", "G"]),
      at("ungroup", "Ungroup", ["alt", "shift", "mod", "G"]),
      at("rename", "Rename", ["F2"]),
      at("lock", "Lock or unlock", ["shift", "mod", "L"]),
      at("hide", "Hide or show", ["shift", "mod", "H"]),
      at("moveUp", "Move up", ["alt", "↑"]),
      at("moveDown", "Move down", ["alt", "↓"]),
    ],
  },
  {
    title: "Components",
    items: [
      at("createComponent", "Create component", ["alt", "mod", "K"]),
      at("detach", "Detach instance", ["alt", "mod", "B"]),
      shown("Edit component", ["Double-click an instance"]),
    ],
  },
  {
    title: "Select",
    items: [
      at("selectPrevious", "Previous layer", ["↑"]),
      at("selectNext", "Next layer", ["↓"]),
      at("selectChild", "First layer inside", ["↵"]),
      at("selectParent", "Parent layer", ["Esc"]),
      shown("Add or remove on the canvas", ["shift", "Click"]),
      shown("Add or remove in Layers", ["mod", "Click"]),
      shown("Select a range in Layers", ["shift", "Click"]),
      shown("Select an area", ["Drag the empty canvas"]),
    ],
  },
  {
    title: "View",
    items: [
      at("zoomIn", "Zoom in", ["mod", "+"]),
      at("zoomOut", "Zoom out", ["mod", "-"]),
      at("zoomFit", "Zoom to fit", ["mod", "0"]),
      at("zoom100", "Zoom to 100%", ["mod", "1"]),
      shown("Zoom around the pointer", ["mod", "Scroll"], ["Pinch"]),
      shown("Pan", ["Space", "Drag"], ["Middle-drag"]),
      shown("Leave preview", ["Esc"]),
    ],
  },
  {
    title: "Editor",
    items: [
      at("palette", "Quick actions", ["mod", "K"]),
      at("sheet", "Keyboard shortcuts", ["?"]),
      shown("Comment mode", ["C"]),
    ],
  },
];

const byId = new Map(
  shortcutGroups
    .flatMap((group) => group.items)
    .filter((item) => item.id)
    .map((item) => [item.id as ShortcutId, item]),
);
export const shortcut = (id: ShortcutId) => byId.get(id) as Shortcut;

/** For the shell and the menus, which already take it from here. */
export { isMac };

// Zoom out shows a minus sign, which reads as one beside "+".
const macKeys: Record<string, string> = {
  mod: "⌘",
  shift: "⇧",
  alt: "⌥",
  "-": "−",
};
const otherKeys: Record<string, string> = {
  mod: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  "⌫": "Delete",
  "↵": "Enter",
  "-": "−",
};

/** One way to press a shortcut, as the keys to show: ⌥⌘G, or Ctrl, Alt, G. */
export function keyLabels(keys: readonly Key[], mac = isMac()): string[] {
  if (!mac) {
    // Elsewhere modifiers lead in the usual order: Ctrl+Alt+Shift+G.
    const order = ["mod", "alt", "shift"];
    const rank = (key: Key) =>
      order.includes(key as string)
        ? order.indexOf(key as string)
        : order.length;
    return [...keys]
      .sort((a, b) => rank(a) - rank(b))
      .map((key) => otherKeys[key] ?? key);
  }
  const labels = keys.map((key) => macKeys[key] ?? key);
  // A Mac shows its modifiers as one run of symbols: ⌥⇧⌘G.
  const modifiers = labels.filter((_, index) =>
    ["mod", "shift", "alt"].includes(keys[index] as string),
  );
  const rest = labels.filter(
    (_, index) => !["mod", "shift", "alt"].includes(keys[index] as string),
  );
  return modifiers.length > 0 && rest.length > 0
    ? [`${modifiers.join("")}${rest[0]}`, ...rest.slice(1)]
    : labels;
}

/**
 * A shortcut's first way to press it, as one string for a menu or tooltip:
 * ⌘C or Ctrl+C. Off a Mac a symbol or digit stands apart (Ctrl +, Ctrl −,
 * Ctrl 0), so "+" is never the joint and the key at once.
 */
export function shortcutText(id: ShortcutId, mac = isMac()): string {
  const labels = keyLabels(shortcut(id).keys[0] ?? [], mac);
  if (mac) return labels.join(" ");
  const last = labels.at(-1) ?? "";
  return labels.join(/^[a-z]/i.test(last) ? "+" : " ");
}

/**
 * Whether a key press is `key`. It goes by what the key types, so a German
 * keyboard's Ctrl+Y (where an English one has Z) isn't undo. Where the key
 * sits counts only with ⌥ held (a Mac's ⌥ types symbols instead) or when it
 * types no plain character: a Cyrillic layout, say, or a dead key.
 */
const pressed = (event: KeyboardEvent, key: string, code: string) => {
  if (event.key.toLowerCase() === key) return true;
  const plain = /^[\x21-\x7e]$/.test(event.key);
  return (event.altKey || !plain) && event.code === code;
};
const letter = (event: KeyboardEvent, key: string) =>
  pressed(event, key, `Key${key.toUpperCase()}`);

/** The shortcut a key press is, if any. */
export function shortcutFor(event: KeyboardEvent): ShortcutId | null {
  const mod = event.metaKey || event.ctrlKey;
  const { shiftKey: shift, altKey: alt, key, code } = event;
  if (mod) {
    if (alt && code === "KeyG") return shift ? "ungroup" : "group";
    // Components (PRD 78).
    if (alt && !shift && code === "KeyK") return "createComponent";
    if (alt && !shift && code === "KeyB") return "detach";
    // A layer's look, apart from the layer (PRD 130, part E).
    if (alt && !shift && code === "KeyC") return "copyStyle";
    if (alt && !shift && code === "KeyV") return "pasteStyle";
    if (alt) return null;
    if (letter(event, "z")) return shift ? "redo" : "undo";
    if (shift && letter(event, "l")) return "lock";
    if (shift && letter(event, "h")) return "hide";
    if (shift) {
      if (key === "+" || pressed(event, "=", "Equal") || code === "NumpadAdd")
        return "zoomIn";
      return null;
    }
    if (letter(event, "s")) return "save";
    if (letter(event, "c")) return "copy";
    if (letter(event, "x")) return "cut";
    if (letter(event, "v")) return "paste";
    if (letter(event, "d")) return "duplicate";
    if (letter(event, "k")) return "palette";
    if (key === "+" || pressed(event, "=", "Equal") || code === "NumpadAdd")
      return "zoomIn";
    if (pressed(event, "-", "Minus") || code === "NumpadSubtract")
      return "zoomOut";
    if (pressed(event, "0", "Digit0") || code === "Numpad0") return "zoomFit";
    if (pressed(event, "1", "Digit1") || code === "Numpad1") return "zoom100";
    return null;
  }
  if (alt) {
    if (key === "ArrowUp") return "moveUp";
    if (key === "ArrowDown") return "moveDown";
    return null;
  }
  if (key === "?") return "sheet";
  if (shift) return null;
  if (key === "Backspace" || key === "Delete") return "delete";
  if (key === "ArrowUp") return "selectPrevious";
  if (key === "ArrowDown") return "selectNext";
  if (key === "Enter") return "selectChild";
  if (key === "Escape") return "selectParent";
  if (key === "F2") return "rename";
  return null;
}

/** Zooming keys: the browser's own page zoom never runs in the editor. */
export const zoomShortcuts: ReadonlySet<ShortcutId> = new Set([
  "zoomIn",
  "zoomOut",
  "zoomFit",
  "zoom100",
]);
