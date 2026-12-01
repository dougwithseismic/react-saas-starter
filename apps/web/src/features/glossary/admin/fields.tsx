/*
 * The term editor's own controls (PRD 96): aliases as chips, the short
 * definition's word count, the search result preview, a picker for related
 * terms and answers, and the bar for an agent's revision of a live term.
 */
import {
  type AdminGlossaryTerm,
  adminGlossaryTermSchema,
  definitionLength,
  glossaryLimits,
  glossaryTermPath,
  snippetOf,
  termKey,
} from "@repo/contracts";
import { Button, cn, Feedback, Tooltip } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Bot, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { post, remove } from "../../../lib/api";
import { relativeTime } from "../../account/shared";
import { termPath } from "./queries";

const chip =
  "flex h-6.5 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-foreground";
const inputClass =
  "h-7.5 rounded-md bg-input px-2 text-(--fr-input-text) outline-none placeholder:text-(--fr-input-placeholder) focus-visible:ring-2 focus-visible:ring-ring";

/** Aliases as chips: Enter or a comma adds one, × takes it off. */
export function AliasesField({
  value,
  onChange,
  name,
}: {
  value: string[];
  onChange: (aliases: string[]) => void;
  name: string;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const full = value.length >= glossaryLimits.aliases;
  const add = () => {
    const alias = text.trim().replace(/,$/, "").trim();
    if (!alias) return;
    const key = termKey(alias);
    if (key === termKey(name)) setNote("That's the term's own name.");
    else if (value.some((item) => termKey(item) === key))
      setNote(`"${alias}" is already here.`);
    else {
      onChange([...value, alias.slice(0, glossaryLimits.alias)]);
      setNote(null);
    }
    setText("");
  };
  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Aliases">
          {value.map((alias) => (
            <li key={alias} className={chip}>
              {alias}
              <button
                type="button"
                aria-label={`Remove ${alias}`}
                onClick={() => onChange(value.filter((item) => item !== alias))}
                className="flex size-4.5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <>
          <label htmlFor={id} className="sr-only">
            Add an alias
          </label>
          <input
            id={id}
            value={text}
            maxLength={glossaryLimits.alias}
            placeholder={
              value.length ? "Add another" : "An abbreviation or another name"
            }
            onChange={(event) => {
              if (event.target.value.endsWith(",")) {
                setText(event.target.value);
                queueMicrotask(add);
              } else setText(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            onBlur={add}
            className={inputClass}
          />
        </>
      )}
      {note && (
        <span className="text-[11px] text-muted-foreground">{note}</span>
      )}
    </div>
  );
}

/** "27 words", green inside 15–45. */
export function DefinitionCount({ text }: { text: string }) {
  const { words, fits, hint } = definitionLength(text);
  return (
    <span
      data-testid="definition-words"
      className={cn(
        "text-[11px] tabular-nums",
        fits ? "text-(--fr-success,#16a34a)" : "text-muted-foreground",
        words > 45 && "text-(--fr-warning,#d97706)",
      )}
    >
      {fits ? `${hint} · a good length` : hint}
    </span>
  );
}

/** How the term could look in a search result. */
export function TermSnippet({
  name,
  slug,
  shortDefinition,
}: {
  name: string;
  slug: string;
  shortDefinition: string;
}) {
  const host = typeof window === "undefined" ? "" : window.location.host;
  const title = name ? `${name}: what it means` : "Your term";
  return (
    <figure
      aria-label="Search result preview"
      className="grid gap-1 rounded-md border border-border bg-white p-3.5 font-[arial,sans-serif] text-[#202124]"
    >
      <span className="truncate text-[12px] text-[#4d5156]">
        {host}
        {glossaryTermPath(slug || "your-term").replaceAll("/", " › ")}
      </span>
      <span className="line-clamp-2 text-[18px] text-[#1a0dab] leading-[1.3]">
        {title.length > 60 ? `${title.slice(0, 59)}…` : title}
      </span>
      <span className="line-clamp-2 text-[13px] text-[#4d5156] leading-[1.5]">
        {shortDefinition
          ? snippetOf(shortDefinition)
          : "The short definition shows here, cut at about 155 characters."}
      </span>
    </figure>
  );
}

/** Pick a few from a list: chips for the chosen, a filter for the rest. */
export function PickList({
  items,
  value,
  onChange,
  max,
  label,
  placeholder,
  empty,
}: {
  items: { id: string; label: string; note?: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  max: number;
  label: string;
  placeholder: string;
  empty: string;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const chosen = value
    .map((itemId) => items.find((item) => item.id === itemId))
    .filter((item): item is (typeof items)[number] => Boolean(item));
  const search = text.trim().toLowerCase();
  const matches = items.filter(
    (item) =>
      !value.includes(item.id) &&
      (!search || item.label.toLowerCase().includes(search)),
  );
  const full = value.length >= max;
  return (
    <div className="grid gap-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {chosen.map((item) => (
            <li key={item.id} className={cn(chip, "max-w-full")}>
              <span className="truncate">{item.label}</span>
              <button
                type="button"
                aria-label={`Remove ${item.label}`}
                onClick={() =>
                  onChange(value.filter((itemId) => itemId !== item.id))
                }
                className="flex size-4.5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length === 0 ? (
        <span className="text-muted-foreground">{empty}</span>
      ) : (
        !full && (
          <div className="grid gap-1.5">
            <label htmlFor={id} className="sr-only">
              {placeholder}
            </label>
            <input
              id={id}
              value={text}
              placeholder={placeholder}
              onChange={(event) => setText(event.target.value)}
              className={inputClass}
            />
            {matches.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {matches.slice(0, search ? 12 : 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.note}
                    onClick={() => {
                      onChange([...value, item.id]);
                      setText("");
                    }}
                    className="flex h-6.5 max-w-full items-center gap-1 rounded-md border border-border px-2 text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="size-3 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}

/** An agent's revision of a live term, waiting beside it. */
export function TermRevisionBar({
  term,
  dirty,
  previewing,
  setPreviewing,
  done,
}: {
  term: AdminGlossaryTerm;
  dirty: boolean;
  previewing: boolean;
  setPreviewing: (previewing: boolean) => void;
  done: (result: AdminGlossaryTerm) => void;
}) {
  const path = `${termPath(term.id)}/revision`;
  const publish = useMutation({
    mutationFn: () => post(`${path}/publish`, adminGlossaryTermSchema),
    onSuccess: done,
  });
  const discard = useMutation({
    mutationFn: () => remove(path, adminGlossaryTermSchema),
    onSuccess: done,
  });
  const revision = term.revision;
  if (!revision) return null;
  const outdated = revision.baseUpdatedAt !== term.updatedAt;
  const busy = publish.isPending || discard.isPending;
  const blocked = outdated
    ? "The live term changed after the agent read it"
    : dirty
      ? "Update or undo your own edits first"
      : null;
  return (
    <section
      aria-label="Agent's revision"
      data-testid="agent-revision"
      className="grid gap-2 border-border border-b bg-panel px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-(--fr-component)/10 text-(--fr-component)">
          <Bot className="size-3" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-(--fr-text-muted) leading-[1.5]">
          <span className="font-[550] text-foreground">
            An agent drafted a revision
          </span>{" "}
          {relativeTime(revision.draftedAt)}.{" "}
          {outdated
            ? "The live term was edited after the agent read it, so it can't be published over those edits. Ask the agent to redraft it, or discard it."
            : "Visitors see the live term until you publish it."}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={previewing}
            onClick={() => setPreviewing(!previewing)}
          >
            {previewing ? "Show live term" : "Preview revision"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => discard.mutate()}
          >
            {discard.isPending ? "Discarding…" : "Discard"}
          </Button>
          <Tooltip content={blocked ?? "Visitors see the revision at once"}>
            <span>
              <Button
                size="sm"
                disabled={busy || blocked !== null}
                onClick={() => publish.mutate()}
              >
                {publish.isPending ? "Publishing…" : "Publish revision"}
              </Button>
            </span>
          </Tooltip>
        </div>
      </div>
      {revision.note && (
        <p className="pl-7.5 text-(--fr-text-muted) leading-[1.5]">
          “{revision.note}”
        </p>
      )}
      {(publish.error || discard.error) && (
        <div className="pl-7.5">
          <Feedback error={publish.error?.message ?? discard.error?.message} />
        </div>
      )}
    </section>
  );
}
