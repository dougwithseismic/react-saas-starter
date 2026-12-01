/*
 * "Link to glossary term" (PRD 96) for a Markdown box: pick a published term
 * and the selected words become a link to it, or, with nothing selected,
 * the term's name is inserted as one. Mentions link by themselves anyway;
 * this is for the words that don't match a name or alias ("it", "this
 * metric") and for terms with Link automatically switched off.
 */
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { BookA } from "lucide-react";
import { type RefObject, useState } from "react";
import { glossaryLinksOptions } from "./queries";

/** `[words](/glossary/slug)` in place of the selection, or at the cursor. */
export function insertTermLink(
  value: string,
  start: number,
  end: number,
  term: { slug: string; name: string },
) {
  const picked = value.slice(start, end).trim();
  const label = (picked || term.name).replace(/[[\]]/g, "");
  const link = `[${label}](/glossary/${term.slug})`;
  return {
    value: value.slice(0, start) + link + value.slice(end),
    cursor: start + link.length,
  };
}

export function GlossaryLinkButton({
  box,
  value,
  onChange,
  current,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  /** The term being edited, which can't link to itself. */
  current?: string;
}) {
  const [open, setOpen] = useState(false);
  const terms = useQuery({ ...glossaryLinksOptions, enabled: open });
  const list = (terms.data?.terms ?? []).filter((term) => term.id !== current);
  // The selection when the menu opened: the box loses focus to the search.
  const [range, setRange] = useState<[number, number]>([0, 0]);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const area = box.current;
          setRange(
            area
              ? [area.selectionStart, area.selectionEnd]
              : [value.length, value.length],
          );
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5">
          <BookA aria-hidden="true" />
          Link to glossary term
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 overflow-hidden p-0">
        <Command loop>
          <CommandInput placeholder="Find a term…" />
          <CommandList>
            <CommandEmpty>
              {terms.isPending
                ? "Loading…"
                : list.length === 0
                  ? "No published terms yet."
                  : "No term matches."}
            </CommandEmpty>
            {list.map((term) => (
              <CommandItem
                key={term.id}
                value={`${term.name} ${term.aliases.join(" ")}`}
                onSelect={() => {
                  const [start, end] = range;
                  const next = insertTermLink(value, start, end, term);
                  onChange(next.value);
                  setOpen(false);
                  requestAnimationFrame(() => {
                    const area = box.current;
                    if (!area) return;
                    area.focus();
                    area.setSelectionRange(next.cursor, next.cursor);
                  });
                }}
              >
                <span className="min-w-0 flex-1 truncate">{term.name}</span>
                {term.aliases[0] && (
                  <span className="shrink-0 text-(--fr-text-muted)">
                    {term.aliases[0]}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A published term by its address, for the site editor: a link's "A
 * glossary term" and the Glossary block's picked terms. A term that isn't
 * live any more stays listed, marked, so the choice isn't lost silently.
 */
export function TermSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  /** The term's slug. */
  value: string | undefined;
  onChange: (slug: string) => void;
}) {
  const terms = useQuery(glossaryLinksOptions);
  const list = terms.data?.terms ?? [];
  const gone = Boolean(
    value && terms.isSuccess && !list.some((term) => term.slug === value),
  );
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue
          placeholder={
            terms.isPending
              ? "Loading…"
              : list.length
                ? "Choose a term"
                : "No published terms yet"
          }
        />
      </SelectTrigger>
      <SelectContent>
        {gone && value && (
          <SelectItem value={value}>Not published: {value}</SelectItem>
        )}
        {list.map((term) => (
          <SelectItem key={term.id} value={term.slug}>
            {term.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
