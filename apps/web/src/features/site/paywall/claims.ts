/*
 * First come, first served, for the parts of a page that only one of
 * several may draw (PRD 94): the over-the-page dialog among a coded page's
 * `<Locked>`s, and the one that minds the page's return from checkout.
 * Each claims on mount and lets go on unmount; the first still there
 * holds it. The server draws none of them, so its answer is always no.
 */
import { useEffect, useSyncExternalStore } from "react";

export type Claims = ReturnType<typeof createClaims>;

export function createClaims() {
  let holders: string[] = [];
  const listeners = new Set<() => void>();
  const set = (next: string[]) => {
    holders = next;
    for (const listener of listeners) listener();
  };
  return {
    /** Claims it for `id`; the returned function lets go. */
    claim(id: string) {
      set([...holders, id]);
      return () => set(holders.filter((each) => each !== id));
    },
    holds: (id: string) => holders[0] === id,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Whether `id` holds `claims`; it claims while `wants` and mounted. */
export function useHeld(claims: Claims, id: string, wants: boolean) {
  useEffect(() => (wants ? claims.claim(id) : undefined), [claims, id, wants]);
  return useSyncExternalStore(
    claims.subscribe,
    () => wants && claims.holds(id),
    () => false,
  );
}
