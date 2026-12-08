/*
 * "Is typing…" in support (PRD 140, part B1), both ways. A typist signals
 * at most every `supportLimits.typingEveryMs`, and the other side shows it
 * until `supportLimits.typingMs` after the last signal, or until a new
 * message lands. The signals ride the real-time stream as `support.typing`,
 * never stored: the team's on the customer's topics (their account's, or a
 * visitor's conversation), the customer's on the team's.
 */
import { supportLimits } from "@repo/contracts";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useRealtimeEvent } from "../../lib/realtime";

/**
 * A function to call on every keystroke: it sends `send` at most every
 * `supportLimits.typingEveryMs`, and nothing while `send` is null.
 */
export function useTypingSignal(send: (() => void) | null) {
  const latest = useRef(send);
  useLayoutEffect(() => {
    latest.current = send;
  });
  const last = useRef(0);
  return useCallback(() => {
    const now = Date.now();
    if (!latest.current || now - last.current < supportLimits.typingEveryMs)
      return;
    last.current = now;
    latest.current();
  }, []);
}

export type Typing = { name: string | null };

/**
 * Who on the team is typing in this conversation, for the customer: their
 * first name (or null for "Typing…"), or null when nobody is. `newest` is
 * the newest message's id: a new one clears it.
 *
 * Signals come every couple of seconds while a teammate types; only a
 * change of who's typing (nobody, someone, someone else) re-renders. The
 * same object comes back until then.
 */
export function useTeamTyping(
  conversationId: string | null,
  newest: string | undefined,
): Typing | null {
  const [typing, setTyping] = useState<
    (Typing & { conversationId: string; newest: string | undefined }) | null
  >(null);
  /** When the latest signal came. */
  const at = useRef(0);
  // Only while it's still this conversation and no message has landed.
  const shown =
    typing &&
    typing.conversationId === conversationId &&
    typing.newest === newest
      ? typing
      : null;
  useRealtimeEvent("support.typing", ({ data }) => {
    if (
      !conversationId ||
      data.conversationId !== conversationId ||
      data.who !== "team"
    )
      return;
    at.current = Date.now();
    if (shown?.name === data.name) return;
    setTyping({ name: data.name, conversationId, newest });
  });
  // Gone `typingMs` after the latest signal.
  useEffect(() => {
    if (!shown) return;
    let timer: number | undefined;
    const check = () => {
      const left = at.current + supportLimits.typingMs - Date.now();
      if (left > 0) timer = window.setTimeout(check, left);
      else setTyping(null);
    };
    check();
    return () => window.clearTimeout(timer);
  }, [shown]);
  return shown;
}

/** "Ana is typing…", or "Typing…" without a name. */
export const typingText = (typing: Typing) =>
  typing.name ? `${typing.name} is typing…` : "Typing…";
