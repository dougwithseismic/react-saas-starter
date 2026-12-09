/*
 * The saves and the queue, for components (PRD 137): read from the store
 * in memory, so they draw without waiting on IndexedDB.
 */
import { useEffect, useSyncExternalStore } from "react";
import { load, serverState, snapshot, subscribe } from "./store";

/** The saves and the queue on this device, read once on first use. */
export function useOffline() {
  const state = useSyncExternalStore(subscribe, snapshot, serverState);
  useEffect(() => {
    void load();
  }, []);
  return state;
}

/** "9 Dec", or "9 Dec 2025" from another year. */
export function dayLabel(at: number) {
  const date = new Date(at);
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: "numeric" }),
  });
}
