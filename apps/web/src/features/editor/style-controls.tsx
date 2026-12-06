/*
 * The Style panel's controls for sizes and spacing (PRD 130): a value field
 * that steps and scrubs, a slider beside it, padding and margin as one value
 * or four sides, a radius as one or four corners, and width and height with
 * a mode. Each writes the style keys the layer already has, where the panel
 * is editing, and shows the pixels the canvas measures for what isn't set.
 */
import { useNode } from "@craftjs/core";
import {
  breakpoints,
  effectiveStyle,
  type StyleKey,
  type StyleValue,
} from "@repo/contracts";
import {
  cn,
  Input,
  PropertyRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
} from "@repo/ui";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceBetween,
  type LucideIcon,
  Scan,
  Square,
  StretchHorizontal,
  StretchVertical,
} from "lucide-react";
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  type BoxKind,
  type ContainerValue,
  cornerNames,
  families,
  isContainer,
  readBox,
  readCorners,
  type Side,
  setAll,
  setContainer,
  setSide,
  sideNames,
  writeCorners,
} from "./box-sides";
import { Measures, useMeasured } from "./measure";
import { Override, parseValue, useStyles } from "./style-fields";

export type Preset = readonly [value: string, label: string];
type Range = { min?: number; max?: number; step?: number };

const round = (value: number) => Math.round(value * 1000) / 1000;
const within = (value: number, { min, max }: Range) =>
  Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? -1e6, value));

/**
 * A style value as a field: a number or anything CSS takes. A preset shows
 * its name until the field is edited, the placeholder says what the layer
 * has without one, and the arrow keys step a number (Shift for ten).
 */
export function ValueInput({
  id,
  label,
  value,
  onCommit,
  placeholder,
  names,
  range = {},
  check,
  required = false,
  className,
  disabled,
}: {
  id?: string;
  label: string;
  value: StyleValue | undefined;
  onCommit: (next: StyleValue | undefined) => void;
  /** Emptied, the field goes back to its value instead of unsetting it. */
  required?: boolean;
  placeholder?: string;
  names?: readonly Preset[];
  range?: Range;
  /** False for a value that can't be saved. */
  check?: (next: StyleValue) => boolean;
  className?: string;
  disabled?: boolean;
}) {
  const shown = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  // What Enter already sent, so the blur after it doesn't send it again.
  const sent = useRef<string | null>(null);
  useEffect(() => setDraft(shown), [shown]);
  function commit(text: string) {
    if (text === sent.current) return;
    sent.current = text;
    let next = parseValue(text);
    if (next === undefined && required) {
      setDraft(shown);
      return;
    }
    if (typeof next === "number") next = round(within(next, range));
    if (next !== undefined && check && !check(next)) {
      setError(true);
      return;
    }
    setError(false);
    if (String(next ?? "") !== shown) onCommit(next);
    else setDraft(shown);
  }
  const preset = names?.find(([option]) => option === shown);
  return (
    <Input
      id={id}
      aria-label={label}
      disabled={disabled}
      value={preset && !editing ? preset[1] : draft}
      placeholder={placeholder}
      aria-invalid={error || undefined}
      onFocus={() => {
        sent.current = null;
        setDraft(shown);
        setEditing(true);
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => {
        setEditing(false);
        commit(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(event.currentTarget.value);
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        const base = Number(draft.trim() === "" ? placeholder : draft);
        if (!Number.isFinite(base)) return;
        event.preventDefault();
        const step = (range.step ?? 1) * (event.shiftKey ? 10 : 1);
        commit(String(base + (event.key === "ArrowUp" ? step : -step)));
      }}
      className={cn("min-w-0 flex-1 tabular-nums", className)}
    />
  );
}

/**
 * A label that changes its number when dragged sideways, a pixel a step,
 * as in Framer and Figma. `from` is the number it starts at, or null when
 * the value isn't one (a token keeps its name).
 */
export function Scrub({
  from,
  range = {},
  onChange,
  children,
}: {
  from: () => number | null;
  range?: Range;
  onChange: (next: number) => void;
  children: ReactNode;
}) {
  const start = useRef<{
    x: number;
    value: number;
    last: number;
    moved: boolean;
  } | null>(null);
  const end = (event: PointerEvent<HTMLSpanElement>) => {
    if (!start.current) return;
    start.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <span
      data-scrub
      className="cursor-ew-resize touch-none select-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const value = from();
        if (value === null) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, value, last: value, moved: false };
      }}
      onPointerMove={(event) => {
        const at = start.current;
        if (!at) return;
        const moved = Math.round(event.clientX - at.x);
        // A click that wobbles a pixel isn't a drag.
        if (!at.moved && Math.abs(moved) < 3) return;
        at.moved = true;
        const next = round(within(at.value + moved * (range.step ?? 1), range));
        if (next === at.last) return;
        at.last = next;
        onChange(next);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
    </span>
  );
}

/** The number a scrub starts from: the value, else what's measured. */
export function scrubFrom(
  value: StyleValue | undefined,
  measured: string | undefined,
): number | null {
  if (typeof value === "number") return value;
  if (value === undefined || value === "") {
    const number = Math.round(Number(measured));
    return Number.isFinite(number) ? number : 0;
  }
  return null;
}

/** A thin slider beside a field, for a value with a useful range. */
export function Slider({
  label,
  value,
  range,
  onChange,
}: {
  label: string;
  value: number;
  range: Required<Range>;
  onChange: (next: number) => void;
}) {
  return (
    <input
      type="range"
      aria-label={`${label} slider`}
      min={range.min}
      max={range.max}
      step={range.step}
      value={within(value, range)}
      onChange={(event) => onChange(Number(event.target.value))}
      className="h-4 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground [&::-moz-range-track]:h-0.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-border [&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-border [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground"
    />
  );
}

/** The presets menu at the end of a field: a chevron that sets the value. */
export function PresetMenu({
  label,
  presets,
  onPick,
}: {
  label: string;
  presets: readonly Preset[];
  onPick: (value: StyleValue | undefined) => void;
}) {
  return (
    <Select value="" onValueChange={(next) => onPick(parseValue(next))}>
      <SelectTrigger
        aria-label={`${label} presets`}
        className="w-6 shrink-0 justify-center px-0 [&>span]:hidden"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {presets.map(([option, text]) => (
          <SelectItem key={option} value={option}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The button in a row that switches one value for four, and back. */
function EachToggle({
  on,
  label,
  Icon,
  onToggle,
}: {
  on: boolean;
  label: string;
  Icon: LucideIcon;
  onToggle: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={on}
        onClick={onToggle}
        className={cn(
          "flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-button text-muted-foreground hover:text-foreground",
          on && "bg-tint/15 text-tint hover:text-tint",
        )}
      >
        <Icon className="size-3.5" />
      </button>
    </Tooltip>
  );
}

/** Four small fields in a line, each with what it is underneath. */
function Quad({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 gap-1.25 pt-0.5 pb-1.25 pl-2.5">
      {children}
    </div>
  );
}
function QuadField({
  caption,
  children,
}: {
  caption: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-0.5">
      {children}
      <span aria-hidden className="text-[10px] text-muted-foreground uppercase">
        {caption}
      </span>
    </div>
  );
}

const sideCaption: Record<Side, string> = {
  top: "T",
  right: "R",
  bottom: "B",
  left: "L",
};
const containerNames: Record<ContainerValue, string> = {
  wrap: "Site container",
  gutter: "Gutter",
};

/**
 * Padding or margin: one value, or each side. Switching rewrites this
 * breakpoint's keys into one shape, so the two never disagree, and the
 * canvas shades the space while the rows are pointed at.
 */
export function SidesRow({
  kind,
  label,
  presets,
  container = false,
  check,
}: {
  kind: BoxKind;
  label: string;
  presets?: readonly Preset[];
  /** Offer the site container and gutter for the left and right. */
  container?: boolean;
  check?: (next: StyleValue) => boolean;
}) {
  const id = useId();
  const style = useStyles();
  const { dom, node } = useNode((state) => ({
    dom: state.dom,
    node: state.id,
  }));
  const box = readBox(style.styles, style.breakpoint, kind);
  const [open, setOpen] = useState(box.split);
  // A new selection shows the shape its own values have.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on a new layer
  useEffect(() => setOpen(box.split), [node]);
  const each = open || box.split;
  const family = families[kind];
  const measured = useMeasured(
    dom,
    sideNames.map((side) => family.side[side]),
  );
  const overridden =
    style.breakpoint !== "desktop" && sideNames.some((side) => box.own[side]);
  const all = isContainer(box.sides.top) ? undefined : box.sides.top;
  // What going back to one value keeps: the top, else the first side set.
  const one =
    all ??
    sideNames
      .map((side) => box.sides[side])
      .find((value) => value !== undefined && !isContainer(value));
  // The container the next wider breakpoint gives the left and right.
  const above = breakpoints[breakpoints.indexOf(style.breakpoint) - 1];
  const wider = above
    ? readBox(style.styles, above, kind).container
    : undefined;
  const put = (next: StyleValue | undefined) =>
    style.edit((map) => setAll(map, kind, next, box.container));
  const lower = label.toLowerCase();
  return (
    <Measures kind={kind}>
      <PropertyRow
        label={
          <span className="flex items-center gap-1.5">
            <Scrub
              from={() =>
                each ? null : scrubFrom(all, measured[family.side.top])
              }
              range={kind === "padding" ? { min: 0 } : {}}
              onChange={put}
            >
              {label}
            </Scrub>
            <Override
              on={overridden}
              label={label}
              onReset={() =>
                style.edit((map) => {
                  for (const key of [
                    family.all,
                    family.block,
                    family.inline,
                    ...sideNames.map((side) => family.side[side]),
                  ])
                    delete map[key];
                })
              }
            />
          </span>
        }
        htmlFor={each ? undefined : id}
      >
        <div className="flex w-full min-w-0 gap-1">
          {each ? (
            <span className="flex h-7.5 min-w-0 flex-1 items-center truncate px-[7px] text-muted-foreground">
              Each side
            </span>
          ) : (
            <ValueInput
              id={id}
              label={label}
              value={all}
              names={presets}
              range={kind === "padding" ? { min: 0 } : {}}
              check={check}
              placeholder={measured[family.side.top] ?? "0"}
              onCommit={put}
            />
          )}
          {presets && !each && (
            <PresetMenu label={label} presets={presets} onPick={put} />
          )}
          <EachToggle
            on={each}
            label={
              each ? `One ${lower} for every side` : `${label} for each side`
            }
            Icon={each ? Scan : Square}
            onToggle={() => {
              // Opening only shows the sides: the first one edited rewrites
              // the value. Closing makes them one value again.
              if (each && box.split) put(one);
              setOpen(!each);
            }}
          />
        </div>
      </PropertyRow>
      {each && (
        <Quad>
          {sideNames.map((side) => {
            const value = box.sides[side];
            const held =
              box.container !== undefined &&
              (side === "left" || side === "right");
            return (
              <QuadField key={side} caption={sideCaption[side]}>
                <ValueInput
                  label={`${label} ${side}`}
                  value={held ? undefined : value}
                  names={presets}
                  range={kind === "padding" ? { min: 0 } : {}}
                  check={check}
                  disabled={held}
                  placeholder={measured[family.side[side]] ?? "0"}
                  onCommit={(next) =>
                    style.edit((map) => setSide(map, kind, side, next))
                  }
                  className="w-full flex-none px-1 text-center"
                />
              </QuadField>
            );
          })}
        </Quad>
      )}
      {container && (
        <PropertyRow label="Container">
          <Select
            value={box.container ?? "none"}
            onValueChange={(next) =>
              style.edit((map) =>
                setContainer(map, isContainer(next) ? next : undefined, wider),
              )
            }
          >
            <SelectTrigger aria-label="Container" className="min-w-0 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {(["gutter", "wrap"] as const).map((value) => (
                <SelectItem key={value} value={value}>
                  {containerNames[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
      )}
    </Measures>
  );
}

const cornerCaption = ["TL", "TR", "BR", "BL"] as const;

/** A radius: one value, or each corner (four values in `borderRadius`). */
export function CornersRow({
  label = "Radius",
  presets,
  placeholder = "0",
  check,
}: {
  label?: string;
  presets?: readonly Preset[];
  placeholder?: string;
  check?: (next: StyleValue) => boolean;
}) {
  const id = useId();
  const style = useStyles();
  const { node } = useNode((state) => ({ node: state.id }));
  const { value, inherited, overridden } = style.read("borderRadius");
  const corners = readCorners(value);
  const split = corners !== null && new Set(corners.map(String)).size > 1;
  const [open, setOpen] = useState(split);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on a new layer
  useEffect(() => setOpen(split), [node]);
  const each = corners !== null && (open || split);
  const set = (next: StyleValue | undefined) => style.set("borderRadius", next);
  return (
    <>
      <PropertyRow
        label={
          <span
            data-style-key="borderRadius"
            className="flex items-center gap-1.5"
          >
            <Scrub
              from={() => (each ? null : scrubFrom(value, "0"))}
              range={{ min: 0 }}
              onChange={set}
            >
              {label}
            </Scrub>
            <Override
              on={overridden}
              label={label}
              onReset={() => set(undefined)}
            />
          </span>
        }
        htmlFor={each ? undefined : id}
      >
        <div className="flex w-full min-w-0 gap-1">
          {each ? (
            <span className="flex h-7.5 min-w-0 flex-1 items-center truncate px-[7px] text-muted-foreground">
              Each corner
            </span>
          ) : (
            <ValueInput
              id={id}
              label={label}
              value={value}
              names={presets}
              range={{ min: 0 }}
              check={check}
              placeholder={
                inherited === undefined ? placeholder : String(inherited)
              }
              onCommit={set}
            />
          )}
          {presets && !each && (
            <PresetMenu label={label} presets={presets} onPick={set} />
          )}
          {corners && (
            <EachToggle
              on={each}
              label={
                each ? "One radius for every corner" : "Radius for each corner"
              }
              Icon={each ? Scan : Square}
              onToggle={() => {
                if (each && split) set(corners[0]);
                setOpen(!each);
              }}
            />
          )}
        </div>
      </PropertyRow>
      {each && corners && (
        <Quad>
          {corners.map((corner, index) => (
            <QuadField
              key={cornerNames[index]}
              caption={cornerCaption[index] ?? ""}
            >
              <ValueInput
                label={`${label} ${cornerNames[index]}`}
                value={corner}
                range={{ min: 0 }}
                check={check}
                placeholder="0"
                onCommit={(next) => {
                  const after = [...corners];
                  after[index] = next ?? 0;
                  set(writeCorners(after));
                }}
                className="w-full flex-none px-1 text-center"
              />
            </QuadField>
          ))}
        </Quad>
      )}
    </>
  );
}

const sizeModes = ["auto", "fixed", "fill", "fit", "relative"] as const;
type SizeMode = (typeof sizeModes)[number] | "custom";
const sizeModeNames: Record<SizeMode, string> = {
  auto: "Auto",
  fixed: "Fixed",
  fill: "Fill",
  fit: "Fit",
  relative: "Relative",
  custom: "Custom",
};

export function sizeMode(value: StyleValue | undefined): SizeMode {
  if (value === undefined || value === "" || value === "auto") return "auto";
  if (typeof value === "number" || /^-?\d+(\.\d+)?px$/.test(value))
    return "fixed";
  if (value === "100%") return "fill";
  if (value === "fit-content") return "fit";
  if (/^\d+(\.\d+)?(%|vw|vh|svh|dvh)$/.test(value)) return "relative";
  return "custom";
}

/**
 * Width or height: its value and how it's sized (Fixed, Fill its parent,
 * Fit its content, Relative to its parent). Whatever the mode, the field
 * shows the pixels the layer measures on the canvas.
 */
export function SizeRow({
  label,
  property,
  check,
}: {
  label: string;
  property: "width" | "height";
  check?: (next: StyleValue) => boolean;
}) {
  const id = useId();
  const style = useStyles();
  const { dom } = useNode((state) => ({ dom: state.dom }));
  const { value, overridden } = style.read(property);
  const measured = useMeasured(dom, [property]);
  const mode = sizeMode(value);
  const typed = mode === "fixed" || mode === "relative" || mode === "custom";
  const set = (next: StyleValue | undefined) => style.set(property, next);
  // Below desktop, Auto has to undo a wider breakpoint's size.
  const above = breakpoints[breakpoints.indexOf(style.breakpoint) - 1];
  const inherits =
    above !== undefined &&
    effectiveStyle(style.styles, above, property) !== undefined;
  return (
    <PropertyRow
      label={
        <span data-style-key={property} className="flex items-center gap-1.5">
          <Scrub
            from={() =>
              mode === "fixed" || mode === "auto"
                ? scrubFrom(
                    typeof value === "number" ? value : undefined,
                    measured[property],
                  )
                : null
            }
            range={{ min: 0 }}
            onChange={set}
          >
            {label}
          </Scrub>
          <Override
            on={overridden}
            label={label}
            onReset={() => set(undefined)}
          />
        </span>
      }
      htmlFor={id}
    >
      <div className="flex w-full min-w-0 gap-1">
        <ValueInput
          // A new mode starts the field over, whatever was typed in it.
          key={mode}
          id={id}
          label={label}
          value={typed ? value : undefined}
          range={{ min: 0 }}
          check={check}
          placeholder={measured[property] ?? "Auto"}
          onCommit={set}
        />
        <Select
          value={mode}
          onValueChange={(next) => {
            if (next === "auto") set(inherits ? "auto" : undefined);
            else if (next === "fill") set("100%");
            else if (next === "fit") set("fit-content");
            else if (next === "relative") set("50%");
            else if (next === "fixed")
              set(Math.round(Number(measured[property])) || 100);
          }}
        >
          <SelectTrigger
            aria-label={`${label} sizing`}
            className="w-[62px] shrink-0 px-1.5"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[
              ...sizeModes,
              ...(mode === "custom" ? (["custom"] as const) : []),
            ].map((option) => (
              <SelectItem
                key={option}
                value={option}
                disabled={option === "custom"}
              >
                {sizeModeNames[option]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </PropertyRow>
  );
}

export type Unit = { unit: string; name: string; step?: number };

/**
 * A size as a number and its unit, as Framer shows type sizes. `plain` is
 * the unit a bare number has in the layer's styles (pixels for a length,
 * none for a line height); other units are saved with their suffix.
 */
export function readUnit(
  value: StyleValue | undefined,
  plain: string,
): { number: number | undefined; unit: string } | null {
  if (value === undefined || value === "")
    return { number: undefined, unit: plain };
  if (typeof value === "number") return { number: value, unit: plain };
  const match = /^(-?\d+(?:\.\d+)?)(px|rem|em|%)?$/.exec(value.trim());
  if (!match) return null;
  return { number: Number(match[1]), unit: match[2] ?? plain };
}
export function writeUnit(
  number: number | undefined,
  unit: string,
  plain: string,
): StyleValue | undefined {
  if (number === undefined) return undefined;
  return unit === plain ? number : `${number}${unit}`;
}

/**
 * A number with a unit beside it. A value that isn't a number and a unit
 * (a token, a calc) keeps a plain field.
 */
export function UnitRow({
  label,
  property,
  units,
  plain,
  presets,
  measured,
  range = {},
  check,
}: {
  label: string;
  property: StyleKey;
  units: readonly Unit[];
  /** The unit a bare number means for this property. */
  plain: string;
  presets?: readonly Preset[];
  /** The computed pixels, shown while unset and in pixels. */
  measured?: string;
  range?: Range;
  check?: (next: StyleValue) => boolean;
}) {
  const id = useId();
  const style = useStyles();
  const { value, inherited } = style.read(property);
  const read = readUnit(value, plain);
  // A unit this row doesn't offer is left as typed, like any other value.
  const parsed =
    read && units.some(({ unit }) => unit === read.unit) ? read : null;
  // A unit picked before there's a number waits here for one.
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    if (value !== undefined) setPending(null);
  }, [value]);
  const unit =
    parsed && parsed.number === undefined
      ? (pending ?? parsed.unit)
      : (parsed?.unit ?? plain);
  const set = (next: StyleValue | undefined) => style.set(property, next);
  const inPixels = unit === "px";
  // The plain unit keeps the row's own limits; another counts differently
  // (0.875rem is a size), so it has only its step.
  const step =
    units.find((each) => each.unit === unit)?.step ??
    (unit === "rem" || unit === "em" ? 0.1 : (range.step ?? 1));
  const limits: Range =
    unit === plain
      ? { ...range, step }
      : { min: range.min === 0 ? 0 : undefined, step };
  const scrubs = parsed !== null && (parsed.number !== undefined || inPixels);
  return (
    <PropertyRow
      label={
        <RowLabel
          label={label}
          property={property}
          measured={inPixels ? measured : undefined}
          range={scrubs && unit === plain ? limits : undefined}
        />
      }
      htmlFor={id}
    >
      <div className="flex w-full min-w-0 gap-1">
        <ValueInput
          id={id}
          label={label}
          value={parsed ? parsed.number : value}
          names={presets}
          range={limits}
          check={check}
          placeholder={
            inherited !== undefined
              ? String(inherited)
              : inPixels
                ? (measured ?? "Preset")
                : "Preset"
          }
          onCommit={(next) =>
            set(
              parsed && typeof next === "number"
                ? writeUnit(next, unit, plain)
                : next,
            )
          }
        />
        {parsed && (
          <Select
            value={unit}
            onValueChange={(next) => {
              // The number stays; only what it counts in changes.
              if (parsed.number === undefined) setPending(next);
              else set(writeUnit(parsed.number, next, plain));
            }}
          >
            <SelectTrigger
              aria-label={`${label} unit`}
              className="w-[52px] shrink-0 px-1.5"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {units.map((each) => (
                <SelectItem key={each.unit} value={each.unit}>
                  {each.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {presets && <PresetMenu label={label} presets={presets} onPick={set} />}
      </div>
    </PropertyRow>
  );
}

type Option = [value: string, label: ReactNode, name: string];
const icon = (Icon: LucideIcon) => <Icon className="size-3.5" />;

/** Align's choices as icons that turn with the stack's direction. */
export function alignOptions(row: boolean): Option[] {
  return row
    ? [
        ["flex-start", icon(AlignStartHorizontal), "Top"],
        ["center", icon(AlignCenterHorizontal), "Middle"],
        ["flex-end", icon(AlignEndHorizontal), "Bottom"],
        ["stretch", icon(StretchVertical), "Stretch"],
      ]
    : [
        ["flex-start", icon(AlignStartVertical), "Left"],
        ["center", icon(AlignCenterVertical), "Centre"],
        ["flex-end", icon(AlignEndVertical), "Right"],
        ["stretch", icon(StretchHorizontal), "Stretch"],
      ];
}

/** Distribute's choices, along the direction the stack runs. */
export function distributeOptions(row: boolean): Option[] {
  return row
    ? [
        ["flex-start", icon(AlignHorizontalJustifyStart), "Start"],
        ["center", icon(AlignHorizontalJustifyCenter), "Centre"],
        ["flex-end", icon(AlignHorizontalJustifyEnd), "End"],
        ["space-between", icon(AlignHorizontalSpaceBetween), "Space between"],
      ]
    : [
        ["flex-start", icon(AlignVerticalJustifyStart), "Start"],
        ["center", icon(AlignVerticalJustifyCenter), "Centre"],
        ["flex-end", icon(AlignVerticalJustifyEnd), "End"],
        ["space-between", icon(AlignVerticalSpaceBetween), "Space between"],
      ];
}

/** A key's row label that scrubs, with its override dot. */
export function RowLabel({
  label,
  property,
  measured,
  range,
}: {
  label: string;
  property: StyleKey;
  measured?: string;
  range?: Range;
}) {
  const style = useStyles();
  const { value, overridden } = style.read(property);
  return (
    <span data-style-key={property} className="flex items-center gap-1.5">
      {range ? (
        <Scrub
          from={() => scrubFrom(value, measured)}
          range={range}
          onChange={(next) => style.set(property, next)}
        >
          {label}
        </Scrub>
      ) : (
        label
      )}
      <Override
        on={overridden}
        label={label}
        onReset={() => style.set(property, undefined)}
      />
    </span>
  );
}
