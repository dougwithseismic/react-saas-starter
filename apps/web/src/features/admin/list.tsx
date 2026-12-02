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
  const [value, setValue] = useState(search ?? "");
  useEffect(() => setValue(search ?? ""), [search]);
  // Waits for a pause in typing before the URL (and the query) changes.
  useEffect(() => {
    if (!onSearch || value === (search ?? "")) return;
    const timer = setTimeout(() => onSearch(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value, search, onSearch]);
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
        <SearchField
          aria-label={searchLabel ?? `Search ${title.toLowerCase()}`}
          placeholder="Search…"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="w-50 max-sm:w-36"
        />
      )}
      {children}
    </div>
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
        "cursor-default outline-none focus-visible:bg-muted",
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

// Narrower than this the inspector covers the page instead of sitting
// beside the list.
const overlayQuery = "(max-width: 1099px)";
// Escape in these is theirs.
const ownEscape =
  "input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox], dialog";

/**
 * The right-hand panel for the selected item. Where it covers the page it
 * takes focus when it opens. Escape closes it, from the panel or the list
 * (not from a text field, menu or dialog), and focus goes back to what
 * opened it.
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
  useEffect(() => {
    const opener = document.activeElement;
    const node = panel.current;
    if (window.matchMedia(overlayQuery).matches) heading.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // Radix menus and dialogs take theirs first and mark it.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      const owner = target?.closest(ownEscape);
      if (owner && !owner.contains(node)) return;
      event.preventDefault();
      close.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      // Unless focus has moved on to something else on the page.
      const focused = document.activeElement;
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (!focused || focused === document.body || node?.contains(focused))
      )
        opener.focus();
    };
  }, []);
  return (
    <SidePanel
      ref={panel}
      side="right"
      aria-label="Details"
      className={cn(
        "max-[1099px]:fixed max-[1099px]:inset-y-0 max-[1099px]:right-0 max-[1099px]:z-20 max-[1099px]:shadow-popover",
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
          onClick={onClose}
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
