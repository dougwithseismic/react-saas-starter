/*
 * The Overlay tab's fields (PRD 79, part C; PRD 88): numbers saved on
 * Enter, switches, choices, chips and the page search, shared by its parts
 * and the rule builder (overlay-rules.tsx).
 */
import { foldersOver, pageHasAddress, pagePath } from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { pagesOptions } from "../admin/queries";

export function Problem({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="px-2.5 pb-1.25 text-[11px] text-destructive">
      {children}
    </p>
  );
}

/**
 * A whole number, saved on Enter or leaving the field; the arrow keys
 * nudge it (by ten with Shift). One out of range is kept, with its reason.
 */
export function NumberField({
  label,
  value,
  unit,
  onCommit,
}: {
  label: string;
  value: number;
  unit: string;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw = text) => {
    const next = Number(raw.trim());
    if (!raw.trim() || !Number.isInteger(next)) return setText(String(value));
    setText(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <PropertyRow label={label} htmlFor={id}>
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        className="tabular-nums"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const base = Number(text.trim());
          if (!Number.isInteger(base)) return;
          const step =
            (event.shiftKey ? 10 : 1) * (event.key === "ArrowUp" ? 1 : -1);
          commit(String(base + step));
        }}
      />
      <span className="shrink-0 text-(--fr-text-muted)">{unit}</span>
    </PropertyRow>
  );
}

/** Text saved on Enter or leaving the field. */
export function TextField({
  label,
  value,
  placeholder,
  prefix,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** Shown before it: "#" for an anchor id. */
  prefix?: string;
  onCommit: (value: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    setText(next);
    if (next !== value) onCommit(next);
  };
  return (
    <PropertyRow label={label} htmlFor={id}>
      {prefix && (
        <span aria-hidden className="-mr-1.5 shrink-0 text-(--fr-text-muted)">
          {prefix}
        </span>
      )}
      <Input
        id={id}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </PropertyRow>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  // A switch needs little room: its label takes the rest, so a long one
  // ("A section comes into view") reads whole.
  return (
    <PropertyRow label={label} className="grid-cols-[1fr_auto] pr-2.5">
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </PropertyRow>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <PropertyRow label={label}>
      <Segmented
        type="single"
        aria-label={label}
        value={value}
        onValueChange={(next) => next && onChange(next as T)}
      >
        {options.map(([option, text]) => (
          <SegmentedItem key={option} value={option} className="text-[11px]">
            {text}
          </SegmentedItem>
        ))}
      </Segmented>
    </PropertyRow>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  value: T | "";
  options: readonly (readonly [T, string])[];
  /** Shown when nothing is chosen yet. */
  placeholder?: string;
  onChange: (value: T) => void;
}) {
  return (
    <PropertyRow label={label}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={label} className="min-w-0 flex-1">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PropertyRow>
  );
}

/**
 * Several of a few things, as buttons that stay pressed: devices, sources,
 * plans, days. They wrap onto a second line in a narrow panel.
 */
export function MultiPick<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: readonly T[];
  options: readonly (readonly [T, string, string?])[];
  onChange: (value: T[]) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled set of toggle buttons
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-1 px-2.5 py-1"
    >
      {options.map(([option, text, name]) => {
        const on = value.includes(option);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            aria-label={name}
            onClick={() =>
              onChange(
                on
                  ? value.filter((item) => item !== option)
                  : options
                      .map(([item]) => item)
                      .filter(
                        (item) => item === option || value.includes(item),
                      ),
              )
            }
            className={cn(
              "h-6.5 min-w-7 rounded-md px-2 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
              on
                ? "bg-tint/15 text-foreground"
                : "bg-input text-(--fr-text-muted) hover:text-foreground",
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** A removable line in a list: a page, a folder or a country. */
export function Chip({
  children,
  warning,
  removeLabel,
  onRemove,
}: {
  children: ReactNode;
  warning?: string;
  removeLabel: string;
  onRemove: () => void;
}) {
  return (
    <li className="flex min-h-7.5 items-center gap-1.5 rounded-md bg-(--fr-input) py-1 pr-1 pl-2.5">
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-foreground">{children}</span>
        {warning && (
          <span className="flex items-center gap-1 text-[11px] text-warning">
            <TriangleAlert aria-hidden className="size-3 shrink-0" />
            {warning}
          </span>
        )}
      </span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="flex size-6 shrink-0 items-center justify-center rounded-sm text-(--fr-text-muted) outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <X className="size-3" />
      </button>
    </li>
  );
}

/** Pages and folders to choose from: every page with an address, and every folder over one. */
export function useTargets() {
  const pages = useQuery(pagesOptions);
  return useMemo(() => {
    const slugs = (pages.data?.pages ?? [])
      .map((page) => page.slug)
      .filter(pageHasAddress);
    const folders = [
      ...new Set(slugs.flatMap((slug) => foldersOver(slug).slice(0, -1))),
    ].map((folder) => `/${folder}`);
    const options = [
      ...slugs.map(pagePath),
      ...folders.map((folder) => `${folder}/*`),
    ].sort((a, b) => a.localeCompare(b));
    return {
      slugs,
      options,
      folders: folders.sort((a, b) => a.localeCompare(b)),
      loaded: pages.isSuccess,
    };
  }, [pages.data, pages.isSuccess]);
}

/** A target as the panel names it: "/pricing", or "Everything in /blog". */
export const targetLabel = (target: string) =>
  target.endsWith("/*") ? `Everything in ${target.slice(0, -2)}` : target;

/** A search over the site's pages (and folders), in a popover. */
export function PagePicker({
  trigger,
  options,
  label = targetLabel,
  onPick,
}: {
  trigger: ReactNode;
  options: string[];
  label?: (option: string) => string;
  onPick: (option: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-64 overflow-hidden p-0">
        <Command>
          <CommandInput
            placeholder="Search pages"
            aria-label="Search pages"
            className="text-[13px]!"
          />
          <CommandList className="max-h-[min(300px,50vh)]">
            <CommandEmpty>No page matches.</CommandEmpty>
            {options.map((option) => (
              <CommandItem
                key={option}
                value={option}
                onSelect={() => {
                  onPick(option);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{label(option)}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
