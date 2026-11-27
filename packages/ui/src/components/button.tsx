import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

// Framer's editor buttons: 30px tall, 8px corners, 12px text, 12px icons.
export const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-[inherit] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-tint text-white hover:bg-(--fr-tint-hover) active:bg-(--fr-tint-active)",
        secondary: "bg-button text-secondary-foreground hover:bg-button-hover",
        danger:
          "bg-(--fr-destructive-dimmed) text-destructive hover:bg-(--fr-destructive-dimmed)/80",
        ghost:
          "bg-transparent text-(--fr-text-muted) hover:bg-button hover:text-foreground data-[state=open]:bg-button data-[state=on]:bg-muted data-[state=on]:text-foreground",
        tinted: "bg-tint-dimmed text-tint hover:bg-tint-dimmed/80",
      },
      size: {
        default: "h-7.5 px-2.5",
        sm: "h-6 rounded-sm px-2 text-[11px]",
        icon: "size-7.5 p-0",
        "icon-sm": "size-6 rounded-sm p-0",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      data-slot="button"
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
