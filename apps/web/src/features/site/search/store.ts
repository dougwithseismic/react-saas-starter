/*
 * Whether site search (PRD 80, part F) is open, shared by every way in: the
 * header's button, a Search block, ⌘K and "/". The first of those on the
 * page draws the dialog and listens for the keys, so a page with two draws
 * one, and a site with no way in keeps ⌘K for the browser.
 */
import { useEffect, useId, useSyncExternalStore } from "react";

type State = { open: boolean; hosts: string[] };
const closed: State = { open: false, hosts: [] };
let state = closed;
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What had focus before search opened, to give it back on close. */
let opener: HTMLElement | null = null;

/** Opens search; `from` gets focus back on close (Safari doesn't focus a clicked button). */
export function openSearch(from?: HTMLElement) {
  if (state.open) return;
  opener =
    from ??
    (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null);
  set({ open: true });
}

export function closeSearch() {
  if (!state.open) return;
  set({ open: false });
  opener?.focus({ preventScroll: true });
  opener = null;
}

/** Closes without giving focus back: a result was chosen and the page changes. */
export function leaveSearch() {
  opener = null;
  set({ open: false });
}

const useSearchState = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => closed,
  );

export const useSearchOpen = () => useSearchState().open;

/**
 * Registers a way into search while `enabled`; true for the one that draws
 * the dialog. Disabled in the editor, where the page is being built.
 */
export function useSearchHost(enabled: boolean) {
  const id = useId();
  useEffect(() => {
    if (!enabled) return;
    set({ hosts: [...state.hosts, id] });
    return () => {
      const hosts = state.hosts.filter((host) => host !== id);
      set(hosts.length ? { hosts } : { hosts, open: false });
    };
  }, [enabled, id]);
  return useSearchState().hosts[0] === id;
}

/** Whether the visitor is typing somewhere, where "/" is a character. */
function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    /^(input|textarea|select)$/i.test(target.tagName)
  );
}

/** ⌘K or Ctrl+K anywhere, and "/" when not typing, open search. */
export function useSearchKeys(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const command =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k";
      const slash =
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !typing(event.target);
      if (!command && !slash) return;
      event.preventDefault();
      if (command && state.open) closeSearch();
      else openSearch();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled]);
}
