/*
 * The Style panel's ways into a page's data (PRD 155, part A): Insert field
 * for words, and the fields a picture or a link can come from. A field is
 * written into the prop as its token (`{event.title}`), so copying,
 * translating and agents keep it; the canvas and the site fill it in.
 */
import {
  closestField,
  type DataField,
  type DataFieldKind,
  type DataSourceId,
  dataSourceIds,
  dataSources,
  fieldKeywords,
  fieldToken,
  fieldTokensIn,
  fieldValue,
  type PageData,
  resolveFieldTokens,
} from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  cn,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from "@repo/ui";
import { Braces } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";
import {
  TokenSuggest,
  type TokenSuggestion,
} from "../../../components/token-suggest";
import { usePageData } from "./page-data";

type PageFieldSource = {
  id: DataSourceId;
  /** "Event" */
  label: string;
  groups: { group: string; fields: DataField[] }[];
};

/** A source's fields that fit `kinds`, in their groups' order. */
function groupsOf(fields: readonly DataField[], kinds?: DataFieldKind[]) {
  const groups: PageFieldSource["groups"] = [];
  for (const item of fields) {
    if (kinds && !kinds.includes(item.kind)) continue;
    const last = groups.at(-1);
    if (last?.group === item.group) last.fields.push(item);
    else groups.push({ group: item.group, fields: [item] });
  }
  return groups;
}

/** The sources this page shows an item of, with their fields that fit. */
function sourcesOf(
  data: PageData | undefined,
  kinds?: DataFieldKind[],
): PageFieldSource[] {
  if (!data) return [];
  return dataSourceIds
    .filter((id) => data[id])
    .map((id) => ({
      id,
      label: dataSources[id].label,
      groups: groupsOf(dataSources[id].fields, kinds),
    }))
    .filter((source) => source.groups.length > 0);
}

/** The page's data and the sources it can fill fields from. */
export function usePageFields(kinds?: DataFieldKind[]) {
  const data = usePageData();
  return { data, sources: sourcesOf(data, kinds) };
}

/** A field as words show it: the previewed item's value, on one line. */
const shownValue = (token: string, data: PageData | undefined) =>
  data ? resolveFieldTokens(token, data, "plain").replace(/\s+/g, " ") : "";

/** Every field words can hold, with what it fills in for the shown item. */
function suggestionsOf(
  sources: PageFieldSource[],
  data: PageData | undefined,
): TokenSuggestion[] {
  return sources.flatMap((source) =>
    source.groups.flatMap((group) =>
      group.fields.map((item) => {
        const token = fieldToken(source.id, item.key);
        return {
          token,
          label: item.label,
          group:
            sources.length > 1
              ? `${source.label}: ${group.group}`
              : group.group,
          value: shownValue(token, data),
          keywords: fieldKeywords(item),
        };
      }),
    ),
  );
}

/**
 * What the shown item is called and what it is: "Pricing workshop", an
 * event. The first source the page has one of.
 */
function shownItem(data: PageData | undefined) {
  const source = dataSourceIds.find((id) => data?.[id]);
  const title = source && fieldValue({ source, key: "title" }, data);
  return source && title ? { title, noun: fieldSourceNoun(source) } : undefined;
}

const capitalised = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);

/** What a source's item is called in a sentence: "event", "product". */
export const fieldSourceNoun = (source: DataSourceId) =>
  dataSources[source].label.toLowerCase();

/** The item a field's words or address come from: "product". */
export const fieldItemNoun = (text: string) =>
  fieldSourceNoun(fieldTokensIn(text)[0]?.source ?? "event");

/**
 * Typing "{" in the editor's words (the canvas and the Style panel) lists
 * the page's fields; on a page with no item, nothing.
 */
export function PageFieldSuggest() {
  const { data, sources } = usePageFields();
  const suggestions = useMemo(
    () => suggestionsOf(sources, data),
    [sources, data],
  );
  const title = shownItem(data)?.title;
  return (
    <TokenSuggest
      suggestions={suggestions}
      trigger="{"
      within=".site[data-editor]"
      title={title ? `Fields, filled in from ${title}` : "Fields"}
      emptyValue="Empty here: hides on the site"
    />
  );
}

/** Each source's fields as menu items, grouped. */
export function FieldMenuItems({
  sources,
  onPick,
}: {
  sources: PageFieldSource[];
  onPick: (token: string, field: DataField) => void;
}) {
  return sources.map((source, at) =>
    source.groups.map((group, index) => (
      <Fragment key={`${source.id}:${group.group}`}>
        {(at > 0 || index > 0) && <DropdownMenuSeparator />}
        <DropdownMenuLabel>
          {sources.length > 1 ? `${source.label}: ${group.group}` : group.group}
        </DropdownMenuLabel>
        {group.fields.map((item) => (
          <DropdownMenuItem
            key={item.key}
            onSelect={() => onPick(fieldToken(source.id, item.key), item)}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.hint && (
              <span className="ml-3 shrink-0 text-muted-foreground text-xs">
                {item.hint}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </Fragment>
    )),
  );
}

/**
 * Insert field: a searchable list of the page's fields, each with what it
 * fills in, that puts the field's token into the words in the control with
 * `id` where its caret was (or at the end, with a space before it when it
 * would touch a word), then the caret after it.
 */
export function InsertFieldMenu({
  id,
  label,
  value,
  sources,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  sources: PageFieldSource[];
  onChange: (next: string) => void;
}) {
  const data = usePageData();
  const [open, setOpen] = useState(false);
  const caret = useRef<number | null>(null);
  const suggestions = useMemo(
    () => suggestionsOf(sources, data),
    [sources, data],
  );
  if (!sources.length) return null;
  const control = () =>
    document.getElementById(id) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
  const insert = (token: string) => {
    const text = control()?.value ?? value;
    const at = control()?.selectionStart ?? text.length;
    const end = control()?.selectionEnd ?? at;
    const before = text.slice(0, at);
    const added = `${before && !/\s$/.test(before) ? " " : ""}${token}`;
    caret.current = at + added.length;
    onChange(before + added + text.slice(end));
    setOpen(false);
  };
  const groups: { group: string; items: TokenSuggestion[] }[] = [];
  for (const item of suggestions) {
    const group = item.group ?? "";
    const last = groups.at(-1);
    if (last && last.group === group) last.items.push(item);
    else groups.push({ group, items: [item] });
  }
  const shown = shownItem(data);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content="Insert a field, or type { in the words" side="left">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Insert a field into ${label.toLowerCase()}`}
            className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-button text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:text-foreground"
          >
            <Braces className="size-3.5" />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-80 overflow-hidden p-0"
        // Back to the words, the caret after the field, once one is picked.
        onCloseAutoFocus={(event) => {
          const at = caret.current;
          if (at === null) return;
          event.preventDefault();
          caret.current = null;
          requestAnimationFrame(() => {
            control()?.focus();
            control()?.setSelectionRange(at, at);
          });
        }}
      >
        <Command>
          <CommandInput
            placeholder="Search fields"
            aria-label="Search fields"
            className="text-[13px]!"
          />
          {shown && (
            <p className="border-(--fr-menu-separator) border-b px-3 py-1.5 text-(--fr-text-muted) text-[11px]">
              Values from {shown.title}, the {shown.noun} the canvas is showing.
            </p>
          )}
          <CommandList className="max-h-[min(360px,55vh)]">
            <CommandEmpty>No field matches.</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.group} heading={group.group}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.token}
                    value={[
                      item.label,
                      item.token,
                      group.group,
                      ...(item.keywords ?? []),
                      item.value,
                    ].join(" ")}
                    title={item.token}
                    onSelect={() => insert(item.token)}
                  >
                    <span className="shrink-0 truncate">{item.label}</span>
                    <span
                      className={cn(
                        "ml-auto min-w-0 truncate text-right text-[11px]",
                        item.value
                          ? "text-[#0b6bcb] dark:text-[#5cb8ff]"
                          : "text-(--fr-text-muted) italic",
                      )}
                    >
                      {item.value || "Empty"}
                    </span>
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

/**
 * What a field's words say about their tokens: filled from the item, a
 * token its source has no field for (with the one likely meant, a click
 * away), or a field on a page with no such item.
 */
export function FieldTokenNote({
  text,
  data,
  onFix,
}: {
  text: string;
  data: PageData | undefined;
  /** Puts the words back with a mistyped field replaced. */
  onFix?: (next: string) => void;
}) {
  const uses = fieldTokensIn(text);
  const first = uses[0];
  if (!first) return null;
  const unknown = uses.find((use) => !use.field);
  const missing = uses.find((use) => use.field && !data?.[use.source]);
  if (unknown) {
    const meant = closestField(unknown.source, unknown.key);
    const fix = meant && fieldToken(unknown.source, meant.key);
    return (
      <div
        role="alert"
        className="grid gap-1 rounded-md bg-[#b4231814] px-2 py-1.5 text-[11px] text-destructive"
      >
        <p>
          {`${capitalised(dataSources[unknown.source].item)} has no “${unknown.key}”, so ${unknown.token} shows as typed.`}
          {meant ? ` Did you mean ${meant.label}?` : " Type { to choose one."}
        </p>
        {fix && onFix && (
          <button
            type="button"
            className="justify-self-start rounded-sm font-[550] underline underline-offset-2 hover:no-underline"
            onClick={() => onFix(text.split(unknown.token).join(fix))}
          >
            Use {meant.label} instead
          </button>
        )}
      </div>
    );
  }
  if (missing)
    return (
      <p role="alert" className="text-[11px] text-destructive">
        {`This page shows no ${fieldSourceNoun(missing.source)}, so ${missing.token} is shown as typed.`}
      </p>
    );
  return (
    <p className="text-[11px] text-(--fr-text-muted)">
      {`Blue words are filled in from each ${fieldSourceNoun(first.source)}.`}
    </p>
  );
}
