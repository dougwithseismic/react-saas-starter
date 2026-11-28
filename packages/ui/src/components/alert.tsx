import { cva, type VariantProps } from "class-variance-authority";
import {
  CircleAlert,
  CircleCheck,
  Info,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

const alertVariants = cva(
  "relative grid grid-cols-[auto_1fr] items-start gap-x-2.5 gap-y-1 rounded-[10px] border px-3 py-2.5 text-foreground [&>svg]:mt-px [&>svg]:size-3.5",
  {
    variants: {
      tone: {
        info: "border-tint/15 bg-tint-dimmed [&>svg]:text-tint",
        success: "border-success/20 bg-success-dimmed [&>svg]:text-success",
        warning: "border-warning/25 bg-warning-dimmed [&>svg]:text-warning",
        danger:
          "border-destructive/20 bg-destructive-dimmed [&>svg]:text-destructive",
        neutral:
          "border-(--fr-card-border) bg-(--fr-input) [&>svg]:text-muted-foreground",
        promo:
          "border-(--fr-component)/20 bg-(--fr-component)/8 [&>svg]:text-(--fr-component)",
      },
    },
    defaultVariants: { tone: "info" },
  },
);

const icons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  neutral: Info,
  promo: Sparkles,
};

/**
 * A message inside the page: what happened, and what to do about it. Errors
 * are announced at once (role="alert"); everything else politely.
 */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  icon,
  onDismiss,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> &
  VariantProps<typeof alertVariants> & {
    title?: ReactNode;
    action?: ReactNode;
    icon?: ReactNode | false;
    onDismiss?: () => void;
  }) {
  const Icon = icons[tone ?? "info"];
  return (
    <div
      data-slot="alert"
      role={tone === "danger" ? "alert" : "status"}
      className={cn(alertVariants({ tone }), onDismiss && "pr-9", className)}
      {...props}
    >
      {icon === false ? <span /> : (icon ?? <Icon aria-hidden />)}
      <div className="grid min-w-0 gap-0.5">
        {title && <p className="font-[550] text-foreground">{title}</p>}
        {children && (
          <div className="text-muted-foreground leading-[1.55] [&_a]:font-[550]">
            {children}
          </div>
        )}
        {action && <div className="mt-1.5 flex flex-wrap gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="absolute top-2 right-2 flex size-5.5 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

/** A strip across the top of the app: trials, payment problems, launches. */
export function Banner({
  tone = "info",
  children,
  action,
  onDismiss,
  className,
}: {
  tone?: "info" | "warning" | "danger" | "promo";
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div
      data-slot="banner"
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex min-h-9 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-10 py-1.5 text-center",
        {
          info: "bg-tint text-white [&_a]:text-white",
          warning: "bg-warning-dimmed text-foreground",
          danger: "bg-destructive text-white [&_a]:text-white",
          promo:
            "bg-[linear-gradient(90deg,var(--fr-component),var(--fr-tint))] text-white [&_a]:text-white",
        }[tone],
        "relative",
        className,
      )}
    >
      <span className="leading-[1.4]">{children}</span>
      {action}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm opacity-70 hover:bg-black/10 hover:opacity-100"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}
