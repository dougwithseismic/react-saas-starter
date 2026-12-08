/*
 * Admin → Support's "Typing…" (PRD 140, part B1): which customers are
 * typing now, by conversation. live.ts marks one on each `support.typing`
 * from a customer and clears it on that conversation's next
 * `support.changed` (their message landed); otherwise it goes
 * `supportLimits.typingMs` after the last signal. The open conversation
 * and its row in the inbox both read it.
 */
import { supportLimits } from "@repo/contracts";
import { useCallback, useSyncExternalStore } from "react";

const timers = new Map<string, number>();
const listeners = new Set<() => void>();

function changed() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The customer in this conversation is typing (again). */
export function markTyping(conversationId: string) {
  const had = timers.get(conversationId);
  if (had !== undefined) window.clearTimeout(had);
  timers.set(
    conversationId,
    window.setTimeout(
      () => clearTyping(conversationId),
      supportLimits.typingMs,
    ),
  );
  if (had === undefined) changed();
}

/** They've stopped: a message landed, or the time ran out. */
export function clearTyping(conversationId: string) {
  const had = timers.get(conversationId);
  if (had === undefined) return;
  window.clearTimeout(had);
  timers.delete(conversationId);
  changed();
}

/** Whether this conversation's customer is typing right now. */
export function useCustomerTyping(conversationId: string | undefined) {
  const snapshot = useCallback(
    () => !!conversationId && timers.has(conversationId),
    [conversationId],
  );
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
