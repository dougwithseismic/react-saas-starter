/*
 * The composer's saved replies (PRD 143): `/` at the start of the box, or
 * after a space, lists the saved replies whose title holds what follows
 * it. ↑ and ↓ move, Enter or Tab puts the highlighted one in place of the
 * `/…` (with `{first_name}` filled), a click does too, and Escape closes
 * the list until the next `/`.
 */
import {
  fillSavedReply,
  matchSavedReplies,
  type SupportSavedReply,
} from "@repo/contracts";
import { cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { savedRepliesOptions } from "./team-queries";

const shown = 8;

/** The `/…` being typed just before the caret: where it starts and what follows. */
function slashAt(text: string, caret: number) {
  const before = text.slice(0, caret);
  const found = /(?:^|\s)\/([^\s/][^\n/]{0,59})?$/.exec(before);
  if (!found) return null;
  const typed = found[1] ?? "";
  return { start: caret - typed.length - 1, typed };
}

export function useSavedReplyPicker({
  box,
  text,
  setText,
  firstName,
  off,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText: (next: string) => void;
  /** The customer's name, for `{first_name}`. */
  firstName: string | null;
  off: boolean;
}) {
  const id = useId();
  const replies = useQuery({ ...savedRepliesOptions, enabled: !off });
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  // Escape closes the list for the `/` it was open at.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const placeCaret = useRef<number | null>(null);

  const slash = off ? null : slashAt(text, caret);
  const matches =
    slash && slash.start !== dismissed && replies.data
      ? matchSavedReplies(replies.data, slash.typed).slice(0, shown)
      : [];
  const open = matches.length > 0;
  const highlighted = Math.min(active, matches.length - 1);

  // After a reply goes in, the caret goes to its end.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change of text
  useLayoutEffect(() => {
    const at = placeCaret.current;
    const element = box.current;
    if (at === null || !element) return;
    placeCaret.current = null;
    element.focus();
    element.setSelectionRange(at, at);
    setCaret(at);
  }, [text]);

  const choose = (reply: SupportSavedReply) => {
    if (!slash) return;
    const words = fillSavedReply(reply.body, firstName);
    const end = slash.start + 1 + slash.typed.length;
    placeCaret.current = slash.start + words.length;
    setText(text.slice(0, slash.start) + words + text.slice(end));
    setActive(0);
  };

  /** True when the list took the key. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || event.nativeEvent.isComposing) return false;
    const move = (by: number) =>
      setActive((highlighted + by + matches.length) % matches.length);
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (
      (event.key === "Enter" || event.key === "Tab") &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey
    ) {
      const reply = matches[highlighted];
      if (reply) choose(reply);
    } else if (event.key === "Escape") setDismissed(slash?.start ?? null);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  const onSelect = () => {
    const element = box.current;
    if (!element) return;
    if (element.selectionStart !== caret) setActive(0);
    setCaret(element.selectionStart);
  };

  const listId = `${id}-list`;
  const optionId = (reply: SupportSavedReply) => `${id}-${reply.id}`;
  const current = matches[highlighted];
  /** For the box: the caret it follows, the list it controls and the option ↑↓ is on. */
  const boxProps = {
    onSelect,
    "aria-autocomplete": "list" as const,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": current ? optionId(current) : undefined,
  };

  const menu = open ? (
    <div className="absolute inset-x-3 bottom-full z-10 mb-1 overflow-hidden rounded-xl border border-(--fr-card-border) bg-popover shadow-popover max-sm:inset-x-2">
      <p className="border-border border-b px-3 py-1.5 text-[11px] text-muted-foreground">
        Saved replies · ↑↓ to move, Enter to use, Esc to close
      </p>
      <div id={listId} role="listbox" aria-label="Saved replies">
        {matches.map((reply, index) => (
          // The box keeps focus and its keys move and choose, so an option
          // takes a click only.
          // biome-ignore lint/a11y/useKeyWithClickEvents: see above
          <div
            key={reply.id}
            id={optionId(reply)}
            role="option"
            tabIndex={-1}
            aria-selected={index === highlighted}
            className={cn(
              "grid cursor-pointer gap-0.5 px-3 py-1.5",
              index === highlighted && "bg-muted",
            )}
            // The box keeps focus, so the caret stays where it was.
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => choose(reply)}
          >
            <span className="truncate font-[550] text-foreground">
              /{reply.title}
            </span>
            <span className="truncate text-[12px] text-muted-foreground">
              {fillSavedReply(reply.body, firstName)}
            </span>
          </div>
        ))}
      </div>
    </div>
  ) : null;

  return { onKeyDown, boxProps, menu };
}
