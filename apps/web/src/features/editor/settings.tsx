/*
 * The page's own Style panel: its fill, text colour and header mode, as
 * Framer-style rows (label on the left, a 135px control on the right).
 */
import { useNode } from "@craftjs/core";
import {
  PanelSection,
  PropertyRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useEffect, useId, useState } from "react";

type Props = Record<string, unknown>;

function useProp<T>(name: string, fallback: T) {
  const { value, actions } = useNode((node) => ({
    value: (node.data.props as Props)[name] as T | undefined,
  }));
  return [
    value ?? fallback,
    (next: T) =>
      actions.setProp((props: Props) => {
        props[name] = next;
      }, 300),
  ] as const;
}

const hex = /^#[0-9a-f]{6}$/i;
/** A colour prop of the selected layer: a swatch to pick it and its hex value. */
export function ColorProp({
  label,
  name,
  fallback,
  allowInherit,
}: {
  label: string;
  name: string;
  fallback: string;
  allowInherit?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useProp<string>(name, fallback);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const swatch = hex.test(value) ? value : "#000000";
  function commit(text: string) {
    const next = text.trim().toLowerCase();
    if (
      hex.test(next) ||
      next === "transparent" ||
      (allowInherit && next === "inherit")
    )
      setValue(next);
    else setDraft(value);
  }
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="flex h-7.5 w-full items-center gap-1.5 rounded-md bg-input pl-1.25">
        <label
          className="relative size-5 shrink-0 overflow-hidden rounded-sm"
          style={{
            background: hex.test(value)
              ? value
              : "repeating-conic-gradient(#999 0 25%, transparent 0 50%) 0 0 / 8px 8px",
            boxShadow: "inset 0 0 0 1px #ffffff1a",
          }}
        >
          <span className="sr-only">Pick {label.toLowerCase()}</span>
          <input
            type="color"
            value={swatch}
            onChange={(event) => setValue(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          id={id}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
          }}
          className="h-full w-full min-w-0 border-0 bg-transparent pr-1.5 text-(--fr-input-text) outline-none"
        />
      </div>
    </PropertyRow>
  );
}

function ChoiceProp({
  label,
  name,
  fallback,
  options,
}: {
  label: string;
  name: string;
  fallback: string | number;
  options: [value: string, label: string][];
}) {
  const [value, setValue] = useProp<string | number>(name, fallback);
  const numeric = typeof fallback === "number";
  return (
    <PropertyRow label={label}>
      <Select
        value={String(value)}
        onValueChange={(next) => setValue(numeric ? Number(next) : next)}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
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

export function PageSettingsPanel() {
  return (
    <PanelSection title="Page">
      <ColorProp label="Fill" name="background" fallback="#ffffff" />
      <ColorProp label="Text" name="color" fallback="#111111" />
      <ChoiceProp
        label="Header"
        name="nav"
        fallback="light"
        options={[
          ["light", "Leave room for it"],
          ["transparent", "Over the hero"],
        ]}
      />
    </PanelSection>
  );
}
