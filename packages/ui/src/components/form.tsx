import { Label as LabelPrimitive, Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";

// Framer's inputs: 30px, a faint fill instead of a border, 7px side padding.
const field =
  "w-full min-w-0 rounded-md border border-transparent bg-input text-(--fr-input-text) outline-none placeholder:text-(--fr-input-placeholder) focus:border-(--fr-input-border-active) disabled:text-(--fr-input-text-disabled) aria-invalid:border-destructive";

export function Input({
  className,
  type = "text",
  ...props
}: ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(field, "h-7.5 px-[7px] pb-px", className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(field, "min-h-14 resize-y p-2 leading-[1.6]", className)}
      {...props}
    />
  );
}

export function Label({
  className,
  ...props
}: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex select-none items-center gap-2 text-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** A label stacked over its control, as on Framer's settings cards. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is a child
    <label data-slot="field" className={cn("grid gap-2.5", className)}>
      <span className="text-foreground">{label}</span>
      {children}
      {error ? (
        <span className="text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-muted-foreground leading-[1.6]">{hint}</span>
      ) : null}
    </label>
  );
}

export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "inline-flex h-4 w-7 shrink-0 items-center rounded-full bg-(--fr-toggle) p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[state=checked]:bg-tint",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-3 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-3" />
    </SwitchPrimitive.Root>
  );
}
