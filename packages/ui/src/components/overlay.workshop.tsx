import { FileText, Settings, Users } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { workshop } from "../workshop";
import { Button } from "./button";
import { Field, Input } from "./form";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Toaster,
  toast,
} from "./overlay";

const keep = () => {};

const commands = (
  <>
    <CommandInput placeholder="Search or jump to…" />
    <CommandList>
      <CommandEmpty>Nothing matches.</CommandEmpty>
      <CommandGroup heading="Pages">
        <CommandItem>
          <FileText /> Home
        </CommandItem>
        <CommandItem>
          <FileText /> Pricing
        </CommandItem>
      </CommandGroup>
      <CommandSeparator />
      <CommandGroup heading="Admin">
        <CommandItem>
          <Users /> Users
        </CommandItem>
        <CommandItem>
          <Settings /> Settings
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </>
);

/** Shows a few toasts that stay, with fixed ids so drawing twice adds none. */
function Toasts({ state, children }: { state: string; children: ReactNode }) {
  useEffect(() => {
    if (state === "empty") return;
    const stay = { duration: Number.POSITIVE_INFINITY };
    toast.success("Page published", {
      ...stay,
      id: "workshop-success",
      description: "It's live at /pricing.",
    });
    if (state === "default")
      toast.error("Couldn't save", {
        ...stay,
        id: "workshop-error",
        description: "Check your connection, then try again.",
        action: { label: "Retry", onClick: keep },
      });
  }, [state]);
  return children;
}

export default {
  PopoverContent: workshop(PopoverContent, {
    parts: ["Popover", "PopoverTrigger", "PopoverAnchor", "PopoverClose"],
    minHeight: 240,
    frame: (children, state) => (
      <Popover open={state !== "closed"}>
        <PopoverAnchor asChild>
          <span className="inline-block">
            <PopoverTrigger asChild>
              <Button variant="secondary">Rename</Button>
            </PopoverTrigger>
          </span>
        </PopoverAnchor>
        {children}
      </Popover>
    ),
    states: {
      default: {
        align: "start",
        className: "grid w-64 gap-2.5",
        children: (
          <>
            <Field label="Name">
              <Input defaultValue="Pricing" />
            </Field>
            <PopoverClose asChild>
              <Button size="sm">Save</Button>
            </PopoverClose>
          </>
        ),
      },
      closed: { children: "Rename" },
    },
  }),
  Toaster: workshop(Toaster, {
    minHeight: 240,
    frame: (children, state) => <Toasts state={state}>{children}</Toasts>,
    states: {
      default: {},
      success: {},
      empty: {},
    },
  }),
  Command: workshop(Command, {
    parts: [
      "CommandInput",
      "CommandList",
      "CommandEmpty",
      "CommandGroup",
      "CommandItem",
      "CommandSeparator",
    ],
    states: {
      default: {
        className: "max-w-120 rounded-xl border border-(--fr-card-border)",
        children: commands,
      },
      empty: {
        className: "max-w-120 rounded-xl border border-(--fr-card-border)",
        defaultValue: "",
        filter: () => 0,
        children: commands,
      },
    },
  }),
  CommandDialog: workshop(CommandDialog, {
    minHeight: 420,
    states: {
      default: { open: true, onOpenChange: keep, children: commands },
    },
  }),
};
