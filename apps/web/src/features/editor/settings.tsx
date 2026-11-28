/*
 * The Style panel: each block's properties as Framer-style rows (label on
 * the left, a 135px control on the right, a 40px step).
 */
import { useNode } from "@craftjs/core";
import {
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@repo/ui";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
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

function NumberProp({
  label,
  name,
  fallback,
  min = 0,
  max = 4000,
  step = 1,
  unit,
}: {
  label: string;
  name: string;
  fallback: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  const id = useId();
  const [value, setValue] = useProp<number>(name, fallback);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  function commit(text: string) {
    const number = Number(text);
    if (Number.isFinite(number))
      setValue(Math.min(max, Math.max(min, Math.round(number / step) * step)));
    else setDraft(String(value));
  }
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="relative w-full">
        <Input
          id={id}
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const delta =
                (event.key === "ArrowUp" ? step : -step) *
                (event.shiftKey ? 10 : 1);
              commit(String(value + delta));
            }
          }}
          className={unit ? "pr-7" : undefined}
        />
        {unit && (
          <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-(--fr-text-muted)">
            {unit}
          </span>
        )}
      </div>
    </PropertyRow>
  );
}

function TextProp({
  label,
  name,
  fallback = "",
  placeholder,
  multiline,
  validate,
}: {
  label: string;
  name: string;
  fallback?: string;
  placeholder?: string;
  multiline?: boolean;
  validate?: (value: string) => string | null;
}) {
  const id = useId();
  const [value, setValue] = useProp<string>(name, fallback);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  function commit(text: string) {
    const problem = validate?.(text) ?? null;
    setError(problem);
    if (!problem) setValue(text);
  }
  const Control = multiline ? Textarea : Input;
  return (
    <>
      <PropertyRow label={label} htmlFor={id}>
        <Control
          id={id}
          value={draft}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !multiline)
              commit(event.currentTarget.value);
          }}
        />
      </PropertyRow>
      {error && <p className="pb-1.25 pl-2.5 text-destructive">{error}</p>}
    </>
  );
}

const hex = /^#[0-9a-f]{6}$/i;
function ColorProp({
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

function AlignProp({
  name,
  fallback,
  inherit,
}: {
  name: string;
  fallback: string;
  inherit?: boolean;
}) {
  const [value, setValue] = useProp<string>(name, fallback);
  return (
    <PropertyRow label="Align">
      <Segmented
        type="single"
        aria-label="Align"
        value={value}
        onValueChange={(next) => next && setValue(next)}
      >
        {inherit && (
          <SegmentedItem
            value="inherit"
            aria-label="Auto"
            className="text-[11px]"
          >
            Auto
          </SegmentedItem>
        )}
        <SegmentedItem value="start" aria-label="Left">
          <AlignLeft />
        </SegmentedItem>
        <SegmentedItem value="center" aria-label="Centre">
          <AlignCenter />
        </SegmentedItem>
        <SegmentedItem value="end" aria-label="Right">
          <AlignRight />
        </SegmentedItem>
      </Segmented>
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

const linkCheck = (value: string) =>
  value === "" || /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(value)
    ? null
    : "Start with https://, /, mailto: or #";

export function PageSettingsPanel() {
  return (
    <PanelSection title="Page">
      <ColorProp label="Fill" name="background" fallback="#ffffff" />
      <ColorProp label="Text" name="color" fallback="#0b2427" />
      <ChoiceProp
        label="Header"
        name="nav"
        fallback="light"
        options={[
          ["light", "On white"],
          ["transparent", "Over the hero"],
        ]}
      />
    </PanelSection>
  );
}

export function SectionSettings() {
  return (
    <>
      <PanelSection title="Layout">
        <NumberProp
          label="Width"
          name="maxWidth"
          fallback={960}
          min={200}
          max={2400}
          unit="px"
        />
        <NumberProp label="Gap" name="gap" fallback={20} max={400} />
        <AlignProp name="align" fallback="center" />
      </PanelSection>
      <PanelSection title="Padding">
        <NumberProp label="Vertical" name="paddingY" fallback={80} max={800} />
        <NumberProp
          label="Horizontal"
          name="paddingX"
          fallback={24}
          max={400}
        />
      </PanelSection>
      <PanelSection title="Fill">
        <ColorProp label="Fill" name="background" fallback="transparent" />
      </PanelSection>
    </>
  );
}

export function StackSettings() {
  const [direction, setDirection] = useProp<string>("direction", "row");
  return (
    <>
      <PanelSection title="Layout">
        <PropertyRow label="Direction">
          <Segmented
            type="single"
            aria-label="Direction"
            value={direction}
            onValueChange={(next) => next && setDirection(next)}
          >
            <SegmentedItem value="row">Row</SegmentedItem>
            <SegmentedItem value="column">Column</SegmentedItem>
          </Segmented>
        </PropertyRow>
        <ChoiceProp
          label="Distribute"
          name="justify"
          fallback="start"
          options={[
            ["start", "Start"],
            ["center", "Center"],
            ["end", "End"],
            ["between", "Space between"],
          ]}
        />
        <ChoiceProp
          label="Align"
          name="align"
          fallback="center"
          options={[
            ["start", "Start"],
            ["center", "Center"],
            ["end", "End"],
          ]}
        />
        <NumberProp label="Gap" name="gap" fallback={16} max={400} />
        <NumberProp label="Padding" name="padding" fallback={0} max={400} />
      </PanelSection>
      <PanelSection title="Styles">
        <ColorProp label="Fill" name="background" fallback="transparent" />
        <NumberProp label="Radius" name="radius" fallback={0} max={200} />
      </PanelSection>
    </>
  );
}

export function HeadingSettings() {
  return (
    <PanelSection title="Text">
      <TextProp label="Content" name="text" multiline />
      <ChoiceProp
        label="Tag"
        name="level"
        fallback={2}
        options={[
          ["1", "Heading 1"],
          ["2", "Heading 2"],
          ["3", "Heading 3"],
        ]}
      />
      <NumberProp
        label="Size"
        name="size"
        fallback={40}
        min={8}
        max={200}
        unit="px"
      />
      <ChoiceProp
        label="Weight"
        name="weight"
        fallback={650}
        options={[
          ["400", "Regular"],
          ["500", "Medium"],
          ["650", "Semibold"],
          ["800", "Bold"],
        ]}
      />
      <ColorProp label="Color" name="color" fallback="inherit" allowInherit />
      <AlignProp name="align" fallback="inherit" inherit />
    </PanelSection>
  );
}

export function TextSettings() {
  return (
    <PanelSection title="Text">
      <TextProp label="Content" name="text" multiline />
      <NumberProp
        label="Size"
        name="size"
        fallback={18}
        min={8}
        max={120}
        unit="px"
      />
      <NumberProp
        label="Max width"
        name="maxWidth"
        fallback={640}
        min={100}
        max={2400}
        unit="px"
      />
      <ColorProp label="Color" name="color" fallback="inherit" allowInherit />
      <AlignProp name="align" fallback="inherit" inherit />
    </PanelSection>
  );
}

export function ButtonSettings() {
  const [variant, setVariant] = useProp<string>("variant", "primary");
  return (
    <>
      <PanelSection title="Button">
        <TextProp label="Label" name="label" />
        <TextProp
          label="Link"
          name="href"
          placeholder="/sign-up"
          validate={linkCheck}
        />
        <PropertyRow label="Style">
          <Segmented
            type="single"
            aria-label="Style"
            value={variant}
            onValueChange={(next) => next && setVariant(next)}
          >
            <SegmentedItem value="primary">Solid</SegmentedItem>
            <SegmentedItem value="secondary">Outline</SegmentedItem>
          </Segmented>
        </PropertyRow>
      </PanelSection>
      {variant === "primary" && (
        <PanelSection title="Colors">
          <ColorProp label="Fill" name="background" fallback="#0099ff" />
          <ColorProp label="Text" name="color" fallback="#ffffff" />
        </PanelSection>
      )}
    </>
  );
}

export function ImageSettings() {
  return (
    <>
      <PanelSection title="Image">
        <TextProp
          label="Address"
          name="src"
          placeholder="https://…"
          validate={(value) =>
            value === "" || /^(https?:\/\/|\/(?!\/))/i.test(value)
              ? null
              : "Use an https:// or / address"
          }
        />
        <TextProp label="Alt text" name="alt" placeholder="What it shows" />
      </PanelSection>
      <PanelSection title="Layout">
        <NumberProp
          label="Width"
          name="width"
          fallback={100}
          min={5}
          max={100}
          unit="%"
        />
        <ChoiceProp
          label="Ratio"
          name="ratio"
          fallback="16 / 9"
          options={[
            ["16 / 9", "16:9"],
            ["4 / 3", "4:3"],
            ["1 / 1", "1:1"],
            ["3 / 4", "3:4"],
            ["21 / 9", "21:9"],
          ]}
        />
        <NumberProp label="Radius" name="radius" fallback={12} max={200} />
      </PanelSection>
    </>
  );
}

export function SpacerSettings() {
  return (
    <PanelSection title="Spacer">
      <NumberProp
        label="Height"
        name="height"
        fallback={40}
        max={800}
        unit="px"
      />
    </PanelSection>
  );
}

export function DividerSettings() {
  return (
    <PanelSection title="Divider">
      <ColorProp label="Color" name="color" fallback="#e5e5e5" />
    </PanelSection>
  );
}
