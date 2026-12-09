/*
 * What the support composers share (PRD 140): the bubble's panel and the
 * app's Support page use all of it, Admin → Support's its draft alone.
 * Each composer keeps its own markup.
 *
 * - A draft that outlives the composer (state.ts), so a send that finishes
 *   after it has gone still clears the words it sent, and only those.
 * - The words, once they pause, for help suggestions.
 * - The box growing with what's typed, up to a point, then scrolling.
 * - Enter sends, Shift+Enter starts a new line, and neither while an input
 *   method is composing. On a touch screen Enter starts a new line, as
 *   people expect on a phone's keyboard, and the button sends.
 * - The typing signal, at most every `supportLimits.typingEveryMs`.
 * - How many characters are left.
 */
import { supportLimits } from "@repo/contracts";
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from "react";
import { useMediaQuery } from "../../lib/media-query";
import { drafts } from "./state";
import { useTypingSignal } from "./typing";

/** How long typing pauses before the words go for help suggestions. */
const pauseMs = 300;

/**
 * The draft kept under `key`, and a setter that writes it straight away,
 * whether or not this composer is still there.
 */
export function useDraft(key: string) {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const set = useCallback(
    (next: string | ((current: string) => string)) => {
      const current = drafts.get(key) ?? "";
      const value = typeof next === "function" ? next(current) : next;
      if (value) drafts.set(key, value);
      else drafts.delete(key);
      rerender();
    },
    [key],
  );
  return [drafts.get(key) ?? "", set] as const;
}

export function useMessageBox({
  draftKey,
  onWords,
  onTyping = null,
  maxHeight,
  box: given,
}: {
  /** Whose draft: "bubble", or the Support page's "page:<id>". */
  draftKey: string;
  /** What's typed, once they pause, for help suggestions. */
  onWords?: (words: string) => void;
  /** Says they're typing (throttled here); null to say nothing. */
  onTyping?: (() => void) | null;
  /** How tall the box grows, in pixels, before it scrolls. */
  maxHeight: number;
  /** The box, when the composer's owner focuses it too. */
  box?: RefObject<HTMLTextAreaElement | null>;
}) {
  const own = useRef<HTMLTextAreaElement>(null);
  const box = given ?? own;
  const [text, setText] = useDraft(draftKey);
  useEffect(() => {
    if (!onWords) return;
    const timer = window.setTimeout(() => onWords(text.trim()), pauseMs);
    return () => window.clearTimeout(timer);
  }, [text, onWords]);
  const typed = useTypingSignal(onTyping);
  // A phone or tablet: a touch screen and nothing to hover with.
  const touch = useMediaQuery("(pointer: coarse) and (hover: none)");
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change of text
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
  }, [text, box, maxHeight]);
  return {
    box,
    text,
    /** Characters left before the limit. */
    left: supportLimits.body - text.length,
    /** For the box's change: keeps the words and says they're typing. */
    change: (value: string) => {
      setText(value);
      if (value.trim()) typed();
    },
    /** Clears what was sent: anything typed while it went stays. */
    sent: (body: string) =>
      setText((current) => (current.trim() === body ? "" : current)),
    /** A touch screen, where Enter starts a new line and the button sends. */
    touch,
    /** What the keyboard's Enter key says: a new line on a touch screen. */
    enterKeyHint: touch ? ("enter" as const) : ("send" as const),
    /**
     * Whether this key sends: Enter, not Shift+Enter, mid-composition or on
     * a touch screen.
     */
    sends: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (
        touch ||
        event.key !== "Enter" ||
        event.shiftKey ||
        event.nativeEvent.isComposing
      )
        return false;
      event.preventDefault();
      return true;
    },
  };
}

/** "120 characters left", once there are few enough to mention. */
export const leftText = (left: number) =>
  left === 1 ? "1 character left" : `${left} characters left`;

/** When "N characters left" shows. */
export const leftFrom = 200;
