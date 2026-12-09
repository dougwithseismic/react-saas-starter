/*
 * The saves, the queue and the connection, for components (PRD 137): read
 * from the store in memory, so they draw without waiting on IndexedDB.
 */
import { formatBytes } from "@repo/contracts";
import { useEffect, useSyncExternalStore } from "react";
import { load, serverState, snapshot, subscribe } from "./store";

function onConnection(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Whether the browser has a connection; online on the server. */
export function useOnline() {
  return useSyncExternalStore(
    onConnection,
    () => navigator.onLine,
    () => true,
  );
}

/** The saves and the queue on this device, read once on first use. */
export function useOffline() {
  const state = useSyncExternalStore(subscribe, snapshot, serverState);
  useEffect(() => {
    void load();
  }, []);
  return state;
}

/** "4.2 MB", "1.3 GB". */
export function sizeLabel(bytes: number) {
  const gb = 1024 * 1024 * 1024;
  if (bytes < gb) return formatBytes(Math.round(bytes));
  const value = bytes / gb;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} GB`;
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
