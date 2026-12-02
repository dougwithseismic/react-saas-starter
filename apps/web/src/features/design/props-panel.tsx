/*
 * The workshop's props panel (PRD 108, part B), for the focused state. A
 * site block gets the page editor's own fields for it (block-props.tsx); a
 * UI kit component a typed form: text, numbers, switches, a choice for a
 * union of literals (from the design manifest) and JSON for plain data.
 * What a workshop file draws itself (an icon, a handler) is shown, not
 * edited. Changes show in the frames at once and stay in the address until
 * Reset; nothing is saved.
 */
import type {
  DesignProp,
  PageComponentName,
  SiteStyles,
} from "@repo/contracts";
import {
  Button,
  Input,
  PanelSection,
  PropertyRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from "@repo/ui";
import {
  isValidElement,
  lazy,
  Suspense,
  useEffect,
  useId,
  useState,
} from "react";
import { isJsonValue, type Json, liveProp } from "./live-edits";
import type { WorkshopEntry } from "./workshop";

const BlockProps = lazy(() => import("./block-props"));

export type PropField =
  | {
      name: string;
      kind: "choice";
      values: (string | number)[];
      unset: boolean;
    }
  | { name: string; kind: "text" }
  | { name: string; kind: "number" }
  | { name: string; kind: "switch" }
  | { name: string; kind: "json" }
  | { name: string; kind: "fixed"; why: string };

const plainType = (type: string) =>
  type.replace(/\s*\|\s*(?:undefined|null)\b/g, "").trim();

/**
 * The fields for a state's props: each prop the state sets, then each
 * simple one the component declares that it doesn't.
 */
export function propFields(
  values: Json,
  declared: readonly DesignProp[],
): PropField[] {
  const byName = new Map(declared.map((prop) => [prop.name, prop]));
  const fields: PropField[] = [];
  const field = (
    name: string,
    value: unknown,
    set: boolean,
  ): PropField | null => {
    // What a frame never applies from a link (a handler, a style, an
    // address, HTML) is shown, not edited.
    if (!liveProp(name))
      return { name, kind: "fixed", why: "Kept as the workshop file sets it" };
    const prop = byName.get(name);
    if (
      prop?.values?.length &&
      (!set || ["string", "number"].includes(typeof value))
    )
      return {
        name,
        kind: "choice",
        values: prop.values,
        unset: !set,
      };
    if (set) {
      if (typeof value === "function")
        return {
          name,
          kind: "fixed",
          why: "A function, set in the workshop file",
        };
      if (
        isValidElement(value) ||
        (Array.isArray(value) && value.some((item) => isValidElement(item)))
      )
        return { name, kind: "fixed", why: "Drawn by the workshop file" };
      if (typeof value === "boolean") return { name, kind: "switch" };
      if (typeof value === "number") return { name, kind: "number" };
      if (typeof value === "string") return { name, kind: "text" };
      if (isJsonValue(value)) return { name, kind: "json" };
      return { name, kind: "fixed", why: "Set in the workshop file" };
    }
    const type = prop ? plainType(prop.type) : "";
    if (type === "boolean") return { name, kind: "switch" };
    if (type === "string") return { name, kind: "text" };
    if (type === "number") return { name, kind: "number" };
    return null;
  };
  for (const [name, value] of Object.entries(values)) {
    if (name === "ref" || name === "key") continue;
    const made = field(name, value, true);
    if (made) fields.push(made);
  }
  for (const prop of declared) {
    if (Object.hasOwn(values, prop.name) || !liveProp(prop.name)) continue;
    const made = field(prop.name, undefined, false);
    if (made) fields.push(made);
  }
  return fields;
}

export function PropsPanel({
  entry,
  state,
  states,
  patch,
  onPatch,
  onReset,
  onPickState,
  declared,
  background,
  styles,
  tooLarge,
  resetKey,
}: {
  entry: WorkshopEntry;
  /** The focused state; none, and the panel asks for one. */
  state: string | undefined;
  states: readonly string[];
  patch: Json;
  onPatch: (patch: Json | null) => void;
  onReset: () => void;
  onPickState: (state: string) => void;
  /** The component's props, from the design manifest. */
  declared: readonly DesignProp[];
  background: string;
  styles: SiteStyles | null;
  tooLarge: boolean;
  /** Changes when the edits are reset, to read them again. */
  resetKey: number;
}) {
  const changed = Object.keys(patch).length;
  if (!state)
    return (
      <div className="grid gap-2 px-1.25 py-3">
        <p className="text-[11px] text-(--fr-text-muted)">
          Pick a state to change its props.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {states.map((name) => (
            <Button
              key={name}
              size="sm"
              variant="secondary"
              onClick={() => onPickState(name)}
            >
              {name}
            </Button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="grid pb-4">
      <div className="flex min-h-12 items-center justify-between gap-2 pl-1.25">
        <p className="text-[11px] text-(--fr-text-muted)">
          {changed
            ? `${changed} changed in the ${state} state. Nothing is saved.`
            : `The ${state} state. Changes show at once; nothing is saved.`}
        </p>
        <Button variant="ghost" size="sm" disabled={!changed} onClick={onReset}>
          Reset
        </Button>
      </div>
      {tooLarge && (
        <p role="status" className="px-1.25 pb-2.5 text-[11px] text-warning">
          These edits are too long to keep in the address: they're shown here
          and will be gone on reload.
        </p>
      )}
      {entry.kind === "block" ? (
        <Suspense
          fallback={
            <p className="px-1.25 text-[11px] text-(--fr-text-muted)">
              Loading the block's fields…
            </p>
          }
        >
          <BlockProps
            key={`${state}:${background}:${resetKey}`}
            name={entry.name as PageComponentName}
            state={state}
            background={background}
            patch={patch}
            styles={styles}
            onPatch={(next) => onPatch(Object.keys(next).length ? next : null)}
          />
        </Suspense>
      ) : (
        <ComponentProps
          values={(entry.workshop?.states[state] ?? {}) as Json}
          declared={declared}
          patch={patch}
          onPatch={onPatch}
        />
      )}
    </div>
  );
}

function ComponentProps({
  values,
  declared,
  patch,
  onPatch,
}: {
  values: Json;
  declared: readonly DesignProp[];
  patch: Json;
  onPatch: (patch: Json | null) => void;
}) {
  const fields = propFields(values, declared);
  const set = (name: string, value: unknown) => {
    const next = { ...patch };
    // Back to the state's own value, or unset where it set none.
    if (
      value === undefined ||
      JSON.stringify(value) === JSON.stringify(values[name])
    )
      delete next[name];
    else next[name] = value;
    onPatch(Object.keys(next).length ? next : null);
  };
  if (!fields.length)
    return (
      <p className="px-1.25 text-[11px] text-(--fr-text-muted)">
        This state has no props to change.
      </p>
    );
  return (
    <PanelSection title="Props">
      {fields.map((field) => (
        <PropRow
          key={field.name}
          field={field}
          value={
            Object.hasOwn(patch, field.name)
              ? patch[field.name]
              : values[field.name]
          }
          edited={Object.hasOwn(patch, field.name)}
          onChange={(value) => set(field.name, value)}
        />
      ))}
    </PanelSection>
  );
}

const unsetChoice = "__unset";

function PropRow({
  field,
  value,
  edited,
  onChange,
}: {
  field: PropField;
  value: unknown;
  edited: boolean;
  onChange: (value: unknown) => void;
}) {
  const id = useId();
  const label = (
    <span className="flex min-w-0 items-center gap-1.5">
      {edited && (
        <span
          role="img"
          aria-label="Changed"
          className="size-1.5 shrink-0 rounded-full bg-tint"
        />
      )}
      <span className="truncate">{field.name}</span>
    </span>
  );
  if (field.kind === "json")
    return (
      <div className="grid gap-1.5 py-1.25 pl-2.5">
        <label htmlFor={id} className="text-label">
          {label}
        </label>
        <JsonField id={id} value={value} onChange={onChange} />
      </div>
    );
  return (
    <PropertyRow
      label={label}
      htmlFor={field.kind === "choice" ? undefined : id}
    >
      {field.kind === "fixed" ? (
        <span className="truncate text-[11px] text-(--fr-text-muted)">
          {field.why}
        </span>
      ) : field.kind === "switch" ? (
        <Switch
          id={id}
          aria-label={field.name}
          checked={value === true}
          onCheckedChange={(on) => onChange(on)}
        />
      ) : field.kind === "number" ? (
        <NumberField
          id={id}
          value={typeof value === "number" ? value : undefined}
          onChange={onChange}
        />
      ) : field.kind === "text" ? (
        <Input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Select
          value={value === undefined ? unsetChoice : String(value)}
          onValueChange={(next) =>
            onChange(
              next === unsetChoice
                ? undefined
                : (field.values.find((item) => String(item) === next) ?? next),
            )
          }
        >
          <SelectTrigger aria-label={field.name} className="w-full min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-[min(360px,60dvh)]">
            {field.unset && (
              <SelectItem value={unsetChoice}>Not set</SelectItem>
            )}
            {field.values.map((item) => (
              <SelectItem key={String(item)} value={String(item)}>
                {String(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </PropertyRow>
  );
}

/**
 * A number, taken as it's typed. Emptied, it waits for the next one rather
 * than jump back; left empty, it shows the value again.
 */
function NumberField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number | undefined;
  onChange: (value: unknown) => void;
}) {
  const text = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  return (
    <Input
      id={id}
      type="number"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = Number.parseFloat(event.target.value);
        if (Number.isFinite(next)) onChange(next);
      }}
      onBlur={() => setDraft(text)}
      className="tabular-nums"
    />
  );
}

/** Plain data as JSON, taken once it reads. */
function JsonField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const text = JSON.stringify(value, null, 2) ?? "";
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(text), [text]);
  const commit = () => {
    try {
      const next: unknown = JSON.parse(draft);
      setError(null);
      onChange(next);
    } catch {
      setError("That isn't JSON yet.");
    }
  };
  return (
    <div className="grid gap-1 pr-0.5">
      <Textarea
        id={id}
        value={draft}
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        className="min-h-24 font-mono text-[11px]"
      />
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}
