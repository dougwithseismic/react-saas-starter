import { Badge, Button, cn, SearchField, SidePanel, TableRow } from "@repo/ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { type Layer, openLayer, openLayers, placeOf } from "../../lib/layers";

/** The 51px bar above a table: title, count, search and actions. */
export function ListToolbar({
  title,
  total,
  search,
  onSearch,
  searchLabel,
  titleOnPhones = true,
  children,
}: {
  title: string;
  total?: number;
  search?: string;
  onSearch?: (value: string) => void;
  searchLabel?: string;
  /** False when the toolbar's own controls need the room on a phone, where
   * the section menu above already names the page. */
  titleOnPhones?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-12.75 shrink-0 items-center gap-2.5 border-border border-b px-2.5">
      <h1
        className={cn(
          "pl-2.5 font-[550] text-[12px] text-foreground",
          !titleOnPhones && "max-sm:sr-only",
        )}
      >
        {title}
      </h1>
      {total !== undefined && <Badge variant="count">{total}</Badge>}
      <div className="flex-1" />
      {onSearch && (
        <ListSearch
          search={search}
          onSearch={onSearch}
          label={searchLabel ?? `Search ${title.toLowerCase()}`}
          className="w-50 max-sm:w-36"
        />
      )}
      {children}
    </div>
  );
}

/** A list's search box, kept in the URL as `q` once typing pauses. */
export function ListSearch({
  search,
  onSearch,
  label,
  className,
}: {
  search?: string;
  onSearch: (value: string) => void;
  label: string;
  className?: string;
}) {
  const [value, setValue] = useState(search ?? "");
  useEffect(() => setValue(search ?? ""), [search]);
  // Waits for a pause in typing before the URL (and the query) changes.
  // Compared trimmed, as the URL keeps it: a trailing space changes nothing.
  useEffect(() => {
    if (value.trim() === (search ?? "")) return;
    const timer = setTimeout(() => onSearch(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value, search, onSearch]);
  return (
    <SearchField
      aria-label={label}
      placeholder="Search…"
      value={value}
      // The lists' URLs keep up to 200 characters.
      maxLength={200}
      onChange={(event) => setValue(event.target.value)}
      className={className}
    />
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= pageSize) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <div className="flex h-12.75 shrink-0 items-center justify-end gap-1.25 border-border border-t px-2.5 text-muted-foreground">
      <span className="mr-2.5">
        {first}–{last} of {total}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Next page"
        disabled={last >= total}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

// Controls in a row keep their own clicks and keys.
const rowControls =
  "a, button, input, label, select, textarea, [role=checkbox], [role=menuitem], [data-row-control]";

/** Whether the row itself was clicked, not a control in it or a menu it opened. */
function onRow(event: SyntheticEvent<HTMLElement>) {
  const row = event.currentTarget;
  const target = event.target as Element;
  const control = target.closest(rowControls);
  return row.contains(target) && !(control && row.contains(control));
}

/** A table row that acts on click, Enter or Space. */
export function ClickableRow({
  onActivate,
  onKeyDown,
  onDoubleClick,
  className,
  ...props
}: ComponentProps<"tr"> & { onActivate: () => void }) {
  return (
    <TableRow
      tabIndex={0}
      onClick={(event) => {
        if (onRow(event)) onActivate();
      }}
      onDoubleClick={(event) => {
        if (onRow(event)) onDoubleClick?.(event);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate();
        }
      }}
      className={cn(
        // The system's focus ring, inside the row as on a grid card.
        "cursor-default outline-none focus-visible:bg-muted focus-visible:outline-2 focus-visible:outline-tint focus-visible:outline-solid focus-visible:-outline-offset-2",
        className,
      )}
      {...props}
    />
  );
}

/** A table row that selects on click or Enter, like a CMS item. */
export function SelectableRow({
  selected,
  onSelect,
  ...props
}: ComponentProps<"tr"> & { selected: boolean; onSelect: () => void }) {
  return (
    <ClickableRow
      aria-selected={selected}
      data-state={selected ? "selected" : undefined}
      onActivate={onSelect}
      {...props}
    />
  );
}

/** A group's tick box: ticked when every item is, a dash when some are. */
export const tickState = (ticked: number, total: number) =>
  ticked === 0 ? false : ticked === total ? true : ("indeterminate" as const);

/** The set with these ids added, or taken out. */
export function withIds<T>(set: ReadonlySet<T>, ids: Iterable<T>, on: boolean) {
  const next = new Set(set);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

// Escape in these is theirs.
const ownEscape =
  "input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog";
// The shown item's row in the list beside the drawer.
const shownRow = 'tr[aria-selected="true"], [role=row][aria-selected="true"]';
const focusable = "a[href], button, input, select, textarea, [tabindex]";

// Where a drawer sits among the open layers: its place in the stack, and
// whether it's drawn over the layers under it.
type Place = { at: number; over: boolean };

// Next and Previous show another item by putting a new drawer in the old
// one's place. It inherits what opened the first one, its place among the
// layers (under a navigation opened after it, say) and, when focus was in
// the drawer, focus on the same control.
let handoff: {
  slot: Element;
  opener: Element | null;
  focus: string | null;
  place: Place;
} | null = null;

/** The first match outside the drawer, in the nearest container that has one. */
function besideDrawer(drawer: Element, selector: string) {
  for (let at = drawer.parentElement; at; at = at.parentElement) {
    for (const match of at.querySelectorAll(selector))
      if (!drawer.contains(match)) return match;
    if (at.matches("main, body")) return null;
  }
  return null;
}

/** A control's name, to find the same one in the next drawer. */
const nameOf = (element: Element) =>
  `${element.tagName} ${element.getAttribute("aria-label") ?? element.textContent?.trim() ?? ""}`;

/** Focuses the first of these that's in the page and takes focus. */
function focusFirst(
  elements: (Element | null | undefined)[],
  options?: FocusOptions,
) {
  for (const element of elements) {
    if (!(element instanceof HTMLElement) || !element.isConnected) continue;
    if (element.tagName === "TABLE" && !element.hasAttribute("tabindex"))
      element.tabIndex = -1;
    element.focus(options);
    if (document.activeElement === element) return;
  }
}

/**
 * The right-hand panel for the selected item. Where it covers the page it
 * takes focus when it opens. Escape closes it, from the panel or the list
 * (not from a text field, menu or dialog, nor while a layer opened after it
 * is open), and focus goes to the shown item's row, else to what opened it,
 * else to the list. Showing another item in it (Next, Previous) leaves
 * focus where it was.
 */
export function Inspector({
  title,
  onClose,
  className,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const opener = useRef<Element | null>(null);
  const started = useRef(false);
  // Its place among the layers, kept across Strict Mode's second run.
  const place = useRef<Place | null>(null);
  // Where focus goes when it closes, noted while it's open.
  const back = useRef<{ row: Element | null; table: Element | null }>({
    row: null,
    table: null,
  });
  const note = () => {
    const node = panel.current;
    if (!node) return;
    const row = besideDrawer(node, shownRow);
    back.current = {
      row,
      table: row?.closest("table") ?? besideDrawer(node, "table"),
    };
  };
  const closeNow = () => {
    note();
    close.current();
  };
  // Opened over another layer, it's drawn over it too.
  const [over, setOver] = useState(false);
  // After every render: the list beside it renders with it.
  useEffect(note);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per drawer; closeNow reads refs
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const slot = node.parentElement;
    const title = heading.current;
    const inherited = handoff && handoff.slot === slot ? handoff : null;
    if (inherited) handoff = null;
    place.current ??= inherited?.place ?? {
      at: openLayers(),
      over: openLayers() > 0,
    };
    setOver(place.current.over);
    // The control focused in this drawer, if focus is in it.
    let inside: Element | null = null;
    const onFocusIn = (event: FocusEvent) => {
      inside =
        event.target instanceof Element && node.contains(event.target)
          ? event.target
          : null;
    };
    // Focus that leaves for nowhere (a click on a blank part of the page)
    // has no focusin, so it's checked once it has gone. A drawer taken out
    // of the page keeps what it had, for the next one.
    const onFocusOut = () =>
      queueMicrotask(() => {
        if (node.isConnected && !node.contains(document.activeElement))
          inside = null;
      });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    // Once, though Strict Mode runs effects twice.
    if (!started.current) {
      started.current = true;
      opener.current = inherited ? inherited.opener : document.activeElement;
      const wanted = inherited?.focus;
      if (wanted) {
        const same = [...node.querySelectorAll(focusable)].find(
          (element) => nameOf(element) === wanted,
        );
        focusFirst([same, title], { preventScroll: true });
      } else if (!inherited && getComputedStyle(node).position === "fixed")
        // Narrow, it covers the page instead of sitting beside the list.
        focusFirst([title], { preventScroll: true });
    }
    if (node.contains(document.activeElement)) inside = document.activeElement;
    const layer: Layer = {
      name: "details",
      close: closeNow,
      takes: (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const owner = target?.closest(ownEscape);
        return !owner || owner.contains(node);
      },
    };
    const removeLayer = openLayer(layer, place.current.at);
    return () => {
      const kept: Place = {
        at: placeOf(layer),
        over: place.current?.over ?? false,
      };
      place.current = kept;
      removeLayer();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      // Still in the page: Strict Mode checking the effect.
      if (node.isConnected) return;
      const focused = document.activeElement;
      const lost = !focused || focused === document.body;
      const next = [...(slot?.children ?? [])].find((child) =>
        child.matches("[data-inspector]"),
      );
      if (slot && next) {
        handoff = {
          slot,
          opener: opener.current,
          focus: lost && inside ? nameOf(inside) : null,
          place: kept,
        };
        // The new drawer takes it in this same pass, or nothing does.
        queueMicrotask(() => {
          handoff = null;
        });
        return;
      }
      // Closed. Focus moves if it was lost, or is still on the list's row
      // that opened it; not if it's moved on to something else.
      const { row, table } = back.current;
      if (lost || (focused === opener.current && table?.contains(focused)))
        focusFirst([row, opener.current, table]);
    };
  }, []);
  return (
    <SidePanel
      ref={panel}
      side="right"
      aria-label="Details"
      data-inspector=""
      className={cn(
        "max-[1099px]:fixed max-[1099px]:inset-y-0 max-[1099px]:right-0 max-[1099px]:z-20 max-[1099px]:shadow-popover",
        over && "max-[1099px]:z-50",
        className,
      )}
    >
      <div className="flex h-12.75 shrink-0 items-center justify-between gap-2.5 pl-2.5">
        <h2
          ref={heading}
          tabIndex={-1}
          className="truncate font-[550] text-[12px] text-foreground outline-none"
        >
          {title}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={closeNow}
        >
          <X />
        </Button>
      </div>
      {children}
    </SidePanel>
  );
}

/** A read-only property in the inspector. */
export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-10 grid-cols-[90px_1fr] items-center gap-2.5 pl-2.5">
      <span className="text-label">{label}</span>
      <span className="min-w-0 truncate text-foreground">{children}</span>
    </div>
  );
}

export function EmptyRow({
  columns,
  children,
}: {
  columns: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td
        colSpan={columns}
        className="h-25 px-4 text-center whitespace-normal text-muted-foreground"
      >
        {children}
      </td>
    </tr>
  );
}

/** A figure with a label, a hint and an optional chart under it. */
export function Tile({
  label,
  value,
  hint,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 pt-2.5 pb-3">
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="truncate font-[550] text-[18px] text-foreground tabular-nums leading-6">
        {value}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      {children && <div className="pt-2">{children}</div>}
    </div>
  );
}
