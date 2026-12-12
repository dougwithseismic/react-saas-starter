/*
 * KpiGrid & KpiCard (PRD 171): shared stat summary strip matching the Admin →
 * Health and Admin → Credits header cards so every operator screen shares one
 * calm, tabular visual grammar.
 */
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export type KpiTone =
  | "default"
  | "success"
  | "warning"
  | "destructive"
  | "tint";

const toneClasses: Record<KpiTone, string> = {
  default: "text-foreground",
  success: "text-(--fr-success)",
  warning: "text-(--fr-warning)",
  destructive: "text-destructive",
  tint: "text-tint",
};

const gridColumns: Record<2 | 3 | 4, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
};

export function KpiGrid({
  columns = 4,
  className,
  children,
}: {
  columns?: 2 | 3 | 4;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="kpi-grid"
      className={cn("grid gap-3", gridColumns[columns], className)}
    >
      {children}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: KpiTone;
  className?: string;
}) {
  return (
    <div
      data-slot="kpi-card"
      className={cn(
        "grid gap-1 rounded-lg border border-border bg-panel p-4",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 text-(--fr-text-muted) text-[12px]">
        <span className="truncate font-medium">{label}</span>
        {icon ? (
          <span
            aria-hidden
            className="shrink-0 text-(--fr-text-muted) [&_svg]:size-3.5"
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div
        className={cn(
          "font-semibold text-[22px] leading-tight tracking-tight tabular-nums",
          toneClasses[tone],
        )}
      >
        {value}
      </div>
      {hint ? (
        <div className="text-(--fr-text-muted) text-[12px] leading-snug">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
