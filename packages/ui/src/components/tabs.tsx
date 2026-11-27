import { Tabs as TabsPrimitive, ToggleGroup } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export const Tabs = TabsPrimitive.Root;

// The Pages / Layers / Assets switcher at the top of Framer's left panel.
export function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn("flex items-center gap-0.5", className)}
      {...props}
    />
  );
}

export const tabTriggerClass =
  "inline-flex h-7.5 items-center gap-1.5 rounded-md px-2.5 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-muted data-[state=active]:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground";

export function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(tabTriggerClass, className)}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("outline-none", className)}
      {...props}
    />
  );
}

// Framer's segmented control: a filled track with a raised selected item.
export function Segmented({
  className,
  ...props
}: ComponentProps<typeof ToggleGroup.Root>) {
  return (
    <ToggleGroup.Root
      data-slot="segmented"
      className={cn(
        "inline-flex h-7.5 w-full items-center gap-px rounded-md bg-input p-px",
        className,
      )}
      {...props}
    />
  );
}

export function SegmentedItem({
  className,
  ...props
}: ComponentProps<typeof ToggleGroup.Item>) {
  return (
    <ToggleGroup.Item
      data-slot="segmented-item"
      className={cn(
        "inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-[6px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=on]:bg-(--fr-segment-selected) data-[state=on]:text-foreground data-[state=on]:shadow-(--fr-segment-shadow) [&_svg]:size-3",
        className,
      )}
      {...props}
    />
  );
}
