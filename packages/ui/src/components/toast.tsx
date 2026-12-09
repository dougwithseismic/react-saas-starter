/*
 * Toasts, apart from the other overlays: the app's root draws the Toaster
 * on every page, so this file is in what every visitor's first page loads,
 * and the command menu and popovers stay out of it.
 */
import type { ComponentProps } from "react";
import { Toaster as Sonner, toast } from "sonner";

/** Notifications in the corner, styled from the tokens. */
export function Toaster(props: ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      position="bottom-right"
      gap={8}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-[356px] items-start gap-2.5 rounded-xl bg-(--fr-menu) p-3 text-(--fr-menu-text) shadow-(--fr-menu-shadow) font-sans text-[12px]",
          title: "font-[550] text-foreground",
          description: "text-muted-foreground leading-[1.5] mt-0.5",
          icon: "mt-px [&_svg]:size-3.5",
          success: "[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-destructive",
          warning: "[&_[data-icon]]:text-warning",
          info: "[&_[data-icon]]:text-tint",
          actionButton:
            "ml-auto h-6 shrink-0 rounded-sm bg-tint px-2 text-[11px] text-white",
          cancelButton:
            "ml-auto h-6 shrink-0 rounded-sm bg-button px-2 text-[11px]",
          closeButton: "",
        },
      }}
      {...props}
    />
  );
}
export { toast };
