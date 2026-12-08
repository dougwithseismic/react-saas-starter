/*
 * Admin → Support's composer (PRD 140): Reply (to the customer) or Note
 * (the team's alone), ⌘/Ctrl+Enter sends, ⌘/Ctrl+Shift+Enter replies and
 * resolves. What's typed is never taken away by sending: the box stays
 * editable while a message goes, only the words that went are cleared
 * once they've arrived, and a send that fails leaves them as they were.
 * Each conversation keeps its own draft while the tab is open. Typing a
 * reply (never a note) tells the customer "<name> is typing…" (part B1).
 * Images and PDFs go with a reply or a note (part B2): each uploads as
 * it's picked or pasted, and a note's stay with the team.
 * `/` lists the team's saved replies (PRD 143, saved-reply-picker.tsx).
 */
import { type SupportReply, supportLimits } from "@repo/contracts";
import { Button, cn, Kbd, Segmented, SegmentedItem } from "@repo/ui";
import { Lock } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { problemOf } from "../../../lib/api";
import { isMac } from "../../../lib/platform";
import { AttachButton, PendingFileList } from "../../support/attachments";
import { attachmentsOf, usePendingFiles } from "../../support/files";
import { useDraft } from "../../support/message-box";
import { useTypingSignal } from "../../support/typing";
import { useSavedReplyPicker } from "./saved-reply-picker";

type Kind = SupportReply["kind"];

const maxHeight = 240;

export function Composer({
  draftKey,
  customer,
  firstName = null,
  canResolve,
  disabled,
  onSend,
  onTyping = null,
}: {
  /** Whose draft this is: the conversation's id. */
  draftKey: string;
  /** The customer's name, for the reply's label. */
  customer: string;
  /** The customer's name as they gave it, for a saved reply's `{first_name}`. */
  firstName?: string | null;
  /** Offer "Reply and resolve" (not when it's resolved already). */
  canResolve: boolean;
  /** Why nothing can be sent here, or null. */
  disabled?: string | null;
  onSend: (input: SupportReply) => Promise<unknown>;
  /** Tells the customer a reply is on its way; null: say nothing. */
  onTyping?: (() => void) | null;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [kind, setKind] = useState<Kind>("team");
  // Drafts by conversation, for this tab: switching away keeps what's
  // typed, and a send that lands after it clears only what it sent.
  const [text, setText] = useDraft(`team:${draftKey}`);
  const [sending, setSending] = useState<"send" | "resolve" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const mac = isMac();
  const note = kind === "note";
  const off = !!disabled;
  const typed = useTypingSignal(onTyping);
  const files = usePendingFiles(true);
  const ready = files.sendable(text);
  const picker = useSavedReplyPicker({ box, text, setText, firstName, off });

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
    if (!ready || sending || off) return;
    setSending(resolve ? "resolve" : "send");
    setProblem(null);
    const ids = files.ids;
    const attachments = attachmentsOf(ids);
    try {
      await onSend(
        resolve && !note
          ? { body, kind, resolve: true, ...attachments }
          : { body, kind, ...attachments },
      );
      // Clear only what was sent: anything typed while it went stays.
      setText((current) => (current.trim() === body ? "" : current));
      files.sent(ids);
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
    if (picker.onKeyDown(event)) return;
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    void send(event.shiftKey && canResolve && !note);
  };
  const mod = mac ? "⌘" : "Ctrl";
  return (
    <form
      onSubmit={onSubmit}
      aria-label={note ? "Add a note" : "Reply"}
      className="relative shrink-0 px-3 pt-1 pb-3 max-sm:px-2 max-sm:pb-2"
    >
      {picker.menu}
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
              // A note's files are the team's: none carry over to a reply,
              // or the other way.
              files.clear();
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
            note
              ? "Write a note only the team sees…"
              : `Reply to ${customer}… Type / for a saved reply`
          }
          onChange={(event) => {
            setText(event.target.value);
            if (!note && event.target.value.trim()) typed();
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => files.paste(event, off || !!sending)}
          {...picker.boxProps}
          className="block max-h-60 min-h-14 w-full resize-none bg-transparent px-3 py-2 text-foreground leading-[1.55] outline-none placeholder:text-(--fr-input-placeholder) disabled:cursor-not-allowed"
        />
        <div className="px-2.5 empty:hidden">
          <PendingFileList pending={files} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 px-2 pb-2">
          <AttachButton
            pending={files}
            disabled={off || !!sending}
            className="support-attach size-8 text-muted-foreground"
          />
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
              disabled={!ready || off || (!!sending && sending !== "resolve")}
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
            disabled={!ready || off || (!!sending && sending !== "send")}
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
