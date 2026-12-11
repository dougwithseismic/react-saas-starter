/*
 * Combobox & MultiCombobox (PRD 157): reusable searchable single- and
 * multi-select pickers built on Radix Popover and cmdk, matching the
 * Framer admin input style. Supports grouped options, descriptions,
 * badges, extra search keywords, keyboard navigation and clearable selection.
 */
import { Check, ChevronsUpDown, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { cn } from "../lib/utils";
import { Badge } from "./badge";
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
} from "./overlay";

export type ComboboxOption = {
  value: string;
  label: string;
  /** Secondary line shown muted beside or below the label (e.g. "/pricing"). */
  description?: string;
  /** Optional group heading; options sharing a group appear together. */
  group?: string;
  /** Optional short badge (e.g. "Draft", "System"). */
  badge?: string;
  /** Extra search terms matched when typing. */
  keywords?: string[];
  disabled?: boolean;
};

type GroupedOptions = {
  group: string | null;
  items: ComboboxOption[];
};

function groupOptions(options: readonly ComboboxOption[]): GroupedOptions[] {
  const hasGroups = options.some((option) => Boolean(option.group));
  if (!hasGroups) return [{ group: null, items: [...options] }];
  const order: string[] = [];
  const buckets = new Map<string, ComboboxOption[]>();
  for (const option of options) {
    const key = option.group ?? "";
    const existing = buckets.get(key);
    if (existing) existing.push(option);
    else {
      order.push(key);
      buckets.set(key, [option]);
    }
  }
  return order.map((key) => ({
    group: key || null,
    items: buckets.get(key) ?? [],
  }));
}

function searchValueFor(option: ComboboxOption) {
  return [
    option.label,
    option.description ?? "",
    option.badge ?? "",
    option.group ?? "",
    option.value,
    ...(option.keywords ?? []),
  ]
    .filter(Boolean)
    .join(" ");
}

const triggerBase =
  "flex min-h-7.5 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-transparent bg-input px-[7px] py-1 text-left text-(--fr-input-text) outline-none transition-[border-color,background-color] duration-(--duration-fast) focus-visible:border-(--fr-input-border-active) disabled:cursor-not-allowed disabled:text-(--fr-input-text-disabled) aria-invalid:border-destructive";

function OptionContent({ option }: { option: ComboboxOption }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="grid min-w-0 flex-1">
        <span className="truncate font-[450] text-foreground">
          {option.label}
        </span>
        {option.description && (
          <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
            {option.description}
          </span>
        )}
      </span>
      {option.badge && (
        <Badge variant="neutral" className="shrink-0">
          {option.badge}
        </Badge>
      )}
    </span>
  );
}

export type ComboboxProps = {
  options: readonly ComboboxOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearable?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  className?: string;
  contentClassName?: string;
  /** Custom option row renderer inside the dropdown. */
  renderOption?: (option: ComboboxOption, selected: boolean) => ReactNode;
  /** Custom selected value renderer inside the trigger. */
  renderValue?: (option: ComboboxOption) => ReactNode;
};

export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "No matches.",
  clearable = false,
  disabled = false,
  invalid = false,
  id,
  ariaLabel,
  align = "start",
  className,
  contentClassName,
  renderOption,
  renderValue,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value],
  );
  const grouped = useMemo(() => groupOptions(options), [options]);

  const showClear = Boolean(clearable && selected && !disabled);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div
        className={cn("relative flex w-full min-w-0 items-center", className)}
      >
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-invalid={invalid || undefined}
            disabled={disabled}
            className={cn(triggerBase, showClear && "pr-11")}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
              {selected ? (
                renderValue ? (
                  renderValue(selected)
                ) : (
                  <>
                    <span className="truncate">{selected.label}</span>
                    {selected.description && (
                      <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
                        {selected.description}
                      </span>
                    )}
                  </>
                )
              ) : (
                <span className="truncate text-(--fr-input-placeholder)">
                  {placeholder}
                </span>
              )}
            </span>
            <ChevronsUpDown
              aria-hidden
              className="size-3 shrink-0 text-(--fr-text-muted)"
            />
          </button>
        </PopoverTrigger>
        {showClear && (
          <button
            type="button"
            aria-label="Clear selection"
            onClick={() => onValueChange("")}
            className="absolute right-6 flex size-4 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--fr-input-border-active)"
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      <PopoverContent
        align={align}
        className={cn(
          "w-(--radix-popover-trigger-width) min-w-72 overflow-hidden p-0",
          contentClassName,
        )}
      >
        <Command>
          <CommandInput
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          <CommandList className="max-h-[min(320px,50vh)]">
            <CommandEmpty>{emptyText}</CommandEmpty>
            {grouped.map((section) => {
              const items = section.items.map((option) => {
                const isSelected = option.value === value;
                return (
                  <CommandItem
                    key={option.value}
                    value={searchValueFor(option)}
                    disabled={option.disabled}
                    onSelect={() => {
                      onValueChange(option.value);
                      setOpen(false);
                    }}
                    className="h-auto min-h-8 py-1.5"
                  >
                    {renderOption ? (
                      renderOption(option, isSelected)
                    ) : (
                      <OptionContent option={option} />
                    )}
                    {isSelected && (
                      <Check
                        aria-hidden
                        className="ml-auto size-3.5 shrink-0 text-foreground"
                      />
                    )}
                  </CommandItem>
                );
              });
              return section.group ? (
                <CommandGroup key={section.group} heading={section.group}>
                  {items}
                </CommandGroup>
              ) : (
                <CommandGroup key="__ungrouped">{items}</CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export type MultiComboboxProps = {
  options: readonly ComboboxOption[];
  values: readonly string[];
  onValuesChange: (values: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Optional cap on selected items. */
  maxSelected?: number;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  className?: string;
  contentClassName?: string;
};

export function MultiCombobox({
  options,
  values,
  onValuesChange,
  placeholder = "Select options…",
  searchPlaceholder = "Search…",
  emptyText = "No matches.",
  maxSelected,
  disabled = false,
  invalid = false,
  id,
  ariaLabel,
  align = "start",
  className,
  contentClassName,
}: MultiComboboxProps) {
  const [open, setOpen] = useState(false);
  const selectedSet = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(
    () =>
      values
        .map((val) => options.find((opt) => opt.value === val))
        .filter((opt): opt is ComboboxOption => Boolean(opt)),
    [options, values],
  );
  const grouped = useMemo(() => groupOptions(options), [options]);

  const toggle = (target: string) => {
    if (selectedSet.has(target)) {
      onValuesChange(values.filter((v) => v !== target));
    } else {
      if (maxSelected && values.length >= maxSelected) return;
      onValuesChange([...values, target]);
    }
  };

  return (
    <div data-slot="multi-combobox" className="grid gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-invalid={invalid || undefined}
            disabled={disabled}
            className={cn(triggerBase, className)}
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {selectedOptions.length === 0 ? (
                <span className="truncate text-(--fr-input-placeholder)">
                  {placeholder}
                </span>
              ) : selectedOptions.length <= 3 ? (
                selectedOptions.map((option) => (
                  <span
                    key={option.value}
                    className="inline-flex max-w-full items-center gap-1 rounded bg-panel px-1.5 py-0.5 text-[11px] text-foreground ring-1 ring-border"
                  >
                    <span className="truncate">{option.label}</span>
                  </span>
                ))
              ) : (
                <span className="truncate text-foreground">
                  {selectedOptions.length} selected
                </span>
              )}
            </span>
            <ChevronsUpDown
              aria-hidden
              className="size-3 shrink-0 text-(--fr-text-muted)"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          className={cn(
            "w-(--radix-popover-trigger-width) min-w-72 overflow-hidden p-0",
            contentClassName,
          )}
        >
          <Command>
            <CommandInput
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
            <CommandList className="max-h-[min(320px,50vh)]">
              <CommandEmpty>{emptyText}</CommandEmpty>
              {grouped.map((section) => {
                const items = section.items.map((option) => {
                  const isSelected = selectedSet.has(option.value);
                  const atLimit = Boolean(
                    !isSelected && maxSelected && values.length >= maxSelected,
                  );
                  return (
                    <CommandItem
                      key={option.value}
                      value={searchValueFor(option)}
                      disabled={option.disabled || atLimit}
                      onSelect={() => toggle(option.value)}
                      className="h-auto min-h-8 py-1.5"
                    >
                      <OptionContent option={option} />
                      {isSelected && (
                        <Check
                          aria-hidden
                          className="ml-auto size-3.5 shrink-0 text-foreground"
                        />
                      )}
                    </CommandItem>
                  );
                });
                return section.group ? (
                  <CommandGroup key={section.group} heading={section.group}>
                    {items}
                  </CommandGroup>
                ) : (
                  <CommandGroup key="__ungrouped">{items}</CommandGroup>
                );
              })}
            </CommandList>
            {values.length > 0 && (
              <div className="flex items-center justify-between border-(--fr-menu-separator) border-t px-2.5 py-1.5 text-[11px] text-(--fr-text-muted)">
                <span>
                  {values.length} selected
                  {maxSelected ? ` (max ${maxSelected})` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => onValuesChange([])}
                  className="text-foreground hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}
          </Command>
        </PopoverContent>
      </Popover>
      {selectedOptions.length > 0 && !disabled && (
        <div className="flex flex-wrap gap-1.5">
          {selectedOptions.map((option) => (
            <span
              key={option.value}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-panel px-2 py-0.5 text-[11px] text-foreground"
            >
              <span className="truncate">{option.label}</span>
              {option.description && (
                <span className="truncate font-mono text-(--fr-text-muted)">
                  {option.description}
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${option.label}`}
                onClick={() => toggle(option.value)}
                className="flex size-3.5 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground"
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
