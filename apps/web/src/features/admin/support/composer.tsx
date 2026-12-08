/*
 * Admin → Support's composer (PRD 140): Reply (to the customer) or Note
 * (the team's alone), ⌘/Ctrl+Enter sends, ⌘/Ctrl+Shift+Enter replies and
 * resolves. What's typed is never taken away by sending: the box stays
 * editable while a message goes, only the words that went are cleared
 * once they've arrived, and a send that fails leaves them as they were.
 * Each conversation keeps its own draft while the tab is open.
 */
import { type SupportReply, supportLimits } from "@repo/contracts";
import { Button, cn, Kbd, Segmented, SegmentedItem } from "@repo/ui";
import { Lock } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { problemOf } from "../../../lib/api";
import { isMac } from "../../../lib/platform";

type Kind = SupportReply["kind"];

/** Drafts by conversation, for this tab: switching away keeps what's typed. */
const drafts = new Map<string, string>();

/**
 * A draft that outlives the composer: a send that finishes after the
 * composer has gone still clears the words it sent, and only those.
 */
function useDraft(key: string) {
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

const maxHeight = 240;

export function Composer({
  draftKey,
  customer,
  canResolve,
  disabled,
  onSend,
}: {
  /** Whose draft this is: the conversation's id. */
  draftKey: string;
  /** The customer's name, for the reply's label. */
  customer: string;
  /** Offer "Reply and resolve" (not when it's resolved already). */
  canResolve: boolean;
  /** Why nothing can be sent here, or null. */
  disabled?: string | null;
  onSend: (input: SupportReply) => Promise<unknown>;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [kind, setKind] = useState<Kind>("team");
  const [text, setText] = useDraft(draftKey);
  const [sending, setSending] = useState<"send" | "resolve" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const mac = isMac();
  const note = kind === "note";
  const off = !!disabled;

  // The box grows with what's typed, up to a point, then scrolls.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change of text
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
  }, [text]);

  const send = async (resolve: boolean) => {
    const body = text.trim();
    if (!body || sending || off) return;
    setSending(resolve ? "resolve" : "send");
    setProblem(null);
    try {
      await onSend(
        resolve && !note ? { body, kind, resolve: true } : { body, kind },
      );
      // Clear only what was sent: anything typed while it went stays.
      setText((current) => (current.trim() === body ? "" : current));
    } catch (failure) {
      setProblem(problemOf(failure));
    } finally {
      setSending(null);
    }
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    void send(event.shiftKey && canResolve && !note);
  };
  const empty = !text.trim();
  const mod = mac ? "⌘" : "Ctrl";
  return (
    <form
      onSubmit={onSubmit}
      aria-label={note ? "Add a note" : "Reply"}
      className="shrink-0 px-3 pt-1 pb-3 max-sm:px-2 max-sm:pb-2"
    >
      {disabled && (
        <p role="status" className="px-1 pb-1.5 text-muted-foreground">
          {disabled}
        </p>
      )}
      <div
        data-kind={kind}
        className={cn(
          "grid rounded-xl border bg-panel shadow-card transition-[background-color,border-color] duration-(--duration-base)",
          note
            ? "border-warning/40 bg-warning-dimmed focus-within:border-warning/70"
            : "border-(--fr-card-border) focus-within:border-tint/60",
          off && "opacity-60",
        )}
      >
        <div className="flex items-center gap-2 px-1.5 pt-1.5">
          <Segmented
            type="single"
            aria-label="Write a"
            className="w-auto"
            value={kind}
            disabled={off}
            onValueChange={(value) => {
              if (!value) return;
              setKind(value as Kind);
              box.current?.focus();
            }}
          >
            <SegmentedItem value="team" className="px-2.5">
              Reply
            </SegmentedItem>
            <SegmentedItem value="note" className="px-2.5">
              Note
            </SegmentedItem>
          </Segmented>
          <span
            className={cn(
              "ml-auto flex min-w-0 items-center gap-1 truncate pr-1.5 text-[11px]",
              note ? "text-warning" : "text-muted-foreground",
            )}
          >
            {note ? (
              <>
                <Lock aria-hidden className="size-2.5 shrink-0" />
                <span className="truncate">Only the team sees notes</span>
              </>
            ) : (
              <span className="truncate">To {customer}</span>
            )}
          </span>
        </div>
        <label htmlFor={id} className="sr-only">
          {note ? "Note for the team" : `Reply to ${customer}`}
        </label>
        <textarea
          id={id}
          ref={box}
          rows={2}
          value={text}
          disabled={off}
          maxLength={supportLimits.body}
          placeholder={
            note ? "Write a note only the team sees…" : `Reply to ${customer}…`
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className="block max-h-60 min-h-14 w-full resize-none bg-transparent px-3 py-2 text-foreground leading-[1.55] outline-none placeholder:text-(--fr-input-placeholder) disabled:cursor-not-allowed"
        />
        <div className="flex flex-wrap items-center justify-end gap-1.5 px-2 pb-2">
          <span className="mr-auto flex items-center gap-1 pl-1 text-[11px] text-muted-foreground max-sm:hidden">
            <Kbd>{mod}</Kbd>
            <Kbd>↵</Kbd>
            {note ? "adds the note" : "sends"}
            {text.length > supportLimits.body - 500 && (
              <span className="pl-2 tabular-nums">
                {supportLimits.body - text.length} left
              </span>
            )}
          </span>
          {!note && canResolve && (
            <Button
              variant="secondary"
              disabled={empty || off || (!!sending && sending !== "resolve")}
              loading={sending === "resolve"}
              title={`${mod}+Shift+Enter`}
              onClick={() => void send(true)}
            >
              Reply and resolve
            </Button>
          )}
          <Button
            type="submit"
            variant={note ? "secondary" : "primary"}
            className={cn(note && "bg-warning/20 hover:bg-warning/30")}
            disabled={empty || off || (!!sending && sending !== "send")}
            loading={sending === "send"}
          >
            {note ? "Add note" : "Send"}
          </Button>
        </div>
      </div>
      {problem && (
        <p role="alert" className="px-1 pt-1.5 text-destructive">
          Not sent: {problem}
        </p>
      )}
    </form>
  );
}
