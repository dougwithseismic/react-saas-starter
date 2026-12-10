/*
 * Fields as they're typed (PRD 155): "{" in the page editor's words, or
 * "{{" in an email's, lists the fields that fit what follows, each with
 * the value it fills in. Arrow keys choose, Enter or Tab puts the whole
 * token in, Escape closes it.
 *
 * It works wherever words are typed: a panel field marked
 * `data-token-suggest` with the same opening braces, the canvas's plain
 * text, or its formatting editor. The token goes in as typing does
 * (insertText), so each editor's own undo and saving see it.
 */
import { cn } from "@repo/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export type TokenSuggestion = {
  /** What goes in: `{event.title}`, `{{first_name}}`. */
  token: string;
  /** "Title" */
  label: string;
  /** "Event", "When": shown above its fields while nothing's typed. */
  group?: string;
  /** What it fills in now; empty for an item without it. */
  value?: string;
  /** Other words it's found by ("name" for Title). */
  keywords?: readonly string[];
};

export type TokenTrigger = "{" | "{{";
type Trigger = TokenTrigger;

/**
 * The braces the Style panel's words take where an editor lists its values
 * as they're typed: the email builder's `{{`. Unset, a panel field is
 * marked only by what it knows itself (a page's fields).
 */
export const PanelTokenContext = createContext<TokenTrigger | null>(null);

// The braces, then what's typed of a field: `{ev`, `{event.ti`, `{{first`,
// `{{event.wh`.
const patterns: Record<Trigger, RegExp> = {
  "{": /(?<!\{)\{([A-Za-z]*(?:\.[A-Za-z]*)?)$/,
  "{{": /\{\{\s*([A-Za-z_]*(?:\.[A-Za-z]*)?)$/,
};

/** What a token is called inside its braces: `event.title`. */
const inner = (token: string) => token.replace(/^\{+\s*|\s*\}+$/g, "");

/**
 * The suggestions that fit what's typed, best first: the token itself,
 * then its name, a word of its label or another word it's called.
 */
export function rankSuggestions(
  suggestions: readonly TokenSuggestion[],
  typed: string,
): TokenSuggestion[] {
  const query = typed.toLowerCase();
  if (!query) return [...suggestions];
  const dot = query.lastIndexOf(".");
  const prefix = dot >= 0 ? query.slice(0, dot) : "";
  const word = dot >= 0 ? query.slice(dot + 1) : query;
  const rankOf = (item: TokenSuggestion) => {
    const name = inner(item.token).toLowerCase();
    if (name.startsWith(query)) return 0;
    const at = name.lastIndexOf(".");
    if (prefix && !name.slice(0, Math.max(0, at)).startsWith(prefix)) return -1;
    if (!word) return 0;
    const key = name.slice(at + 1);
    const label = item.label.toLowerCase();
    if (key.startsWith(word) || label.startsWith(word)) return 1;
    if (label.split(/[^a-z0-9]+/).some((part) => part.startsWith(word)))
      return 2;
    if (item.keywords?.some((other) => other.startsWith(word))) return 2;
    if (key.includes(word) || label.includes(word)) return 3;
    return -1;
  };
  return suggestions
    .map((item, index) => ({ item, index, rank: rankOf(item) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

type Found = {
  /** What's typed after the braces. */
  query: string;
  /** Where the list goes: under the field, or under the typed braces. */
  at: DOMRect;
  /** Where in the words the braces are, so Escape forgets only this one. */
  key: string;
  /** Chooses the typed braces and letters, for the token to replace. */
  choose: () => void;
};

/** The braces being typed where the caret is, if any. */
function findTyped(trigger: Trigger, within: string): Found | null {
  const pattern = patterns[trigger];
  const active = document.activeElement;
  if (
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLInputElement
  ) {
    if (active.dataset.tokenSuggest !== trigger) return null;
    const end = active.selectionStart;
    if (end === null || end !== active.selectionEnd) return null;
    const match = pattern.exec(active.value.slice(0, end));
    if (!match) return null;
    const start = end - match[0].length;
    return {
      query: match[1] ?? "",
      at: active.getBoundingClientRect(),
      key: `field:${start}`,
      choose: () => active.setSelectionRange(start, end),
    };
  }
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!selection?.isCollapsed || !(node instanceof Text)) return null;
  const host = node.parentElement;
  if (!host?.isContentEditable || !host.closest(within)) return null;
  const end = selection.anchorOffset;
  const match = pattern.exec(node.data.slice(0, end));
  if (!match) return null;
  const range = document.createRange();
  range.setStart(node, end - match[0].length);
  range.setEnd(node, end);
  return {
    query: match[1] ?? "",
    at: range.getBoundingClientRect(),
    key: `text:${end - match[0].length}`,
    choose: () => {
      selection.removeAllRanges();
      selection.addRange(range);
    },
  };
}

const listWidth = 320;
const listHeight = 320;

export function TokenSuggest({
  suggestions,
  trigger,
  within,
  title,
  emptyValue = "Empty",
}: {
  suggestions: readonly TokenSuggestion[];
  trigger: Trigger;
  /** Where typed words count, besides marked panel fields: the canvas. */
  within: string;
  /** Said over the list: "Fields from Pricing workshop". */
  title?: ReactNode;
  /** Said for a field the item leaves empty. */
  emptyValue?: string;
}) {
  const [found, setFound] = useState<Found | null>(null);
  const [active, setActive] = useState(0);
  const dismissed = useRef<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const matches = useMemo(
    () => (found ? rankSuggestions(suggestions, found.query) : []),
    [found, suggestions],
  );
  const open = found !== null && matches.length > 0;
  const grouped = open && !found?.query;

  const look = useCallback(() => {
    const next = suggestions.length ? findTyped(trigger, within) : null;
    if (!next) dismissed.current = null;
    setFound(next && next.key !== dismissed.current ? next : null);
  }, [suggestions.length, trigger, within]);

  // What's typed changes the list; the first fit is chosen again.
  const query = found?.query;
  useEffect(() => {
    if (query !== undefined) setActive(0);
  }, [query]);

  useEffect(() => {
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(look);
    };
    const events = ["selectionchange", "input", "keyup", "mouseup", "focusin"];
    for (const name of events) document.addEventListener(name, soon, true);
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    const leave = () => setTimeout(look, 0);
    document.addEventListener("focusout", leave, true);
    return () => {
      cancelAnimationFrame(frame);
      for (const name of events) document.removeEventListener(name, soon, true);
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("focusout", leave, true);
    };
  }, [look]);

  const pick = useCallback(
    (item: TokenSuggestion | undefined, typed: Found | null = found) => {
      if (!typed || !item) return;
      typed.choose();
      document.execCommand("insertText", false, item.token);
      setFound(null);
    },
    [found],
  );

  // Ahead of the editors' own keys: Enter would otherwise end the line.
  useEffect(() => {
    if (!open) return;
    const keys = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const step =
        event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step) {
        setActive((now) => (now + step + matches.length) % matches.length);
      } else if (event.key === "Enter" || event.key === "Tab") {
        // What's typed as the key goes down: a key pressed straight after
        // the last letter comes before the list has caught up, and the
        // token replaces every letter typed.
        const typed = findTyped(trigger, within);
        const same = typed?.key === found?.key;
        const fits =
          typed && same ? rankSuggestions(suggestions, typed.query) : [];
        if (!typed || !fits.length) {
          setFound(null);
          return;
        }
        pick(typed.query === found?.query ? matches[active] : fits[0], typed);
      } else if (event.key === "Escape") {
        dismissed.current = found?.key ?? null;
        setFound(null);
      } else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [open, matches, active, pick, found, trigger, within, suggestions]);

  // The chosen one stays in view as the arrows move.
  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open || !found) return null;
  const { at } = found;
  const below = at.bottom + listHeight + 8 < window.innerHeight;
  const left = Math.max(
    8,
    Math.min(at.left, window.innerWidth - listWidth - 8),
  );
  return createPortal(
    <div
      ref={list}
      role="listbox"
      aria-label="Fields"
      data-token-suggest-list=""
      style={{
        left,
        width: listWidth,
        maxHeight: listHeight,
        ...(below
          ? { top: at.bottom + 6 }
          : { bottom: window.innerHeight - at.top + 6 }),
      }}
      className="fixed z-[200] flex animate-in-pop flex-col overflow-hidden rounded-xl bg-(--fr-popover) text-popover-foreground text-xs shadow-popover"
      // Keeps the caret where it is while choosing with the pointer.
      onMouseDown={(event) => event.preventDefault()}
    >
      {title && (
        <div className="shrink-0 truncate border-(--fr-menu-separator) border-b px-3 py-2 text-(--fr-text-muted)">
          {title}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {matches.map((item, index) => {
          const heading =
            grouped && item.group && item.group !== matches[index - 1]?.group
              ? item.group
              : null;
          return (
            <div key={item.token}>
              {heading && (
                <div className="px-2 pt-2 pb-1 font-[550] text-(--fr-text-muted) text-[11px]">
                  {heading}
                </div>
              )}
              <div
                role="option"
                aria-selected={index === active}
                data-index={index}
                tabIndex={-1}
                title={item.token}
                className={cn(
                  "flex cursor-default items-center gap-3 rounded-md px-2 py-1.5",
                  index === active && "bg-button",
                )}
                onMouseEnter={() => setActive(index)}
                // Picks before the words' blur closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(item);
                }}
              >
                <span className="min-w-0 shrink-0 truncate font-[550]">
                  {item.label}
                </span>
                <span
                  className={cn(
                    "ml-auto min-w-0 truncate text-right",
                    item.value
                      ? "text-[#0b6bcb] dark:text-[#5cb8ff]"
                      : "text-(--fr-text-muted) italic",
                  )}
                >
                  {item.value || emptyValue}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="shrink-0 border-(--fr-menu-separator) border-t px-3 py-1.5 text-(--fr-text-muted) text-[11px]">
        ↑↓ to choose · Enter to put it in · Esc to close
      </div>
    </div>,
    document.body,
  );
}
