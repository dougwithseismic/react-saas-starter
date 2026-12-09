/*
 * Where a link goes (PRD 148): the site's pages, posts, products, courses
 * and events to search, or any address pasted in. One picker for the link,
 * its fallback and its scheduled swaps.
 */
import {
  isOnSite,
  type LinkDestinationKind,
  linkDestinationKindLabels,
  linkDestinationKinds,
  linkDestinationSchema,
} from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Globe, Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { linkDestinationsOptions } from "./queries";

/** What a typed address would be: a path or an https:// address, if it's one. */
function typedDestination(text: string) {
  const value = text.trim();
  if (!value) return null;
  const candidate = /^[\w-]+(\.[\w-]+)+(\/|$)/.test(value)
    ? `https://${value}`
    : value;
  return linkDestinationSchema.safeParse(candidate).success ? candidate : null;
}

export function DestinationPicker({
  id,
  value,
  onChange,
  placeholder = "Pick a page or paste an address…",
  disabled,
  invalid,
  describedBy,
  allowEmpty,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** Offers "the home page" as an empty choice (a fallback). */
  allowEmpty?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const list = useQuery({ ...linkDestinationsOptions, enabled: open });
  const destinations = list.data?.destinations ?? [];
  const groups = useMemo(() => {
    const byKind = new Map<LinkDestinationKind, typeof destinations>();
    for (const destination of destinations) {
      const into = byKind.get(destination.kind) ?? [];
      into.push(destination);
      byKind.set(destination.kind, into);
    }
    return linkDestinationKinds
      .map((kind) => ({ kind, items: byKind.get(kind) ?? [] }))
      .filter((group) => group.items.length > 0);
  }, [destinations]);
  const titled = destinations.find((destination) => destination.path === value);
  const typed = typedDestination(search);
  const pick = (next: string) => {
    onChange(next);
    setSearch("");
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn(
            "flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-md bg-input pr-2 pl-[7px] text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive",
          )}
        >
          {value ? (
            <>
              {isOnSite(value) ? (
                <Link2
                  aria-hidden
                  className="size-3.5 shrink-0 text-(--fr-text-muted)"
                />
              ) : (
                <Globe
                  aria-hidden
                  className="size-3.5 shrink-0 text-(--fr-text-muted)"
                />
              )}
              {titled && <span className="shrink-0">{titled.title}</span>}
              <span
                className={cn(
                  "min-w-0 truncate",
                  titled && "font-mono text-(--fr-text-muted) text-[11px]",
                )}
              >
                {value}
              </span>
            </>
          ) : (
            <span className="truncate text-(--fr-input-placeholder)">
              {allowEmpty ?? placeholder}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className="ml-auto size-2 shrink-0 text-muted-foreground"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 overflow-hidden p-0"
      >
        <Command>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Search pages, or paste an address"
            aria-label="Search pages, or paste an address"
            className="text-[13px]!"
          />
          <CommandList className="max-h-[min(340px,50vh)]">
            <CommandEmpty>
              {list.isPending
                ? "Loading pages…"
                : "Nothing matches. Paste an https:// address or a path starting with /."}
            </CommandEmpty>
            {typed && (
              <CommandGroup heading="Use this address">
                <CommandItem
                  value={`typed ${search}`}
                  onSelect={() => pick(typed)}
                >
                  {isOnSite(typed) ? (
                    <Link2 aria-hidden />
                  ) : (
                    <Globe aria-hidden />
                  )}
                  <span className="min-w-0 truncate font-mono text-[11px]">
                    {typed}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            {allowEmpty && (
              <CommandGroup>
                <CommandItem value={allowEmpty} onSelect={() => pick("")}>
                  <span className="min-w-0 flex-1 truncate">{allowEmpty}</span>
                  {value === "" && <Check aria-hidden />}
                </CommandItem>
              </CommandGroup>
            )}
            {groups.map((group) => (
              <CommandGroup
                key={group.kind}
                heading={linkDestinationKindLabels[group.kind]}
              >
                {group.items.map((destination) => (
                  <CommandItem
                    key={destination.path}
                    value={`${destination.title} ${destination.path}`}
                    onSelect={() => pick(destination.path)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {destination.title}
                    </span>
                    <span className="max-w-[45%] truncate font-mono text-(--fr-text-muted) text-[11px]">
                      {destination.path}
                    </span>
                    {value === destination.path && <Check aria-hidden />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
