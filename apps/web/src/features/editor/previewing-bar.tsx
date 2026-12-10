/*
 * The Previewing bar's chrome (PRD 155, part A; PRD 156): over a design's
 * canvas, the item its fields are filled in with (its picture, its name
 * and a line about it), a search of the others to choose from, and links
 * to its page and to edit it. Each source's bar says what it lists and
 * what choosing one does; nothing is saved, the choice is in the address.
 */
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from "@repo/ui";
import { Check, ChevronDown, ExternalLink } from "lucide-react";
import { type ReactNode, useState } from "react";

export type PreviewChoice = {
  /** What choosing it puts in the address. */
  value: string;
  title: string;
  detail: string;
};

/** The bar's edit link's look, for a source's own `Link` too. */
/** The address's choice of the made-up item: no item's address starts with `_`. */
export const sampleChoice = "_sample";

export const linkClass =
  "flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-[#0099ff1a] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** A choice in the search: its name, then its detail and a tick. */
function Choice({
  choice,
  chosen,
  onPick,
}: {
  choice: PreviewChoice;
  chosen: boolean;
  onPick: () => void;
}) {
  return (
    <CommandItem
      value={`${choice.title} ${choice.value} ${choice.detail}`}
      onSelect={onPick}
    >
      <span className="min-w-0 flex-1 truncate">{choice.title}</span>
      <span className="shrink-0 text-(--fr-text-muted) text-[11px]">
        {choice.detail}
      </span>
      <Check aria-hidden className={chosen ? "text-foreground" : "invisible"} />
    </CommandItem>
  );
}

/**
 * The bar: `source` names it for tests and styles (`data-preview-bar`),
 * `value` is the choice shown. `open` is the item's page, `edit` a link
 * to edit it (an element, so each source routes its own way).
 */
export function PreviewingBar({
  source,
  value,
  label,
  detail,
  image,
  icon,
  tooltip,
  noun,
  groups,
  footer,
  onChoose,
  open,
  edit,
}: {
  source: string;
  value: string;
  label: string;
  detail: string;
  image?: string | null;
  icon: ReactNode;
  tooltip: string;
  /** "products", for the search's words. */
  noun: string;
  groups: { heading?: string; choices: PreviewChoice[] }[];
  footer?: ReactNode;
  onChoose: (value: string) => void;
  open?: { href: string; label: string };
  edit?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const choose = (next: string) => {
    setShown(false);
    onChoose(next);
  };
  return (
    <div
      data-preview-bar={source}
      className="flex h-12 min-w-0 items-center gap-2.5 rounded-[10px] bg-[#0099ff1a] py-1.5 pr-1.5 pl-1.5 text-[13px]"
    >
      {image ? (
        <img
          src={image}
          alt=""
          className="size-9 shrink-0 rounded-md object-cover"
        />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[#0099ff26] text-[#0b6bcb] dark:text-[#5cb8ff]">
          {icon}
        </span>
      )}
      <Popover open={shown} onOpenChange={setShown}>
        <Tooltip content={tooltip} side="bottom">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Previewing: ${label}`}
              data-preview={value}
              className="flex h-9 min-w-0 flex-col items-start justify-center rounded-md px-2 text-left outline-none hover:bg-[#0099ff1a] focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-[#0099ff1a]"
            >
              <span className="flex min-w-0 max-w-full items-center gap-1.5 font-[550] text-foreground leading-4">
                <span className="shrink-0 text-[#0b6bcb] dark:text-[#5cb8ff]">
                  Previewing
                </span>
                <span className="truncate">{label}</span>
                <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
              </span>
              <span className="max-w-full truncate text-(--fr-text-muted) text-[11px] leading-4">
                {detail}
              </span>
            </button>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent align="start" className="w-96 overflow-hidden p-0">
          <Command>
            <CommandInput
              placeholder={`Search ${noun}`}
              aria-label={`Search ${noun}`}
              className="text-[13px]!"
            />
            <CommandList className="max-h-[min(380px,55vh)]">
              <CommandEmpty>Nothing matches.</CommandEmpty>
              {groups
                .filter((group) => group.choices.length > 0)
                .map((group, index) => (
                  <CommandGroup
                    key={group.heading ?? `group-${index}`}
                    heading={group.heading}
                  >
                    {group.choices.map((choice) => (
                      <Choice
                        key={choice.value}
                        choice={choice}
                        chosen={choice.value === value}
                        onPick={() => choose(choice.value)}
                      />
                    ))}
                  </CommandGroup>
                ))}
            </CommandList>
            {footer && (
              <p className="border-(--fr-menu-separator) border-t px-3 py-2 text-(--fr-text-muted) text-[11px]">
                {footer}
              </p>
            )}
          </Command>
        </PopoverContent>
      </Popover>
      {(open || edit) && (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {open && (
            <Tooltip content={open.label} side="bottom">
              <a
                href={open.href}
                target="_blank"
                rel="noreferrer"
                aria-label={open.label}
                className={linkClass}
              >
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </Tooltip>
          )}
          {edit}
        </div>
      )}
    </div>
  );
}
