/*
 * A search over the time zones the browser knows, UTC first, each with its
 * time now: the site's clock (Admin → Site settings) and Support's office
 * hours (Admin → Support → Settings).
 */
import { timeZoneOptions } from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@repo/ui";
import { Check, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";

/** The time now in a zone, as "14:05", to tell zones apart. */
export function zoneClock(zone: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  } catch {
    return "";
  }
}

/** A search over the time zones the browser knows, UTC first. */
export function TimeZonePicker({
  id,
  value,
  onChange,
  disabled = false,
  invalid = false,
}: {
  id: string;
  value: string;
  onChange: (zone: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const zones = useMemo(timeZoneOptions, []);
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
          disabled={disabled}
          className="flex h-9 w-full max-w-80 items-center justify-between gap-2 rounded-md bg-input px-3 text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-invalid:ring-1 aria-invalid:ring-destructive"
        >
          <span className="truncate">{value.replaceAll("_", " ")}</span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="tabular-nums">{zoneClock(value)}</span>
            <ChevronDown className="size-3" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 overflow-hidden p-0">
        <Command>
          <CommandInput
            placeholder="Search cities or zones"
            aria-label="Search time zones"
          />
          <CommandList className="max-h-[min(320px,50vh)]">
            <CommandEmpty>No time zone matches.</CommandEmpty>
            {zones.map((zone) => (
              <CommandItem
                key={zone}
                value={zone.replaceAll("_", " ")}
                onSelect={() => {
                  onChange(zone);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {zone.replaceAll("_", " ")}
                </span>
                {zone === value && <Check aria-hidden />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
