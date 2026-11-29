/*
 * A searchable country picker (PRD 61): flags, English names and codes, so
 * "ger", "Germany" and "de" all find Germany. Names come from the browser's
 * Intl.DisplayNames; no list to maintain beyond the codes in contracts.
 */
import {
  type CountryCode,
  countriesByName,
  countryFlag,
  countryName,
} from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@repo/ui";
import { Check, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * cmdk's default fuzzy match finds "Montenegro" for "germ". Countries are
 * searched by name or code instead: the code itself first, then names that
 * start with the search, then names with a word that does, then any part.
 */
function matchCountry(value: string, search: string) {
  const query = search.trim().toLowerCase();
  if (!query) return 1;
  const text = value.toLowerCase();
  const code = text.slice(-2);
  const name = text.slice(0, -3);
  if (query === code) return 1;
  if (name.startsWith(query)) return 0.9;
  if (name.split(/[\s(-]+/).some((word) => word.startsWith(query))) return 0.7;
  return name.includes(query) ? 0.4 : 0;
}

export function CountryPicker({
  value,
  onChange,
  id,
  disabled,
  className,
}: {
  value: CountryCode | "";
  onChange: (code: CountryCode) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const countries = useMemo(countriesByName, []);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          disabled={disabled}
          className={cn(
            "flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-md bg-input pr-2 pl-[7px] text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            className,
          )}
        >
          {value ? (
            <>
              <span aria-hidden>{countryFlag(value)}</span>
              <span className="min-w-0 truncate">{countryName(value)}</span>
              <span className="font-mono text-(--fr-text-muted) text-[11px]">
                {value}
              </span>
            </>
          ) : (
            <span className="truncate text-(--fr-input-placeholder)">
              Choose a country…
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
        className="w-(--radix-popover-trigger-width) min-w-64 overflow-hidden p-0"
      >
        <Command filter={matchCountry}>
          <CommandInput
            placeholder="Search countries"
            aria-label="Search countries"
            className="text-[13px]!"
          />
          <CommandList className="max-h-[min(300px,50vh)]">
            <CommandEmpty>No country matches.</CommandEmpty>
            {countries.map((country) => (
              <CommandItem
                key={country.code}
                value={`${country.name} ${country.code}`}
                onSelect={() => {
                  onChange(country.code);
                  setOpen(false);
                }}
              >
                <span aria-hidden>{countryFlag(country.code)}</span>
                <span className="min-w-0 flex-1 truncate">{country.name}</span>
                <span className="font-mono text-(--fr-text-muted) text-[11px]">
                  {country.code}
                </span>
                {value === country.code && <Check aria-hidden />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
