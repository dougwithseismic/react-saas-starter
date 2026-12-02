import { Copy, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { workshop } from "../workshop";
import { Button } from "./button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipProvider,
} from "./menu";

/**
 * Opens what only a pointer opens (a tooltip, a context menu) by sending
 * the event to the first element inside, once it's drawn.
 */
function Opened({
  event,
  children,
}: {
  event: "pointermove" | "contextmenu";
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = box.current?.firstElementChild;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const at = {
      bubbles: true,
      clientX: rect.left + Math.min(rect.width / 2, 40),
      clientY: rect.top + rect.height / 2,
    };
    target.dispatchEvent(
      event === "contextmenu" || typeof PointerEvent !== "function"
        ? new MouseEvent(event, at)
        : new PointerEvent(event, { ...at, pointerType: "mouse" }),
    );
  }, [event]);
  return (
    <div ref={box} className="inline-block">
      {children}
    </div>
  );
}

const items = (
  <>
    <DropdownMenuLabel>Page</DropdownMenuLabel>
    <DropdownMenuGroup>
      <DropdownMenuItem>
        <Pencil /> Rename
        <DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem>
        <Copy /> Duplicate
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>Move to</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuItem>Blog</DropdownMenuItem>
          <DropdownMenuItem>Docs</DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </DropdownMenuGroup>
    <DropdownMenuSeparator />
    <DropdownMenuCheckboxItem checked>Show in menu</DropdownMenuCheckboxItem>
    <DropdownMenuRadioGroup value="light">
      <DropdownMenuRadioItem value="light">Light header</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="dark">Dark header</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
    <DropdownMenuSeparator />
    <DropdownMenuItem variant="destructive">
      <Trash2 /> Delete
    </DropdownMenuItem>
  </>
);

const options = (
  <>
    <SelectGroup>
      <SelectLabel>Plans</SelectLabel>
      <SelectItem value="free">Free</SelectItem>
      <SelectItem value="pro">Pro</SelectItem>
      <SelectItem value="team">Team</SelectItem>
    </SelectGroup>
  </>
);

export default {
  DropdownMenuContent: workshop(DropdownMenuContent, {
    parts: [
      "DropdownMenu",
      "DropdownMenuTrigger",
      "DropdownMenuGroup",
      "DropdownMenuItem",
      "DropdownMenuCheckboxItem",
      "DropdownMenuRadioGroup",
      "DropdownMenuRadioItem",
      "DropdownMenuLabel",
      "DropdownMenuSeparator",
      "DropdownMenuShortcut",
      "DropdownMenuSub",
      "DropdownMenuSubTrigger",
      "DropdownMenuSubContent",
    ],
    minHeight: 340,
    frame: (children, state) => (
      <DropdownMenu open={state !== "closed"} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary">Page actions</Button>
        </DropdownMenuTrigger>
        {children}
      </DropdownMenu>
    ),
    states: {
      default: { align: "start", className: "min-w-52", children: items },
      closed: { children: items },
    },
  }),
  ContextMenuContent: workshop(ContextMenuContent, {
    parts: [
      "ContextMenu",
      "ContextMenuTrigger",
      "ContextMenuItem",
      "ContextMenuSeparator",
    ],
    minHeight: 240,
    frame: (children, state) => {
      const menu = (
        <ContextMenu modal={false}>
          <ContextMenuTrigger className="grid h-24 w-64 place-items-center rounded-lg border border-(--fr-card-border) border-dashed text-muted-foreground">
            Right-click here
          </ContextMenuTrigger>
          {children}
        </ContextMenu>
      );
      return state === "open" ? (
        <Opened event="contextmenu">{menu}</Opened>
      ) : (
        menu
      );
    },
    states: {
      default: {
        children: (
          <>
            <ContextMenuItem>Copy</ContextMenuItem>
            <ContextMenuItem>Paste</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
          </>
        ),
      },
      open: {
        children: (
          <>
            <ContextMenuItem>Copy</ContextMenuItem>
            <ContextMenuItem>Paste</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
          </>
        ),
      },
    },
  }),
  SelectTrigger: workshop(SelectTrigger, {
    parts: [
      "Select",
      "SelectValue",
      "SelectContent",
      "SelectGroup",
      "SelectItem",
      "SelectLabel",
    ],
    minHeight: 220,
    frame: (children, state) => (
      <Select
        defaultValue={state === "empty" ? undefined : "pro"}
        open={state === "open" ? true : undefined}
        disabled={state === "disabled"}
      >
        {children}
        <SelectContent>{options}</SelectContent>
      </Select>
    ),
    states: {
      default: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue />,
      },
      hover: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue />,
      },
      focus: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue />,
      },
      open: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue />,
      },
      empty: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue placeholder="Pick a plan" />,
      },
      disabled: {
        "aria-label": "Plan",
        className: "w-48",
        children: <SelectValue />,
      },
    },
  }),
  Tooltip: workshop(Tooltip, {
    parts: ["TooltipProvider"],
    minHeight: 120,
    frame: (children, state) => (
      <TooltipProvider delayDuration={0}>
        {state === "open" ? (
          <Opened event="pointermove">{children}</Opened>
        ) : (
          children
        )}
      </TooltipProvider>
    ),
    states: {
      default: {
        content: "Copy the link",
        children: <Button variant="secondary">Share</Button>,
      },
      open: {
        content: "Copy the link",
        children: <Button variant="secondary">Share</Button>,
      },
      side: {
        content: "Opens in a new tab",
        side: "right",
        children: <Button variant="secondary">Preview</Button>,
      },
    },
  }),
};
