import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

/**
 * One stop of a guided tour: where you are, what to look at, and how to move
 * on. It only draws the card; the caller places it next to the thing it
 * explains (a popover), in the middle of the screen, or as a bottom sheet on
 * phones, and owns the keys and focus.
 */
export function Coachmark({
  title,
  step,
  actions,
  footer,
  layout = "popover",
  titleId,
  bodyId,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  title: ReactNode;
  /** One-based position and total; leave out for an offer or a notice. */
  step?: { number: number; total: number };
  /** Links or buttons that belong to this stop, under the text. */
  actions?: ReactNode;
  /** Back, Next and Skip. */
  footer: ReactNode;
  layout?: "popover" | "centered" | "sheet";
  titleId?: string;
  bodyId?: string;
}) {
  return (
    <div
      data-slot="coachmark"
      data-layout={layout}
      className={cn(
        "grid gap-3 bg-(--fr-popover) p-4 text-popover-foreground shadow-(--fr-modal-shadow) outline-none",
        layout === "popover" &&
          "w-[min(340px,calc(100vw-24px))] rounded-(--fr-radius-card) motion-safe:animate-in-pop",
        layout === "centered" &&
          "w-[min(380px,calc(100vw-32px))] rounded-(--fr-radius-card) motion-safe:animate-in-pop",
        layout === "sheet" &&
          "w-full rounded-(--fr-radius-card) pb-[max(16px,env(safe-area-inset-bottom))] motion-safe:animate-in-rise",
        className,
      )}
      {...props}
    >
      {step && <CoachmarkProgress {...step} />}
      <div className="grid gap-1">
        <h2 id={titleId} className="font-[550] text-[13px] text-foreground">
          {title}
        </h2>
        <div id={bodyId} className="text-muted-foreground leading-[1.6]">
          {children}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {footer}
      </div>
    </div>
  );
}

/** Short bars for each stop, and the count in words. */
export function CoachmarkProgress({
  number,
  total,
  className,
}: {
  number: number;
  total: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span aria-hidden className="flex gap-1">
        {Array.from({ length: total }, (_, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions
            key={index}
            className={cn(
              "h-1 w-4 rounded-full transition-colors duration-(--duration-base)",
              index < number ? "bg-tint" : "bg-(--fr-input)",
            )}
          />
        ))}
      </span>
      <span className="text-[11px] text-(--fr-text-muted) tabular-nums">
        Step {number} of {total}
      </span>
    </div>
  );
}
