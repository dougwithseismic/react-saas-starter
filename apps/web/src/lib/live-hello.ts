/*
 * The team said hi to this browser from Admin → Live (PRD 141, part B):
 * the analytics beat hears it (its answer says a hello waits), and the
 * support bubble, which isn't loaded by analytics, listens here to take it.
 */
const listeners = new Set<() => void>();

/** A beat's answer said a hello waits for this browser. */
export function helloWaiting() {
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever a hello waits; returns the unsubscribe. */
export function onHelloWaiting(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
