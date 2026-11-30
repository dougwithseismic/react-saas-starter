import {
  type CommentPerson,
  commentLimits,
  commentParts,
  encodeMentions,
  type PageComment,
} from "@repo/contracts";
import { Avatar, Button, cn } from "@repo/ui";
import { ArrowUp } from "lucide-react";
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/**
 * A comment's text: line breaks kept, mentions by name, safe links. A
 * mention of someone who can't be mentioned any more (no longer an admin,
 * or banned) is plain text.
 */
export function CommentBody({ comment }: { comment: PageComment }) {
  const names = new Map(comment.mentions.map((entry) => [entry.id, entry]));
  return (
    <p className="whitespace-pre-wrap break-words text-foreground leading-[1.55]">
      {commentParts(comment.body).map((part, index) => {
        const key = `${index}-${part.kind}`;
        if (part.kind === "mention") {
          const person = names.get(part.id);
          if (!person?.mentionable)
            return <Fragment key={key}>@{person?.name ?? "someone"}</Fragment>;
          return (
            <span key={key} className="font-[550] text-tint">
              @{person.name}
            </span>
          );
        }
        if (part.kind === "link")
          return (
            <a
              key={key}
              href={part.href}
              target="_blank"
              rel="noreferrer noopener"
              className="text-tint underline underline-offset-2"
            >
              {part.text}
            </a>
          );
        return <Fragment key={key}>{part.text}</Fragment>;
      })}
    </p>
  );
}

// "@" then a name being typed, up to the caret: letters, digits, spaces and
// a few marks, no line break, not starting with a space.
const mentionQuery = /(?:^|[\s(])@([\p{L}\p{N}][\p{L}\p{N} ._'-]{0,30})?$/u;

/**
 * Where comments are written. Enter sends, Shift+Enter starts a new line.
 * Escape cancels, or with unsaved text, leaves the box (keeping it) for
 * the card, so a second Escape closes. "@" offers the admins to mention; a
 * picked name is sent as a mention, anything else stays text. A send that
 * fails (its promise rejects) puts the text back.
 */
export function Composer({
  label,
  placeholder,
  people,
  me,
  initial = { text: "", picked: [] },
  saved = "",
  submitLabel = "Send",
  autoFocus = false,
  onSubmit,
  onCancel,
  onTextChange,
  className,
}: {
  label: string;
  placeholder: string;
  people: CommentPerson[];
  me?: { id: string } | null;
  initial?: { text: string; picked: { id: string; name: string }[] };
  /** The text as it's already saved, if any (when editing a comment). */
  saved?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /**
   * Gets the text with mentions as tokens; false keeps what's typed, and a
   * promise that rejects puts it back.
   */
  onSubmit: (body: string) => unknown;
  onCancel?: () => void;
  /** Told each change of the text. */
  onTextChange?: (text: string) => void;
  className?: string;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial.text);
  const [picked, setPicked] = useState(initial.picked);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(
    null,
  );
  const [active, setActive] = useState(0);
  const caret = useRef<number | null>(null);
  const textNow = useRef(text);
  textNow.current = text;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const change = (next: string) => {
    setText(next);
    onTextChange?.(next);
  };

  // The field grows with its text, up to a few lines.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
    if (caret.current !== null) {
      element.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });
  useLayoutEffect(() => {
    if (!autoFocus) return;
    const element = field.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [autoFocus]);

  const matches = query
    ? people
        .filter((person) => person.id !== me?.id)
        .map((person) => {
          const name = person.name.toLowerCase();
          const typed = query.text.toLowerCase();
          const rank = name.startsWith(typed)
            ? 0
            : name.split(/\s+/).some((word) => word.startsWith(typed))
              ? 1
              : name.includes(typed)
                ? 2
                : -1;
          return { person, rank };
        })
        .filter((entry) => entry.rank >= 0)
        .sort(
          (a, b) =>
            a.rank - b.rank || a.person.name.localeCompare(b.person.name),
        )
        .slice(0, 6)
        .map((entry) => entry.person)
    : [];
  const menu = query !== null && matches.length > 0;

  function look(value: string, at: number) {
    const found = mentionQuery.exec(value.slice(0, at));
    if (!found) return setQuery(null);
    const typed = found[1] ?? "";
    setQuery({ start: at - typed.length - 1, text: typed });
    setActive(0);
  }
  function pick(person: CommentPerson) {
    if (!query) return;
    const element = field.current;
    const end = element?.selectionStart ?? text.length;
    const before = text.slice(0, query.start);
    const after = text.slice(end).replace(/^ /, "");
    const inserted = `@${person.name} `;
    change(before + inserted + after);
    caret.current = before.length + inserted.length;
    if (!picked.some((entry) => entry.id === person.id))
      setPicked([...picked, { id: person.id, name: person.name }]);
    setQuery(null);
  }
  function submit() {
    const trimmed = text.trim();
    if (!trimmed) return;
    // Only names still in the text are mentions.
    const body = encodeMentions(
      trimmed,
      picked.filter((person) => trimmed.includes(`@${person.name}`)),
    );
    const sent = onSubmit(body);
    if (sent === false) return;
    const kept = { text, picked };
    change("");
    setPicked([]);
    setQuery(null);
    // Didn't save: the text comes back, unless something new is typed.
    if (sent instanceof Promise)
      sent.catch(() => {
        if (!mounted.current || textNow.current.trim()) return;
        change(kept.text);
        setPicked(kept.picked);
      });
  }

  const long = text.length > commentLimits.body - 200;
  return (
    <div className={cn("relative", className)}>
      <div className="flex items-end gap-1.5 rounded-lg bg-(--fr-input) px-2 py-1.5 ring-1 ring-transparent focus-within:ring-tint">
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label={label}
          placeholder={placeholder}
          maxLength={commentLimits.body}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={menu}
          aria-controls={menu ? `${id}-people` : undefined}
          aria-activedescendant={
            menu ? `${id}-person-${matches[active]?.id}` : undefined
          }
          className="max-h-40 min-h-5 flex-1 resize-none bg-transparent text-foreground leading-[1.5] outline-none placeholder:text-(--fr-text-muted)"
          onChange={(event) => {
            change(event.target.value);
            look(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) =>
            look(event.currentTarget.value, event.currentTarget.selectionStart)
          }
          onBlur={() => setQuery(null)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (menu) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActive((active + step + matches.length) % matches.length);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                const person = matches[active];
                if (person) pick(person);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setQuery(null);
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
              return;
            }
            if (event.key === "Escape") {
              // Unsaved text isn't thrown away by one key: the box lets go
              // of the focus, to its card, and keeps it.
              const typed = !!text.trim() && text !== saved;
              if (!typed && !onCancel) return;
              event.preventDefault();
              event.stopPropagation();
              if (!typed) return onCancel?.();
              const card = event.currentTarget.closest<HTMLElement>(
                "[data-comment-card]",
              );
              event.currentTarget.blur();
              card?.focus({ preventScroll: true });
            }
          }}
        />
        <Button
          size="icon-sm"
          aria-label={submitLabel}
          disabled={!text.trim()}
          // Keeps the field focused, so the click isn't a blur first.
          onMouseDown={(event) => event.preventDefault()}
          onClick={submit}
          className="rounded-full"
        >
          <ArrowUp />
        </Button>
      </div>
      {long && (
        <p className="pt-1 text-right text-(--fr-text-muted) text-[11px]">
          {text.length.toLocaleString("en")} /{" "}
          {commentLimits.body.toLocaleString("en")}
        </p>
      )}
      {menu && (
        <div
          id={`${id}-people`}
          role="listbox"
          aria-label="People to mention"
          className="absolute inset-x-0 bottom-full z-10 mb-1 animate-in-pop rounded-lg bg-(--fr-popover) p-1 shadow-popover"
        >
          {matches.map((person, index) => (
            <div
              key={person.id}
              id={`${id}-person-${person.id}`}
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              className={cn(
                "flex cursor-default items-center gap-2 rounded-md px-1.5 py-1 text-foreground",
                index === active && "bg-button",
              )}
              onMouseEnter={() => setActive(index)}
              // Picks before the field's blur closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                pick(person);
              }}
            >
              <span aria-hidden className="flex">
                <Avatar name={person.name} src={person.image} size="sm" />
              </span>
              <span className="truncate">{person.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
