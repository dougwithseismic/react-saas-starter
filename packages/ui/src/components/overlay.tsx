import { Command as CommandPrimitive } from "cmdk";
import { Search } from "lucide-react";
import {
  Dialog as DialogPrimitive,
  Popover as PopoverPrimitive,
} from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Toaster as Sonner, toast } from "sonner";
import { cn } from "../lib/utils";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;
/** Positions a popover against another element (`virtualRef`) than its trigger. */
export const PopoverAnchor = PopoverPrimitive.Anchor;

export function PopoverContent({
  className,
  sideOffset = 6,
  align = "center",
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "z-50 w-72 rounded-xl bg-(--fr-popover) p-3 text-popover-foreground shadow-popover outline-none data-[state=open]:animate-in-pop",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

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

// cmdk's command menu: type to filter, arrow keys to move, Enter to run.
export function Command({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex size-full flex-col overflow-hidden bg-(--fr-menu) text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function CommandDialog({
  open,
  onOpenChange,
  children,
  label = "Command menu",
  className,
  command,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  label?: string;
  /** The dialog's box, such as a full-screen layout on a phone. */
  className?: string;
  /** cmdk's own props, such as `shouldFilter={false}` for a custom ranking. */
  command?: Omit<ComponentProps<typeof CommandPrimitive>, "children">;
  /** Prevent it to leave focus where the chosen item put it. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in-fade" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            "fixed top-[18vh] left-1/2 z-50 w-[min(560px,calc(100%-32px))] -translate-x-1/2 overflow-hidden rounded-2xl shadow-(--fr-modal-shadow) outline-none data-[state=open]:animate-in-pop",
            className,
          )}
        >
          <DialogPrimitive.Title className="sr-only">
            {label}
          </DialogPrimitive.Title>
          <Command loop {...command}>
            {children}
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandInput({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div className="flex h-12 items-center gap-2.5 border-(--fr-menu-separator) border-b px-4">
      <Search className="size-4 shrink-0 text-(--fr-text-muted)" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          "h-full w-full border-0! bg-transparent! p-0! text-[14px]! text-foreground outline-none placeholder:text-(--fr-input-placeholder)",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function CommandList({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        "max-h-[min(380px,60vh)] scroll-py-1.5 overflow-y-auto overscroll-contain p-1.5",
        className,
      )}
      {...props}
    />
  );
}

export function CommandEmpty(
  props: ComponentProps<typeof CommandPrimitive.Empty>,
) {
  return (
    <CommandPrimitive.Empty
      className="py-8 text-center text-muted-foreground"
      {...props}
    />
  );
}

export function CommandGroup({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      className={cn(
        "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-(--fr-text-muted)",
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        "flex h-9 cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[disabled=true]:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-(--fr-text-muted)",
        className,
      )}
      {...props}
    />
  );
}

export function CommandSeparator(
  props: ComponentProps<typeof CommandPrimitive.Separator>,
) {
  return (
    <CommandPrimitive.Separator
      className="-mx-1.5 my-1.5 h-px bg-(--fr-menu-separator)"
      {...props}
    />
  );
}
