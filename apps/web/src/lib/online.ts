/*
 * Whether the browser has a connection: the site's blocks and the lesson
 * player say what needs one (PRD 137).
 */
import { useSyncExternalStore } from "react";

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
