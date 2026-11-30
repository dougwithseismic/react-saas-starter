import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

/** A raised surface for one topic, with optional header and footer bands. */
export function Card({
  className,
  interactive,
  ...props
}: ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      data-slot="card"
      className={cn(
        "grid overflow-hidden rounded-xl border border-(--fr-card-border) bg-card shadow-card",
        interactive &&
          "transition-[border-color,box-shadow,transform] duration-(--duration-base) ease-(--ease-out) hover:-translate-y-px hover:border-(--fr-text-muted)/30 hover:shadow-popover",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex items-start gap-3 px-4 pt-4", className)}
    >
      {icon && (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
          {icon}
        </span>
      )}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h3 className="font-[550] text-[13px] text-foreground">{title}</h3>
        {description && (
          <p className="text-muted-foreground leading-[1.55]">{description}</p>
        )}
      </div>
      {action && (
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      )}
    </div>
  );
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("grid gap-3 p-4", className)}
      {...props}
    />
  );
}

/** A tinted band at the bottom: a hint on the left, actions on the right. */
export function CardFooter({
  hint,
  children,
  className,
}: {
  hint?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex min-h-12 flex-wrap items-center justify-between gap-2.5 border-(--fr-card-border) border-t bg-(--fr-input)/60 px-4 py-2.5",
        className,
      )}
    >
      <span className="text-(--fr-text-muted) leading-[1.5]">{hint}</span>
      {children && <div className="ml-auto flex gap-2">{children}</div>}
    </div>
  );
}

/**
 * A line with a label, a value and room for an action, in a bordered list or
 * a card without padding. It brings its own inset, so its content never
 * touches the list's edge.
 */
export function ListRow({
  leading,
  title,
  description,
  trailing,
  className,
}: {
  leading?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="list-row"
      className={cn(
        "flex min-h-13 flex-wrap items-center gap-3 border-(--fr-card-border) border-b px-3 py-2.5 last:border-b-0 sm:flex-nowrap",
        className,
      )}
    >
      {leading}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate font-[550] text-foreground">{title}</span>
        {description && (
          <span className="truncate text-(--fr-text-muted)">{description}</span>
        )}
      </div>
      {trailing && (
        <div className="flex shrink-0 items-center gap-2">{trailing}</div>
      )}
    </div>
  );
}

/** A divider with a word in the middle ("or continue with"). */
export function Divider({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> can't hold the label
    <div
      data-slot="divider"
      role="separator"
      className={cn(
        "flex items-center gap-3 text-(--fr-text-muted) text-[11px]",
        className,
      )}
    >
      <span className="h-px flex-1 bg-border" />
      {children}
      {children && <span className="h-px flex-1 bg-border" />}
    </div>
  );
}
