/*
 * A hello from Admin → Live (PRD 141, part B). The team said hi to this
 * browser; the analytics beat's answer says one waits (lib/live-hello.ts).
 * Where the bubble shows, it takes it (`POST /api/support/hello`), which
 * makes the conversation and, for a visitor, their support cookie, and puts
 * the bubble's state in the cache. The hello then peeks above the chat
 * button until it's opened or waved away: never the panel itself, which
 * would take focus (and on a phone the whole screen) unasked. Where the
 * bubble doesn't show, the hello waits on the server for a page where it
 * does.
 *
 * This is in the app's entry (host.tsx uses it), so it holds no UI: the
 * peek is peek.tsx, loaded with the launcher.
 */
import { supportHelloAnswerSchema } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { post } from "../../lib/api";
import { onHelloWaiting } from "../../lib/live-hello";
import { supportMeKey } from "./queries";
import { setThreadHint } from "./state";

/** The conversation whose hello peeks above the chat button. */
let peeking: string | null = null;
const listeners = new Set<() => void>();
function emit() {
  for (const listener of listeners) listener();
}

export function showPeek(conversationId: string) {
  peeking = conversationId;
  emit();
}
export function hidePeek() {
  if (peeking === null) return;
  peeking = null;
  emit();
}
export const usePeek = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => peeking,
    () => null,
  );

/** Their messages on the way now: every send goes through `whileSending`. */
let sending = 0;
export async function whileSending<T>(send: () => Promise<T>): Promise<T> {
  sending += 1;
  try {
    return await send();
  } finally {
    sending -= 1;
  }
}

/**
 * Takes a hello waiting for this browser while the bubble shows (`on`),
 * though not while a message of theirs is on its way: a visitor's first
 * message and a hello at once would each make them a contact. The next
 * beat says it waits again.
 */
export function useHelloArrivals(on: boolean, userId: string | null) {
  const client = useQueryClient();
  const now = useRef({ on, userId });
  now.current = { on, userId };
  useEffect(() => {
    let taking = false;
    return onHelloWaiting(() => {
      const { on, userId } = now.current;
      if (!on || taking || sending) return;
      taking = true;
      post("/api/support/hello", supportHelloAnswerSchema, {})
        .then(({ hello, me }) => {
          client.setQueryData(supportMeKey(userId), me);
          if (!hello || !me.thread) return;
          // The next page asks at once, for the unread dot.
          if (!me.contact?.signedIn) setThreadHint(true);
          showPeek(me.thread.id);
        })
        // The next beat says so again.
        .catch(() => {})
        .finally(() => {
          taking = false;
        });
    });
  }, [client]);
}
