/*
 * Framer's editor chrome as layout primitives: the 51px top bar, 260px side
 * panels, 48px panel sections, 30px list rows, 40px property rows, the
 * floating bottom toolbar and the settings column. They carry no behaviour.
 */
import { ChevronRight, Plus, Search } from "lucide-react";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

export function TopBar({
  className,
  start,
  center,
  end,
  stack = false,
  ...props
}: Omit<ComponentProps<"header">, "children"> & {
  start?: ReactNode;
  center?: ReactNode;
  end?: ReactNode;
  /** On a phone, `end` takes a row of its own under `start` and `center`. */
  stack?: boolean;
}) {
  return (
    <header
      data-slot="top-bar"
      className={cn(
        "relative z-10 grid h-12.75 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2.5 border-border border-b bg-panel px-2.5",
        stack &&
          "max-sm:h-auto max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-1 max-sm:py-1.75",
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-1.25">{start}</div>
      <div className="flex min-w-0 items-center justify-center gap-1.25">
        {center}
      </div>
      <div
        className={cn(
          "flex min-w-0 items-center justify-end gap-1.25",
          stack && "max-sm:col-span-2",
        )}
      >
        {end}
      </div>
    </header>
  );
}

export function SidePanel({
  className,
  side = "left",
  ...props
}: ComponentProps<"aside"> & { side?: "left" | "right" }) {
  return (
    <aside
      data-slot="side-panel"
      data-side={side}
      className={cn(
        "flex w-65 shrink-0 flex-col overflow-y-auto overscroll-contain border-border bg-panel px-2.5",
        side === "left" ? "border-r" : "border-l",
        className,
      )}
      {...props}
    />
  );
}

/** The block under the panel tabs: a divider, then 10px above and below. */
export function PanelBlock({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-block"
      className={cn(
        "flex flex-col gap-2.5 border-border border-t py-2.5",
        className,
      )}
      {...props}
    />
  );
}

export function SearchField({ className, ...props }: ComponentProps<"input">) {
  return (
    <div
      data-slot="search-field"
      className={cn(
        "relative flex h-7.5 items-center rounded-md bg-input pl-2.5 text-muted-foreground",
        className,
      )}
    >
      <Search className="size-3 shrink-0" strokeWidth={1.5} />
      <input
        type="search"
        className="h-full w-full min-w-0 border-0 bg-transparent pr-1 pb-px pl-[7px] text-(--fr-input-text) outline-none placeholder:text-(--fr-input-placeholder)"
        {...props}
      />
    </div>
  );
}

/** A 48px section heading with a divider above, as in every Framer panel. */
export function PanelSection({
  title,
  action,
  onAction,
  actionLabel,
  className,
  children,
  sticky = false,
}: {
  title: ReactNode;
  action?: ReactNode;
  onAction?: () => void;
  actionLabel?: string;
  className?: string;
  children?: ReactNode;
  sticky?: boolean;
}) {
  return (
    <section data-slot="panel-section" className={cn("pb-2.5", className)}>
      <div
        className={cn(
          "flex h-12 items-center justify-between border-border border-t bg-panel",
          sticky && "sticky top-0 z-1",
        )}
      >
        <h3 className="pl-1.25 font-[550] text-foreground">{title}</h3>
        {action ??
          (onAction && (
            <button
              type="button"
              aria-label={actionLabel ?? "Add"}
              onClick={onAction}
              className="flex size-7.5 items-center justify-center rounded-md text-(--fr-text-muted) hover:text-foreground"
            >
              <Plus className="size-3" />
            </button>
          ))}
      </div>
      {children}
    </section>
  );
}

/**
 * A 30px list row (pages, layers, assets, admin navigation). Depth indents by
 * 21px; `selected` is the blue layer highlight, `active` the grey page one.
 */
export function PanelRow({
  icon,
  label,
  trailing,
  depth = 0,
  expandable,
  expanded,
  onToggle,
  active,
  selected,
  asChild,
  className,
  iconClassName,
  children,
  ...props
}: Omit<ComponentProps<"button">, "children"> & {
  icon?: ReactNode;
  label?: ReactNode;
  trailing?: ReactNode;
  depth?: number;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  active?: boolean;
  selected?: boolean;
  asChild?: boolean;
  iconClassName?: string;
  children?: ReactNode;
}) {
  const Component = asChild ? Slot.Root : "button";
  const body = (
    <>
      {expandable ? (
        <span
          aria-hidden
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onToggle?.();
          }}
          className="-ml-2.5 flex size-4 shrink-0 items-center justify-center"
        >
          <ChevronRight
            className={cn(
              "size-1.5 text-(--fr-text-muted) transition-transform",
              expanded && "rotate-90",
              (selected || active) && "text-current",
            )}
            strokeWidth={3}
          />
        </span>
      ) : (
        <span aria-hidden className="-ml-2.5 size-4 shrink-0" />
      )}
      {icon && (
        <span
          className={cn(
            "flex size-3 shrink-0 items-center justify-center text-[#888] [&_svg]:size-3",
            (selected || active) && "text-current",
            iconClassName,
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {trailing && (
        <span className="flex shrink-0 items-center pr-2.5 pl-2 text-(--fr-text-muted) text-[10px]">
          {trailing}
        </span>
      )}
    </>
  );
  return (
    <Component
      data-slot="panel-row"
      data-active={active || undefined}
      data-selected={selected || undefined}
      type={asChild ? undefined : "button"}
      style={{ paddingLeft: 15 + depth * 21 }}
      className={cn(
        "group flex h-7.5 w-full shrink-0 items-center gap-2.5 rounded-md text-muted-foreground no-underline outline-none hover:text-foreground hover:no-underline focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-muted text-foreground",
        selected && "bg-tint text-white hover:text-white",
        className,
      )}
      {...props}
    >
      {body}
      {asChild && <Slot.Slottable>{children}</Slot.Slottable>}
    </Component>
  );
}

/** A labelled property on a 40px step, as in Framer's style panel. */
export function PropertyRow({
  label,
  children,
  className,
  htmlFor,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div
      data-slot="property-row"
      className={cn(
        "grid min-h-10 grid-cols-[1fr_135px] items-center gap-2.5 py-1.25 pl-2.5",
        className,
      )}
    >
      <label htmlFor={htmlFor} className="block truncate text-label">
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-2.5">{children}</div>
    </div>
  );
}

/** The floating toolbar pinned 10px above the bottom of Framer's canvas. */
export function FloatingToolbar({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-toolbar"
      role="toolbar"
      className={cn(
        "-translate-x-1/2 absolute bottom-2.5 left-1/2 z-10 flex items-center gap-1.25 rounded-2xl bg-panel p-2.5 shadow-toolbar",
        className,
      )}
      {...props}
    />
  );
}

/** The 720px settings column with its 16px page title. */
export function SettingsPage({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-slot="settings-page"
      className={cn(
        "mx-auto grid w-full max-w-180 gap-7.5 px-5 pt-10 pb-20",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-5">
        <div className="grid gap-1">
          <h1 className="font-[550] text-[16px] text-foreground leading-[1.4]">
            {title}
          </h1>
          {description && (
            <p className="text-muted-foreground leading-[1.6]">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 gap-2.5">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** A settings group: a 13px heading over a 15px-cornered card. */
export function SettingsCard({
  title,
  description,
  className,
  children,
  find,
}: {
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
  /** The setting's key, for the admin's ⌘K bar to land on (`data-find`). */
  find?: string;
}) {
  return (
    <section
      data-slot="settings-card"
      data-find={find}
      className="grid gap-2.5"
    >
      {(title || description) && (
        <div className="grid gap-1">
          {title && (
            <h2 className="font-[550] text-[13px] text-foreground">{title}</h2>
          )}
          {description && (
            <p className="text-muted-foreground leading-[1.6]">{description}</p>
          )}
        </div>
      )}
      <div
        className={cn(
          "grid gap-3 rounded-xl border border-(--fr-card-border) bg-card p-3.25 shadow-card",
          className,
        )}
      >
        {children}
      </div>
    </section>
  );
}
