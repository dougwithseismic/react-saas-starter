import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";
import { Spinner } from "./feedback";

// Framer's editor buttons: 30px tall, 8px corners, 12px text, 12px icons.
// `lg` is for focused flows (sign-in, onboarding, checkout): 40px, 14px text.
export const buttonVariants = cva(
  "relative inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-[inherit] no-underline outline-none transition-[background-color,color,box-shadow,transform] duration-(--duration-fast) hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-tint text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(0_0_0/0.12)] hover:bg-(--fr-tint-hover) active:bg-(--fr-tint-active)",
        secondary: "bg-button text-secondary-foreground hover:bg-button-hover",
        outline:
          "border-(--fr-card-border) bg-panel text-foreground shadow-card hover:bg-button",
        danger:
          "bg-(--fr-destructive-dimmed) text-destructive hover:bg-(--fr-destructive-dimmed)/80",
        "danger-solid":
          "bg-destructive text-white hover:bg-destructive/90 active:bg-destructive/80",
        ghost:
          "bg-transparent text-(--fr-text-muted) hover:bg-button hover:text-foreground data-[state=open]:bg-button data-[state=on]:bg-muted data-[state=on]:text-foreground",
        tinted: "bg-tint-dimmed text-tint hover:bg-tint-dimmed/80",
        link: "h-auto! bg-transparent px-0! text-tint underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-7.5 px-2.5",
        sm: "h-6 rounded-sm px-2 text-[11px]",
        lg: "h-10 rounded-[10px] px-4 text-(length:--fr-font-size-lg) [&_svg]:size-4",
        icon: "size-7.5 p-0",
        "icon-sm": "size-6 rounded-sm p-0",
        "icon-lg": "size-10 rounded-[10px] p-0 [&_svg]:size-4",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Shows a spinner, keeps the width and blocks clicks. */
    loading?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  loading = false,
  type,
  children,
  disabled,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      data-slot="button"
      type={asChild ? undefined : (type ?? "button")}
      aria-busy={loading || undefined}
      disabled={disabled}
      className={cn(buttonVariants({ variant, size, block }), className)}
      {...props}
    >
      {asChild ? (
        children
      ) : loading ? (
        <>
          <span className="invisible inline-flex items-center gap-1.5">
            {children}
          </span>
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner />
          </span>
        </>
      ) : (
        children
      )}
    </Component>
  );
}
