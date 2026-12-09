/*
 * The pages list as a grid (PRD 107, part B): every page as a large live
 * preview of its draft, grouped by the folders the list shows. Admin →
 * Pages and Admin → Design → Pages both draw it; a click does what a row's
 * click does there.
 */
import { type PageSummary, pageName, pagePath } from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { ChevronRight, Folder, FolderOpen, Scan } from "lucide-react";
import type { ReactNode } from "react";
import { PagePreview } from "../design/preview";
import { count } from "../experiments/queries";
import { type PageGroup, sharedGroup } from "./page-folders";

export function groupTitle(folder: string) {
  if (folder === "") return "Pages";
  if (folder === sharedGroup) return "Shared and special pages";
  return `${pagePath(folder)}/`;
}

/**
 * A section of the grid: a heading that opens and closes it, and its cards.
 * Without `onToggle` the heading is only a heading, held open.
 */
export function GridSection({
  id,
  title,
  total,
  open,
  onToggle,
  icon,
  action,
  description,
  children,
}: {
  id: string;
  title: string;
  total: number;
  open: boolean;
  onToggle?: () => void;
  icon?: ReactNode;
  action?: ReactNode;
  /** A line under the heading, at the title's edge. */
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} data-grid-section={id} className="grid gap-3">
      <div className="flex min-w-0 items-center gap-1">
        {onToggle ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 font-[550] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-tint"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-(--fr-text-muted) transition-transform",
                open && "rotate-90",
              )}
            />
            {icon}
            <span className="truncate">{title}</span>
          </button>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 py-1 pr-1.5 pl-6.5 font-[550] text-foreground">
            {icon}
            <span className="truncate">{title}</span>
          </span>
        )}
        <Badge variant="count">{count(total)}</Badge>
        {action}
      </div>
      {description && <div className="-mt-2 pl-6.5">{description}</div>}
      {open && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
          {children}
        </ul>
      )}
    </section>
  );
}

/** One card of the grid: the live preview over its name, address and state. */
export function GridCard({
  title,
  detail,
  status,
  preview,
  selected,
  dimmed,
  onOpen,
  onDoubleClick,
  label,
  menu,
}: {
  title: string;
  detail: ReactNode;
  status?: ReactNode;
  preview: ReactNode;
  /**
   * Whether it's the card selected, where a click selects (a toggle the
   * button says is pressed or not). Left out where a click opens it: then
   * it's a plain button, never pressed.
   */
  selected?: boolean;
  /** Not what's being looked for ("Show usage"): faded. */
  dimmed?: boolean;
  onOpen: () => void;
  onDoubleClick?: () => void;
  /** What the click does, for screen readers. */
  label: string;
  /** The card's own actions, over its top corner. */
  menu?: ReactNode;
}) {
  return (
    <li
      data-grid-card=""
      aria-label={title}
      className={cn(
        "group relative grid overflow-hidden rounded-(--fr-radius-card) border border-(--fr-card-border) bg-card shadow-card transition-opacity",
        selected && "ring-2 ring-tint",
        dimmed && "opacity-40",
      )}
    >
      <div className="border-(--fr-card-border) border-b">{preview}</div>
      <div className="grid min-w-0 gap-1 px-3 py-2.5">
        <span className="truncate font-[550] text-foreground">{title}</span>
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
            {detail}
          </span>
          {status}
        </span>
      </div>
      {/* The whole card opens it. */}
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={(event) => {
          // Where one click opens it, a double-click's second click would
          // open it again.
          if (!onDoubleClick && event.detail > 1) return;
          onOpen();
        }}
        onDoubleClick={onDoubleClick}
        className="absolute inset-0 rounded-(--fr-radius-card) outline-none focus-visible:ring-2 focus-visible:ring-tint focus-visible:ring-inset"
      />
      {menu && (
        <div className="absolute top-2 right-2 rounded-(--fr-radius-control) bg-card/90 shadow-card">
          {menu}
        </div>
      )}
    </li>
  );
}

export function PagesGrid({
  groups,
  closed,
  onToggle,
  onFolder,
  opens = false,
  selected,
  marked,
  onOpen,
  onEdit,
  status,
  openLabel,
  after,
}: {
  groups: PageGroup[];
  /** Groups closed, by folder; shared with the list's closed folders. */
  closed: ReadonlySet<string>;
  onToggle: (folder: string) => void;
  /** Shows one folder alone. */
  onFolder: (folder: string) => void;
  /**
   * A click opens the page (Design, a content editor) rather than selecting
   * it for the inspector: then no card is a toggle.
   */
  opens?: boolean;
  /** The page selected, where a click selects one. */
  selected?: string;
  /** Pages being looked for ("Show usage"); the others fade. */
  marked?: ReadonlySet<string>;
  onOpen: (page: PageSummary) => void;
  /** A double-click: left out where the click has gone somewhere already. */
  onEdit?: (page: PageSummary) => void;
  status: (page: PageSummary) => ReactNode;
  openLabel: (page: PageSummary) => string;
  /** More sections under the pages: Design's app screens. */
  after?: ReactNode;
}) {
  return (
    <div data-pages-grid="" className="grid gap-8 p-5 max-sm:p-3">
      {groups.map((group) => {
        const open = !closed.has(group.folder);
        const folder = group.folder !== "" && group.folder !== sharedGroup;
        const Icon = open ? FolderOpen : Folder;
        return (
          <GridSection
            key={group.folder}
            id={group.folder || "root"}
            title={groupTitle(group.folder)}
            total={group.pages.length}
            open={open}
            onToggle={() => onToggle(group.folder)}
            icon={
              folder ? (
                <Icon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-(--fr-text-muted)"
                />
              ) : undefined
            }
            action={
              folder ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Show only ${groupTitle(group.folder)}`}
                  title="Show only this folder"
                  onClick={() => onFolder(group.folder)}
                >
                  <Scan />
                </Button>
              ) : undefined
            }
          >
            {group.pages.map((page) => (
              <GridCard
                key={page.id}
                title={page.title}
                detail={
                  group.folder === sharedGroup
                    ? pageName(page.slug)
                    : pagePath(page.slug)
                }
                status={status(page)}
                selected={opens ? undefined : selected === page.id}
                dimmed={marked ? !marked.has(page.id) : false}
                label={openLabel(page)}
                onOpen={() => onOpen(page)}
                onDoubleClick={onEdit && (() => onEdit(page))}
                preview={<PagePreview pageId={page.id} title={page.title} />}
              />
            ))}
          </GridSection>
        );
      })}
      {after}
    </div>
  );
}
