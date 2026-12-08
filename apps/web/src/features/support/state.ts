/*
 * The support bubble's state in this tab (PRD 140): whether the panel is
 * open, shared by every way in (the launcher, `?support=open`, and later a
 * "Talk to us" link anywhere), and what to give focus back to when it
 * closes. Plus two hints kept in localStorage, never anything personal:
 *
 * - "has a conversation": the visitor's cookie is httpOnly, so after their
 *   first message this says the bubble should ask the server at once on
 *   the next page, to show the unread dot. A visitor who never wrote makes
 *   no request at all until they reach for the bubble.
 * - "skipped the email ask", so "Where can we reply?" isn't asked again.
 *
 * What they're writing is kept here too, so leaving for a page without the
 * bubble (sign-in, checkout) and coming back doesn't lose it, and a send
 * that lands after its composer has gone still clears what it sent.
 */
import { useSyncExternalStore } from "react";

let open = false;
/** What had focus before the panel opened, to give it back on close. */
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();
function emit() {
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the panel; `from` gets focus back when it closes. */
export function openSupport(from?: HTMLElement | null) {
  if (open) return;
  opener =
    from ??
    (document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null);
  open = true;
  emit();
}

/** Closes the panel, giving focus back unless the page is going away. */
export function closeSupport({ restoreFocus = true } = {}) {
  if (!open) return;
  open = false;
  const back = opener;
  opener = null;
  emit();
  if (restoreFocus && back?.isConnected) back.focus({ preventScroll: true });
}

/**
 * The conversation a reply email's link is about (`?chat=<id>`): the panel
 * takes it once it knows theirs, and opens that one.
 */
let linkedChat: string | null = null;
export const linkChat = (conversationId: string) => {
  linkedChat = conversationId;
};
export const hasLinkedChat = () => linkedChat !== null;
export function takeLinkedChat() {
  const id = linkedChat;
  linkedChat = null;
  return id;
}

export const useSupportOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );

/**
 * What's being written, by composer: the bubble's, the Support page's
 * (by conversation), and Admin → Support's (by conversation). Kept across
 * the composer coming and going (message-box.ts).
 */
export const drafts = new Map<string, string>();

const threadHintKey = "support-thread";
const skippedKey = "support-email-skipped";

function read(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function write(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Storage is off: the bubble asks once they reach for it instead.
  }
}

/** Whether this browser has written to support before. */
export const hasThreadHint = () => read(threadHintKey);
export const setThreadHint = (on: boolean) => write(threadHintKey, on);
/** Whether they said "Not now" to leaving an email. */
export const skippedEmail = () => read(skippedKey);
export const setSkippedEmail = (on: boolean) => write(skippedKey, on);
