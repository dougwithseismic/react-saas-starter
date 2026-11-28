import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

/** A ring that turns; inherits the text colour and the icon size. */
export function Spinner({
  className,
  label,
}: {
  className?: string;
  /** Announced to screen readers; omit when the parent already says it. */
  label?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "size-3.5 shrink-0 animate-[spin_0.7s_linear_infinite]",
        className,
      )}
    >
      <circle
        cx="8"
        cy="8"
        r="6.5"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <path
        d="M14.5 8A6.5 6.5 0 0 0 8 1.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** A placeholder in the shape of the content that is on its way. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn(
        "rounded-md bg-[linear-gradient(90deg,var(--fr-input)_25%,var(--fr-button-hover)_50%,var(--fr-input)_75%)] bg-size-[200%_100%] animate-[shimmer_1.6s_ease-in-out_infinite]",
        className,
      )}
      {...props}
    />
  );
}

/** Progress from 0 to 100. Leave `value` out for an indeterminate bar. */
export function Progress({
  value,
  label,
  className,
  tone = "tint",
}: {
  value?: number;
  label: string;
  className?: string;
  tone?: "tint" | "success" | "warning" | "destructive";
}) {
  const clamped =
    value === undefined ? undefined : Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn(
        "relative h-1.5 w-full overflow-hidden rounded-full bg-(--fr-input)",
        className,
      )}
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-out)",
          {
            tint: "bg-tint",
            success: "bg-success",
            warning: "bg-warning",
            destructive: "bg-destructive",
          }[tone],
          clamped === undefined &&
            "w-2/5 animate-[loading-slide_1.1s_cubic-bezier(0.4,0,0.2,1)_infinite]",
        )}
        style={clamped === undefined ? undefined : { width: `${clamped}%` }}
      />
    </div>
  );
}

/** A circular progress ring with the count in the middle. */
export function ProgressRing({
  value,
  size = 36,
  label,
  children,
  className,
}: {
  value: number;
  size?: number;
  label: string;
  children?: ReactNode;
  className?: string;
}) {
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--fr-input)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={clamped >= 100 ? "var(--fr-success)" : "var(--fr-tint)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          className="transition-[stroke-dashoffset] duration-(--duration-slow) ease-(--ease-out)"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-[550] text-[10px] text-foreground tabular-nums">
        {children}
      </span>
    </div>
  );
}

/**
 * What to show when a list has nothing in it: say what belongs here, why it
 * helps, and offer the one action that fills it.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondary,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  secondary?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      {icon && (
        <span className="flex size-10 items-center justify-center rounded-[10px] bg-panel text-muted-foreground shadow-card ring-1 ring-(--fr-card-border) [&_svg]:size-4">
          {icon}
        </span>
      )}
      <div className="grid max-w-80 gap-1">
        <h3 className="font-[550] text-[13px] text-foreground">{title}</h3>
        {description && (
          <p className="text-muted-foreground leading-[1.6]">{description}</p>
        )}
      </div>
      {(action || secondary) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondary}
        </div>
      )}
    </div>
  );
}

/** A key on the keyboard, for shortcuts. */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] border border-(--fr-card-border) bg-panel px-1 font-sans text-[10px] text-(--fr-text-muted) shadow-[0_1px_0_var(--fr-card-border)]",
        className,
      )}
      {...props}
    />
  );
}
