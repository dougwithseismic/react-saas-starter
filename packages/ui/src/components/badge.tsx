import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

// Framer's small labels: counts in the panels and status pills in the CMS.
export const badgeVariants = cva(
  "inline-flex shrink-0 items-center whitespace-nowrap",
  {
    variants: {
      variant: {
        count:
          "rounded-[10px] bg-muted px-[5px] py-0.5 font-[550] text-[10px] text-foreground leading-none",
        label: "text-[10px] text-(--fr-text-muted)",
        tint: "h-5 rounded-sm bg-tint-dimmed pr-[3px] pl-[5px] text-tint",
        neutral:
          "h-5 rounded-sm bg-button pr-[5px] pl-[5px] text-muted-foreground",
        warning:
          "h-5 rounded-sm bg-(--fr-warning)/10 pr-[5px] pl-[5px] text-(--fr-warning)",
        destructive:
          "h-5 rounded-sm bg-(--fr-destructive-dimmed) pr-[5px] pl-[5px] text-destructive",
        success:
          "h-5 rounded-sm bg-success-dimmed pr-[5px] pl-[5px] text-success",
        outline:
          "h-5 rounded-sm border border-(--fr-card-border) px-[5px] text-muted-foreground",
        component:
          "h-5 rounded-sm bg-(--fr-component)/10 px-[5px] text-(--fr-component)",
      },
    },
    defaultVariants: { variant: "count" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}
