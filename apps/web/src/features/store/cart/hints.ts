/*
 * What this browser remembers of the store, in localStorage: the cart's
 * count, so a visitor who has never added anything costs no request per
 * page and the header's button shows at once for one who has (the cart
 * itself always comes from the server), and whether it has checked out,
 * for overlay rules (PRD 95, part C). Small on purpose: overlay rules read
 * it without loading the cart's code.
 */

const countKey = "store-cart-count";
const orderedKey = "store-ordered";
const listeners = new Set<() => void>();

/** The cart's count as this browser last saw it; 0 for none. */
export function readCartHint() {
  try {
    return Number(window.localStorage.getItem(countKey)) || 0;
  } catch {
    return 0;
  }
}

export function writeCartHint(count: number) {
  try {
    if (count > 0) window.localStorage.setItem(countKey, String(count));
    else window.localStorage.removeItem(countKey);
  } catch {
    // Private mode: the header learns the count from the cart instead.
  }
  for (const listener of listeners) listener();
}

/** Hears the count change, in this tab or another; returns the cleanup. */
export function onCartHint(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === countKey) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Marks that this browser checked out and paid. */
export function markOrdered() {
  try {
    window.localStorage.setItem(orderedKey, "1");
  } catch {
    // Private mode: a signed-in buyer's account still says so.
  }
}

/** Whether this browser has checked out and paid. */
export function orderedHere() {
  try {
    return window.localStorage.getItem(orderedKey) === "1";
  } catch {
    return false;
  }
}
