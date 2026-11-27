import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

// Framer's CMS grid: 51px rows, 1px dividers on every cell, 13px text.
export function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        data-slot="table"
        className={cn(
          "w-full border-collapse text-left text-[13px] text-(--fr-table-text)",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={className} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={className} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "h-12.75 border-border border-b transition-colors hover:text-(--fr-table-text-active) data-[state=selected]:bg-(--fr-table-row-selected) data-[state=selected]:text-(--fr-table-text-active) [&>td:first-child]:text-(--fr-table-first-column) hover:[&>td:first-child]:text-(--fr-table-text-active)",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-12.75 whitespace-nowrap border-border border-r px-2.5 font-[inherit] text-(--fr-table-header) last:border-r-0",
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "max-w-80 truncate border-border border-r p-2.5 align-middle last:border-r-0",
        className,
      )}
      {...props}
    />
  );
}
