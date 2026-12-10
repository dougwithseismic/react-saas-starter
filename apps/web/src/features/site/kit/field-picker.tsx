/*
 * The Style panel's ways into a page's data (PRD 155, part A): Insert field
 * for words, and the fields a picture or a link can come from. A field is
 * written into the prop as its token (`{event.title}`), so copying,
 * translating and agents keep it; the canvas and the site fill it in.
 */
import {
  type DataField,
  type DataFieldKind,
  type DataSourceId,
  dataSourceIds,
  dataSources,
  fieldToken,
  fieldTokensIn,
  type PageData,
} from "@repo/contracts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui";
import { Braces } from "lucide-react";
import { Fragment } from "react";
import { usePageData } from "./editable";

export type PageFieldSource = {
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
export function sourcesOf(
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

/** Insert field: a field's token into some words, where the caret was. */
export function InsertFieldMenu({
  label,
  sources,
  onPick,
}: {
  label: string;
  sources: PageFieldSource[];
  onPick: (token: string) => void;
}) {
  if (!sources.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Insert a field into ${label.toLowerCase()}`}
          title="Insert field"
          className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-button text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Braces className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-96 w-64 overflow-y-auto"
      >
        <FieldMenuItems sources={sources} onPick={(token) => onPick(token)} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Inserts `token` into the control with `id` where its caret is (or at the
 * end), with a space before it when it would touch a word.
 */
export function withTokenAtCaret(id: string, value: string, token: string) {
  const control = document.getElementById(id) as
    | HTMLInputElement
    | HTMLTextAreaElement
    | null;
  const text = control?.value ?? value;
  const at = control?.selectionStart ?? text.length;
  const end = control?.selectionEnd ?? at;
  const before = text.slice(0, at);
  const gap = before && !/\s$/.test(before) ? " " : "";
  return `${before}${gap}${token}${text.slice(end)}`;
}

/**
 * What a field's words say about their tokens: filled from the event, a
 * token the event has no field for, or a field on a page with no event.
 */
export function FieldTokenNote({
  text,
  data,
}: {
  text: string;
  data: PageData | undefined;
}) {
  const uses = fieldTokensIn(text);
  const first = uses[0];
  if (!first) return null;
  const unknown = uses.filter((use) => !use.field);
  const missing = uses.find((use) => use.field && !data?.[use.source]);
  const itemOf = (source: DataSourceId) =>
    dataSources[source].label.toLowerCase();
  if (unknown.length)
    return (
      <p role="alert" className="text-[11px] text-destructive">
        {`${unknown.map((use) => use.token).join(", ")} ${
          unknown.length > 1 ? "aren't fields" : "isn't a field"
        }: shown as typed.`}
      </p>
    );
  if (missing)
    return (
      <p role="alert" className="text-[11px] text-destructive">
        {`This page shows no ${itemOf(missing.source)}, so ${missing.token} is shown as typed.`}
      </p>
    );
  return (
    <p className="text-[11px] text-(--fr-text-muted)">
      {`Fields in braces are filled in from each ${itemOf(first.source)}.`}
    </p>
  );
}
