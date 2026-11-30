/*
 * Which screen the page editor shows a Form block on (PRD 88, part A): the
 * form, or the Thank you, Error or Closed screen a visitor gets instead.
 * The editor's view of the page it edits, by page and layer (starters
 * share layer ids, so each page keeps its own): never saved, never undone,
 * forgotten when the editor closes, and the live site never reads it.
 * Outside an editor's page (the page behind an overlay, the gallery, the
 * site) every Form block shows its form.
 */
import type { FormScreenKind } from "@repo/contracts";
import { createContext, useContext, useSyncExternalStore } from "react";

export type ShownFormScreen = "form" | FormScreenKind;

/** The page being edited, whose Form blocks can show another screen. */
export const FormScreenScope = createContext<string | null>(null);

const shown = new Map<string, FormScreenKind>();
const listeners = new Set<() => void>();
const keyOf = (pageId: string, nodeId: string) => `${pageId}\u0000${nodeId}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const changed = () => {
  for (const listener of listeners) listener();
};

export function showFormScreen(
  pageId: string | null,
  nodeId: string,
  screen: ShownFormScreen,
) {
  if (!pageId) return;
  const key = keyOf(pageId, nodeId);
  if ((shown.get(key) ?? "form") === screen) return;
  if (screen === "form") shown.delete(key);
  else shown.set(key, screen);
  changed();
}

/** Back to their forms, as the editor of this page closes. */
export function forgetFormScreens(pageId: string) {
  const prefix = keyOf(pageId, "");
  let any = false;
  for (const key of shown.keys())
    if (key.startsWith(prefix)) {
      shown.delete(key);
      any = true;
    }
  if (any) changed();
}

/** The screen a Form block shows, and a way to show another. */
export function useFormScreen(
  nodeId: string,
): [ShownFormScreen, (screen: ShownFormScreen) => void] {
  const pageId = useContext(FormScreenScope);
  const screen = useSyncExternalStore(
    subscribe,
    () => (pageId ? (shown.get(keyOf(pageId, nodeId)) ?? "form") : "form"),
    () => "form" as const,
  );
  return [screen, (next) => showFormScreen(pageId, nodeId, next)];
}
