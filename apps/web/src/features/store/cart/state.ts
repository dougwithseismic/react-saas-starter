/*
 * Whether the cart drawer is open, shared by every way in: the header's
 * cart button, Add to cart, and the cart page's links. One drawer is drawn
 * for the whole app (CartHost in the router's root). What was just added
 * rides along, so the drawer can say so ("Added" or "Only 2 left").
 */
import { useSyncExternalStore } from "react";

type State = {
  open: boolean;
  /** The line just added, highlighted. */
  added: string | null;
  /** What the server said about it, when fewer went in than asked for. */
  notice: string | null;
};
const closed: State = { open: false, added: null, notice: null };
let state = closed;
const listeners = new Set<() => void>();
function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

/** What had focus before the drawer opened, to give it back on close. */
let opener: HTMLElement | null = null;

export function openCart(
  options: {
    from?: HTMLElement | null;
    added?: string;
    notice?: string | null;
  } = {},
) {
  if (!state.open)
    opener =
      options.from ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
  set({
    open: true,
    added: options.added ?? null,
    notice: options.notice ?? null,
  });
}

export function closeCart() {
  if (!state.open) return;
  set(closed);
  opener?.focus({ preventScroll: true });
  opener = null;
}

/** Closes without giving focus back: the visitor is going to another page. */
export function leaveCart() {
  opener = null;
  set(closed);
}

export const useCartDrawer = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => closed,
  );
