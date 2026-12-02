/*
 * The link box (⌘K): one field that searches the site and this text's own
 * headings, best match first, or takes an address as typed. Addresses are checked before they
 * are saved: site paths, #anchors, https:, mailto: and tel: only. An
 * existing link shows where it goes, with edit, open and remove, and a
 * warning when its page isn't published.
 */
import {
  answerOutline,
  markdownLinkProblem,
  refusedScheme,
  tidyLinkInput,
} from "@repo/contracts";
import {
  Button,
  cn,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Spinner,
} from "@repo/ui";
import type { Editor } from "@tiptap/core";
import { getMarkRange } from "@tiptap/core";
import {
  AlertTriangle,
  ArrowUpRight,
  CornerDownLeft,
  Hash,
  Link2,
  Link2Off,
  Pencil,
} from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { keepCanvasKey, keepMenuKey } from "./commands";
import type { LinkSuggestion, RichTextProviders } from "./index";
import { matchQuality, rankLinks } from "./rank";

export type LinkState = { mode: "view" | "edit"; key: number } | null;

/**
 * Whether what was typed is an address: surely ("/pricing", "mailto:…",
 * "www.…"), perhaps ("example.com", but "Node.js" reads the same), or not.
 */
function addressKind(text: string): "sure" | "perhaps" | null {
  if (/\s/.test(text)) return null;
  if (
    /^(\/|#|[a-z][a-z0-9+.-]*:|www\.|[^@\s]+@)|^\+?\d[\d().-]{5,}$/i.test(text)
  )
    return "sure";
  return /\.[a-z]{2,}(\/|$)/i.test(text) ? "perhaps" : null;
}

/** The selection's place on screen, for the box to sit under. */
function selectionRect(editor: Editor) {
  const { from, to } = editor.state.selection;
  try {
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    const top = Math.min(start.top, end.top);
    const bottom = Math.max(start.bottom, end.bottom);
    const left =
      start.top === end.top ? Math.min(start.left, end.left) : start.left;
    const right =
      start.top === end.top ? Math.max(start.right, end.right) : left + 1;
    return new DOMRect(left, top, Math.max(1, right - left), bottom - top);
  } catch {
    return editor.view.dom.getBoundingClientRect();
  }
}

/** Where a link goes, opened in a new tab: site paths on this site. */
function openHref(href: string) {
  if (href.startsWith("#") || refusedScheme(href)) return;
  window.open(href, "_blank", "noopener,noreferrer");
}

export function LinkPopover({
  editor,
  state,
  onClose,
  providers,
  markdown,
  onCanvas = false,
}: {
  editor: Editor;
  state: LinkState;
  onClose: (refocus: boolean) => void;
  providers?: RichTextProviders;
  /** The text as Markdown, for its headings. */
  markdown: () => string;
  /** Over a text on the canvas: its keys stay its own. */
  onCanvas?: boolean;
}) {
  const open = state !== null;
  const href = open
    ? ((editor.getAttributes("link").href as string | undefined) ?? "")
    : "";
  const [editing, setEditing] = useState(state?.mode === "edit");
  // Measured each time it opens (`state.key`), not as the text moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured when it opens
  const rect = useMemo(
    () => (open ? selectionRect(editor) : null),
    [open, state?.key, editor],
  );
  const anchor = useRef({ getBoundingClientRect: () => rect ?? new DOMRect() });
  anchor.current.getBoundingClientRect = () => rect ?? new DOMRect();
  useEffect(() => setEditing(state?.mode === "edit"), [state]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose(false);
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align="start"
        side="bottom"
        collisionPadding={8}
        className="w-[min(360px,calc(100vw-16px))] p-0"
        onOpenAutoFocus={(event) => {
          if (!editing) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onKeyDown={onCanvas ? keepCanvasKey : keepMenuKey}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          onClose(true);
        }}
      >
        {editing || !href ? (
          <LinkSearch
            editor={editor}
            current={href}
            providers={providers}
            markdown={markdown}
            onDone={() => onClose(true)}
          />
        ) : (
          <LinkView
            href={href}
            providers={providers}
            onEdit={() => setEditing(true)}
            onRemove={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              onClose(true);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

/** An existing link: where it goes, and what to do with it. */
function LinkView({
  href,
  providers,
  onEdit,
  onRemove,
}: {
  href: string;
  providers?: RichTextProviders;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [warning, setWarning] = useState<string | null>(null);
  const check = providers?.checkLink;
  useEffect(() => {
    setWarning(null);
    if (!check) return;
    const controller = new AbortController();
    check(href, controller.signal)
      .then((problem) => {
        if (!controller.signal.aborted) setWarning(problem);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [href, check]);
  return (
    <div className="grid gap-2 p-2">
      <div className="flex items-center gap-1">
        <Link2 className="ml-1.5 size-3.5 shrink-0 text-(--fr-text-muted)" />
        <span
          className="min-w-0 flex-1 truncate px-1 text-foreground"
          title={href}
          data-testid="rich-text-link-href"
        >
          {href}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-10"
          aria-label="Edit link"
          onClick={onEdit}
        >
          <Pencil />
        </Button>
        {!href.startsWith("#") && !refusedScheme(href) && (
          <Button
            variant="ghost"
            size="icon"
            className="pointer-coarse:size-10"
            aria-label="Open link in a new tab"
            onClick={() => openHref(href)}
          >
            <ArrowUpRight />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-10"
          aria-label="Remove link"
          onClick={onRemove}
        >
          <Link2Off />
        </Button>
      </div>
      {warning && (
        <p
          className="flex items-start gap-1.5 rounded-md bg-(--fr-warning-dimmed) px-2 py-1.5 text-[11px] text-foreground leading-[1.5]"
          role="status"
        >
          <AlertTriangle className="mt-0.5 size-3 shrink-0 text-(--fr-warning)" />
          {warning}
        </p>
      )}
    </div>
  );
}

type Option = LinkSuggestion & { id: string };

/** The search-or-address box. */
function LinkSearch({
  editor,
  current,
  providers,
  markdown,
  onDone,
}: {
  editor: Editor;
  current: string;
  providers?: RichTextProviders;
  /** The text as Markdown, for its headings. */
  markdown: () => string;
  onDone: () => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState(current);
  const [found, setFound] = useState<LinkSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  // The text doesn't change while the box has the focus.
  const [outline] = useState(() => answerOutline(markdown()));
  const search = providers?.searchLinks;
  const trimmed = query.trim();
  const kind = addressKind(trimmed);
  const address = kind ? tidyLinkInput(trimmed) : null;
  const problem = address ? markdownLinkProblem(address) : null;
  // Enter pressed mid-search, to act on once the results for what's typed are in.
  const enterWaiting = useRef(false);

  useEffect(() => {
    setRefused(null);
    if (!search || trimmed.length < 2 || kind === "sure") {
      setFound([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      search(trimmed, controller.signal)
        .then((results) => {
          if (controller.signal.aborted) return;
          setFound(results);
          setSearching(false);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setFound([]);
          setSearching(false);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, kind, search]);

  // A typed address alone; else the site's places and this text's headings,
  // best match first (`rankLinks`), then what was typed if it may be one.
  const options = useMemo(() => {
    const typed: Option[] =
      address && !problem
        ? [{ id: "address", href: address, title: address, kind: "Link" }]
        : [];
    if (kind === "sure") return typed;
    const words = trimmed.toLowerCase().replace(/^#/, "");
    const headings = outline
      .filter((item) => !words || matchQuality(item.text, words) < 4)
      .slice(0, 5)
      .map(
        (item): Option => ({
          id: `#${item.id}`,
          href: `#${item.id}`,
          title: item.text,
          kind: "Heading",
          detail: `On this page · #${item.id}`,
        }),
      );
    const seen = new Set<string>();
    const places: Option[] = [];
    for (const result of found)
      if (!seen.has(result.href)) {
        seen.add(result.href);
        places.push({ ...result, id: result.href });
      }
    return [
      ...rankLinks(trimmed, [
        { tier: 0, items: places },
        { tier: 1, items: headings },
      ]),
      ...typed,
    ];
  }, [kind, address, problem, trimmed, found, outline]);

  useEffect(() => {
    if (active >= options.length) setActive(0);
  }, [options.length, active]);

  const apply = (option: { href: string; title: string }) => {
    const reason = markdownLinkProblem(option.href);
    if (reason) {
      setRefused(reason);
      return;
    }
    if (editor.isActive("link"))
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: option.href })
        .run();
    else insertLink(editor, option.href, option.title);
    onDone();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && options.length) {
      event.preventDefault();
      setActive((index) => (index + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length) {
      event.preventDefault();
      setActive((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      // The list may still be the last search's: wait for this one's.
      if (searching) enterWaiting.current = true;
      else choose();
    }
  };

  const choose = () => {
    const option = options[active];
    if (option) apply(option);
    else if (trimmed) apply({ href: tidyLinkInput(trimmed), title: trimmed });
  };

  useEffect(() => {
    if (searching || !enterWaiting.current) return;
    enterWaiting.current = false;
    choose();
  });

  const message = refused ?? (kind === "sure" ? problem : null);
  return (
    <div className="grid">
      <div className="flex items-center gap-2 border-(--fr-menu-separator) border-b px-3">
        <Link2 className="size-3.5 shrink-0 text-(--fr-text-muted)" />
        <input
          // biome-ignore lint/a11y/noAutofocus: the box opens to be typed in
          autoFocus
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-activedescendant={
            options[active] ? `${listId}-${active}` : undefined
          }
          aria-label="Search pages or type an address"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${listId}-message` : undefined}
          placeholder="Search pages, or paste a link"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            enterWaiting.current = false;
          }}
          onKeyDown={onKeyDown}
          className="h-11 min-w-0 flex-1 border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-(--fr-input-placeholder) pointer-coarse:text-[16px]"
          data-testid="rich-text-link-input"
        />
        {searching && <Spinner className="size-3.5" />}
      </div>
      {message && (
        <p
          id={`${listId}-message`}
          role="alert"
          className="flex items-start gap-1.5 px-3 pt-2 text-[11px] text-destructive leading-[1.5]"
        >
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          {message}
        </p>
      )}
      <div
        id={listId}
        role="listbox"
        aria-label="Places to link to"
        className="max-h-[min(300px,40vh)] overflow-y-auto overscroll-contain p-1.5 empty:hidden"
      >
        {options.map((option, index) => (
          <div
            key={option.id}
            id={`${listId}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            data-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => apply(option)}
            onKeyDown={() => undefined}
            className="flex min-h-9 cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] outline-none data-[selected=true]:bg-accent pointer-coarse:min-h-11"
          >
            {option.kind === "Heading" ? (
              <Hash className="size-3.5 shrink-0 text-(--fr-text-muted)" />
            ) : (
              <Link2 className="size-3.5 shrink-0 text-(--fr-text-muted)" />
            )}
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-foreground">{option.title}</span>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                {option.detail ?? option.href}
              </span>
            </span>
            {/* The kind stays put, so the row doesn't shift as it's chosen. */}
            <span className="flex shrink-0 items-center gap-1.5 text-(--fr-text-muted) text-[11px]">
              {option.kind}
              <CornerDownLeft
                className={cn(
                  "size-3",
                  index === active ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
            </span>
          </div>
        ))}
      </div>
      {!options.length && !message && (
        <p className="px-3 py-2.5 text-(--fr-text-muted) text-[11px] leading-[1.5]">
          {trimmed.length >= 2 && !searching && search
            ? `Nothing on the site matches “${trimmed}”. Type a full address to link to it.`
            : "A page on this site (/pricing), a heading (#…), https://, an email or a phone number."}
        </p>
      )}
    </div>
  );
}

/**
 * Links the selection to `href`, or with nothing selected types `text` as
 * the link, the cursor after it and outside it.
 */
export function insertLink(editor: Editor, href: string, text: string) {
  const chain = editor.chain().focus();
  if (!editor.state.selection.empty) chain.setLink({ href }).run();
  else
    chain
      .insertContent({
        type: "text",
        text,
        marks: [{ type: "link", attrs: { href } }],
      })
      .unsetMark("link")
      .run();
}

/** The link around a position, as a range, if there is one. */
export function linkRangeAt(editor: Editor, pos: number) {
  const type = editor.schema.marks.link;
  if (!type) return null;
  return getMarkRange(editor.state.doc.resolve(pos), type) ?? null;
}
