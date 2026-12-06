/*
 * The Style panel for layout primitives (PRD 23). Every style control edits
 * the breakpoint the editor is showing: desktop sets the base, tablet and
 * phone override it, as in Framer. An overridden value shows a blue dot that
 * resets it. Site tokens (colours, the type scale, the gutter, the section
 * rhythm) are presets; any other value can be typed. Hover and Pressed
 * (PRD 79) edit a state at every size instead, over what Default shows.
 */
import { useEditor, useNode } from "@craftjs/core";
import {
  breakpointMax,
  colorRef,
  embedErrors,
  embedLimits,
  embedRatios,
  type ItemContainerName,
  isItemContainer,
  isSafeStyleValue,
  itemNames,
  linkStyleIdPattern,
  mapInput,
  motionTypes,
  primitiveTags,
  type StyleKey,
  type StyleValue,
  scrollLimits,
  stateStyleKeys,
  styleStates,
  textStyleNames,
  typePresets,
  videoInput,
  videoOwnRatio,
} from "@repo/contracts";
import {
  Button,
  cn,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Switch,
} from "@repo/ui";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  TextAlignJustify,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useMemo,
} from "react";
import { type Field, Fields } from "../site/kit/fields";
import {
  type Swatch,
  siteColorAliases,
  sitePalette,
} from "../site/kit/palette";
import { iconNames } from "../site/primitives";
import { useSiteStyles } from "../site-styles/sheet";
import {
  Note,
  NumberInput,
  ScrollSection,
  TransitionSection,
  useLayerStyles,
} from "./effects-panel";
import { ItemsSection } from "./items";
import { Measures, useMeasured } from "./measure";
import { Pick } from "./overlay-fields";
import { ColorProp } from "./settings";
import {
  alignOptions,
  CornersRow,
  distributeOptions,
  type Preset,
  PresetMenu,
  RowLabel,
  SidesRow,
  SizeRow,
  Slider,
  ValueInput,
} from "./style-controls";
import {
  BreakpointContext,
  breakpointLabel,
  Override,
  parseValue,
  stateLabel,
  useStyles,
} from "./style-fields";
import { type EditState, useStyleState } from "./style-state";

export { BreakpointContext, parseValue };

/**
 * Colours a canvas adds to the site's (a form's screen offers the form's
 * own, which follow its light or dark tone).
 */
export const PaletteContext = createContext<readonly Swatch[]>([]);

const none =
  "repeating-conic-gradient(#999 0 25%, transparent 0 50%) 0 0 / 8px 8px";

/**
 * A colour as the layer shows it: a token (var(--fm-ink)) resolves where
 * the layer sits, so a form's colours follow its tone. `inside` reads it
 * inside the layer (an instance's main, PRD 78).
 */
export function ColorSwatch({
  value,
  inside,
}: {
  value: string;
  inside?: boolean;
}) {
  const { dom } = useNode((node) => ({ dom: node.dom }));
  const token = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1];
  const at = inside ? (dom?.firstElementChild ?? dom) : dom;
  const color = token
    ? at
      ? getComputedStyle(at).getPropertyValue(token).trim()
      : ""
    : value.trim();
  const empty = !color || color === "transparent" || color === "inherit";
  return (
    <span
      aria-hidden="true"
      className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-1.25 size-5 rounded-sm"
      style={{
        background: empty ? none : color,
        boxShadow: "inset 0 0 0 1px #8888884d",
      }}
    />
  );
}

/**
 * The colours the menus offer: the site's colour styles once they load
 * (PRD 77, part B), by the names they were given, else the template's.
 */
export function useSitePalette(): readonly Swatch[] {
  const styles = useSiteStyles();
  return useMemo(
    () =>
      styles
        ? [
            ...styles.colors.map(
              (color) => [colorRef(color.id), color.name] as const,
            ),
            ["#ffffff", "White"],
            ["transparent", "None"],
          ]
        : sitePalette,
    [styles],
  );
}

/** The text styles a Text or Heading may take: the site's, else the template's. */
function useTextStyleOptions(): [string, string][] {
  const styles = useSiteStyles();
  return useMemo(
    () =>
      styles
        ? styles.text.map((style) => [style.id, style.name])
        : typePresets.map((preset) => [preset, textStyleNames[preset]]),
    [styles],
  );
}

/**
 * One CSS property: a typed value, optional presets, and the override dot.
 * A number steps with the arrow keys and scrubs from its label; `measured`
 * names the computed property whose pixels show while it's unset, and
 * `slider` puts one beside the field.
 */
function StyleRow({
  label,
  property,
  presets: given,
  color = false,
  placeholder,
  measured,
  range,
  slider,
}: {
  label: string;
  property: StyleKey;
  presets?: readonly Preset[];
  /** A colour: the palette, names for tokens, and a swatch. */
  color?: boolean;
  placeholder?: string;
  /** The computed CSS property to show in pixels while unset. */
  measured?: string;
  /** A number's limits and step: the row then scrubs and steps. */
  range?: { min?: number; max?: number; step?: number };
  /** A slider beside the field, over this range (the field may go past it). */
  slider?: { min: number; max: number; step: number };
}) {
  const id = useId();
  const style = useStyles();
  const { dom } = useNode((node) => ({ dom: node.dom }));
  const extra = useContext(PaletteContext);
  const palette = useSitePalette();
  const presets = color ? [...extra, ...palette] : given;
  // Names the field shows: the presets, and older names for the same colours.
  const named = color ? [...extra, ...palette, ...siteColorAliases] : given;
  const { value, inherited } = style.read(property);
  const shown = value === undefined ? "" : String(value);
  const pixels = useMeasured(dom, measured ? [measured] : noKeys)[
    measured ?? ""
  ];
  // In a state, an unset value shows what it inherits.
  const inheritedText =
    inherited === undefined
      ? undefined
      : (named?.find(([option]) => option === String(inherited))?.[1] ??
        String(inherited));
  const number =
    typeof value === "number" ? value : Number(pixels ?? placeholder ?? 0) || 0;
  return (
    <PropertyRow
      label={
        <RowLabel
          label={label}
          property={property}
          measured={pixels}
          range={range}
        />
      }
      htmlFor={id}
    >
      <div className="relative flex w-full min-w-0 items-center gap-1">
        {color && (
          <ColorSwatch
            value={shown || (inherited === undefined ? "" : String(inherited))}
          />
        )}
        <ValueInput
          id={id}
          label={label}
          value={value}
          names={named}
          range={range}
          check={isSafeStyleValue}
          placeholder={inheritedText ?? pixels ?? placeholder ?? "Auto"}
          onCommit={(next) => style.set(property, next)}
          className={cn(color && "pl-7.5", slider && "w-12 flex-none px-1.5")}
        />
        {slider && (
          <Slider
            label={label}
            value={number}
            range={slider}
            onChange={(next) => style.set(property, next)}
          />
        )}
        {presets && (
          <PresetMenu
            label={label}
            presets={presets}
            onPick={(next) => style.set(property, next)}
          />
        )}
      </div>
    </PropertyRow>
  );
}
const noKeys: readonly string[] = [];

/** A property with a few named values, as a segmented control. */
function SegmentRow({
  label,
  property,
  options,
}: {
  label: string;
  property: StyleKey;
  options: [value: string, label: ReactNode, name: string][];
}) {
  const style = useStyles();
  const { value, overridden } = style.read(property);
  return (
    <PropertyRow
      label={
        <span className="flex items-center gap-1.5">
          {label}
          <Override
            on={overridden}
            label={label}
            onReset={() => style.set(property, undefined)}
          />
        </span>
      }
    >
      <Segmented
        type="single"
        aria-label={label}
        value={value === undefined ? "" : String(value)}
        onValueChange={(next) => style.set(property, next || undefined)}
      >
        {options.map(([option, text, name]) => (
          <SegmentedItem
            key={option}
            value={option}
            aria-label={name}
            className="text-[11px]"
          >
            {text}
          </SegmentedItem>
        ))}
      </Segmented>
    </PropertyRow>
  );
}

// The reference's size steps, then its rhythm, which changes per tier.
const spaces: Preset[] = [
  ...[0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80].map(
    (n) => [String(n), `${n}`] as Preset,
  ),
  ["var(--title-gap)", "Title gap (50)"],
  ["var(--global-gap)", "Global gap (80)"],
  ["var(--section-gap)", "Section gap (100)"],
];
// The type scale's sizes at the base tier (heading 1 is 100, 130 from 1440):
// the Style presets on Text and Heading follow every tier.
const fontSizes: Preset[] = [
  12, 14, 16, 18, 22, 26, 32, 40, 50, 60, 80, 100, 130,
].map((n) => [String(n), `${n}`]);
/** Shown at all, in the editor too (Craft's own hidden flag). */
function VisibleRow() {
  const { hidden, actions } = useNode((node) => ({ hidden: node.data.hidden }));
  return (
    <PropertyRow label="Visible">
      <Switch
        aria-label="Visible"
        checked={!hidden}
        onCheckedChange={(on) => actions.setHidden(!on)}
      />
    </PropertyRow>
  );
}

/** Shown on this breakpoint, or hidden from here down. */
function VisibilityRow({ display }: { display: string }) {
  const style = useStyles();
  const { value } = style.read("display");
  const hidden = value === "none";
  return (
    <PropertyRow label={`On ${breakpointLabel[style.breakpoint]}`}>
      <Segmented
        type="single"
        aria-label={`Visible on ${breakpointLabel[style.breakpoint]}`}
        value={hidden ? "hide" : "show"}
        onValueChange={(next) => {
          if (!next) return;
          if (next === "hide") style.set("display", "none");
          // Showing again: drop this breakpoint's "none", or undo an
          // inherited one with the layer's own display.
          else if (style.breakpoint === "desktop")
            style.set("display", undefined);
          else style.set("display", display);
        }}
      >
        <SegmentedItem value="show" className="text-[11px]">
          Show
        </SegmentedItem>
        <SegmentedItem value="hide" className="text-[11px]">
          Hide
        </SegmentedItem>
      </Segmented>
    </PropertyRow>
  );
}

const gapSlider = { min: 0, max: 200, step: 1 };
const opacityRange = { min: 0, max: 1, step: 0.05 };

function LayoutSection({ grid }: { grid: boolean }) {
  const style = useStyles();
  const row = style.read("flexDirection").value === "row";
  const columns = String(style.read("gridTemplateColumns").value ?? "");
  const count = /^repeat\((\d+), minmax\(0, 1fr\)\)$/.exec(columns)?.[1];
  const autoFit = /^repeat\(auto-fit, minmax\((\d+)px, 1fr\)\)$/.exec(
    columns,
  )?.[1];
  return (
    <PanelSection title="Layout">
      {grid ? (
        <>
          <PropertyRow label="Columns">
            <Input
              aria-label="Columns"
              inputMode="numeric"
              defaultValue={count ?? ""}
              key={`c-${columns}`}
              placeholder={count || autoFit ? undefined : "Custom"}
              onBlur={(event) => {
                const n = Number(event.target.value);
                if (Number.isInteger(n) && n > 0 && n <= 12)
                  style.set(
                    "gridTemplateColumns",
                    `repeat(${n}, minmax(0, 1fr))`,
                  );
              }}
            />
          </PropertyRow>
          <PropertyRow label="Auto-fit min">
            <Input
              aria-label="Auto-fit minimum column width"
              inputMode="numeric"
              defaultValue={autoFit ?? ""}
              key={`a-${columns}`}
              placeholder="Off"
              onBlur={(event) => {
                const n = Number(event.target.value);
                if (Number.isInteger(n) && n > 0)
                  style.set(
                    "gridTemplateColumns",
                    `repeat(auto-fit, minmax(${n}px, 1fr))`,
                  );
              }}
            />
          </PropertyRow>
          <StyleRow label="Template" property="gridTemplateColumns" />
          <StyleRow label="Rows" property="gridTemplateRows" />
        </>
      ) : (
        <>
          <SegmentRow
            label="Direction"
            property="flexDirection"
            options={[
              [
                "column",
                <ArrowDown key="c" className="size-3.5" />,
                "Vertical",
              ],
              [
                "row",
                <ArrowRight key="r" className="size-3.5" />,
                "Horizontal",
              ],
            ]}
          />
          <SegmentRow
            label="Wrap"
            property="flexWrap"
            options={[
              ["nowrap", "No", "No wrap"],
              ["wrap", "Yes", "Wrap"],
            ]}
          />
          <SegmentRow
            label="Align"
            property="alignItems"
            options={alignOptions(row)}
          />
          <SegmentRow
            label="Distribute"
            property="justifyContent"
            options={distributeOptions(row)}
          />
        </>
      )}
      <Measures kind="gap">
        <StyleRow
          label="Gap"
          property="gap"
          presets={spaces}
          placeholder="0"
          measured="columnGap"
          range={{ min: 0 }}
          slider={gapSlider}
        />
        {grid && (
          <StyleRow
            label="Row gap"
            property="rowGap"
            presets={spaces}
            measured="rowGap"
            range={{ min: 0 }}
            slider={gapSlider}
          />
        )}
      </Measures>
      <SidesRow
        kind="padding"
        label="Padding"
        presets={spaces}
        container
        check={isSafeStyleValue}
      />
    </PanelSection>
  );
}

function SizeSection() {
  return (
    <PanelSection title="Size and position">
      <SizeRow label="Width" property="width" check={isSafeStyleValue} />
      <SizeRow label="Height" property="height" check={isSafeStyleValue} />
      <StyleRow
        label="Max width"
        property="maxWidth"
        presets={[["none", "None"]]}
        placeholder="None"
        range={{ min: 0 }}
      />
      <StyleRow
        label="Min height"
        property="minHeight"
        placeholder="None"
        range={{ min: 0 }}
      />
      <StyleRow
        label="Grow"
        property="flex"
        presets={[
          ["1", "Fill"],
          ["none", "Fixed"],
        ]}
      />
      <StyleRow
        label="Self align"
        property="alignSelf"
        presets={[
          ["flex-start", "Start"],
          ["center", "Centre"],
          ["flex-end", "End"],
          ["stretch", "Stretch"],
        ]}
      />
      <SidesRow kind="margin" label="Margin" check={isSafeStyleValue} />
      <StyleRow
        label="Position"
        property="position"
        presets={[
          ["relative", "Relative"],
          ["absolute", "Absolute"],
          ["sticky", "Sticky"],
          ["static", "Static"],
        ]}
      />
      <StyleRow label="Inset" property="inset" placeholder="Auto" />
      <StyleRow label="Layer order" property="zIndex" />
    </PanelSection>
  );
}

const radii: Preset[] = [
  ["0", "0"],
  ["2", "2"],
  ["4", "4"],
  ["100", "Pill"],
];
const shadows: Preset[] = [
  ["none", "None"],
  ["0 2px 6px rgb(0 0 0 / 0.08)", "Small"],
  ["0 8px 24px rgb(0 0 0 / 0.12)", "Medium"],
  ["0 18px 48px rgb(0 0 0 / 0.18)", "Large"],
];

function FillSection({ text = true }: { text?: boolean }) {
  return (
    <PanelSection title="Fill and border">
      <StyleRow label="Fill" property="background" color placeholder="None" />
      <StyleRow label="Overlay" property="overlay" color placeholder="None" />
      {text && (
        <StyleRow
          label="Text colour"
          property="color"
          color
          placeholder="Inherit"
        />
      )}
      <CornersRow presets={radii} check={isSafeStyleValue} />
      <StyleRow
        label="Border"
        property="border"
        placeholder="1px solid var(--line)"
      />
      <StyleRow
        label="Shadow"
        property="boxShadow"
        presets={shadows}
        placeholder="None"
      />
      <StyleRow
        label="Opacity"
        property="opacity"
        placeholder="1"
        measured="opacity"
        range={opacityRange}
        slider={opacityRange}
      />
      <StyleRow
        label="Overflow"
        property="overflow"
        presets={[
          // Not `hidden`: that makes the layer a scroll container, which
          // stops the scroll effects of layers inside it.
          ["clip", "Clip"],
          ["visible", "Visible"],
        ]}
      />
    </PanelSection>
  );
}

const scales: Preset[] = [
  ["0.95", "0.95"],
  ["0.98", "0.98"],
  ["1.02", "1.02"],
  ["1.05", "1.05"],
  ["1.1", "1.1"],
];
const moveRange = scrollLimits.x;
/** The rows a state offers (Move, two numbers, has its own). */
const stateRows: Record<
  Exclude<(typeof stateStyleKeys)[number], "translate">,
  {
    label: string;
    presets?: readonly Preset[];
    color?: boolean;
    placeholder: string;
  }
> = {
  background: { label: "Fill", color: true, placeholder: "None" },
  overlay: { label: "Overlay", color: true, placeholder: "None" },
  color: { label: "Text colour", color: true, placeholder: "Inherit" },
  borderColor: {
    label: "Border colour",
    color: true,
    placeholder: "Border's",
  },
  borderRadius: { label: "Radius", presets: radii, placeholder: "0" },
  boxShadow: { label: "Shadow", presets: shadows, placeholder: "None" },
  opacity: { label: "Opacity", placeholder: "1" },
  scale: { label: "Scale", presets: scales, placeholder: "1" },
  rotate: { label: "Rotate (°)", placeholder: "0" },
};

/**
 * A state's offset, "x y" in pixels in the `translate` key, as two numbers;
 * null for any other translate (another unit, or 3D).
 */
function offset(
  value: StyleValue | undefined,
): [x?: number, y?: number] | null {
  if (value === undefined) return [];
  if (typeof value === "number") return [value, 0];
  const match =
    /^(-?\d+(?:\.\d+)?)(?:px)?(?:\s+(-?\d+(?:\.\d+)?)(?:px)?)?$/.exec(
      value.trim(),
    );
  return match ? [Number(match[1]), Number(match[2] ?? 0)] : null;
}

/** Move X and Y in pixels, or the translate as typed when it isn't that. */
function MoveRow() {
  const style = useStyles();
  const { value } = style.read("translate");
  return offset(value) ? (
    <MoveFields />
  ) : (
    <StyleRow label="Move" property="translate" placeholder="0px 0px" />
  );
}

function MoveFields() {
  const id = useId();
  const style = useStyles();
  const { value, inherited, overridden } = style.read("translate");
  const [x, y] = offset(value) ?? [];
  const [inheritedX = 0, inheritedY = 0] = offset(inherited) ?? [];
  function set(axis: "x" | "y", next: number | undefined) {
    const nextX = axis === "x" ? next : x;
    const nextY = axis === "y" ? next : y;
    style.set(
      "translate",
      nextX === undefined && nextY === undefined
        ? undefined
        : `${nextX ?? inheritedX}px ${nextY ?? inheritedY}px`,
    );
  }
  return (
    <PropertyRow
      label={
        <span className="flex items-center gap-1.5">
          Move X, Y
          <Override
            on={overridden}
            label="Move"
            onReset={() => style.set("translate", undefined)}
          />
        </span>
      }
      htmlFor={id}
    >
      <div className="grid w-full grid-cols-2 gap-1">
        <NumberInput
          id={id}
          label="Move X (px)"
          value={x}
          onChange={(next) => set("x", next)}
          range={moveRange}
          placeholder={String(inheritedX)}
        />
        <NumberInput
          label="Move Y (px)"
          value={y}
          onChange={(next) => set("y", next)}
          range={moveRange}
          placeholder={String(inheritedY)}
        />
      </div>
    </PropertyRow>
  );
}

/**
 * What a state changes. Only what reads as a state is offered (colours,
 * fills, border colour, corners, shadow, opacity and the transforms); size,
 * layout and type stay as Default, so nothing around the layer shifts.
 */
function StateSection() {
  const { state, whole } = useStyleState();
  const { styles, update } = useLayerStyles();
  const current = state === "default" ? undefined : state;
  const empty = !current || Object.keys(styles?.[current] ?? {}).length === 0;
  return (
    <PanelSection
      title={stateLabel[state]}
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={empty}
          aria-label={`Reset ${stateLabel[state]}`}
          onClick={() =>
            update((next) => {
              if (current) delete next[current];
            })
          }
          className="mr-0.5"
        >
          Reset
        </Button>
      }
    >
      {stateStyleKeys.map((key) =>
        key === "translate" ? (
          <MoveRow key={key} />
        ) : (
          <StyleRow key={key} property={key} {...stateRows[key]} />
        ),
      )}
      <Note>
        {whole
          ? state === "hover"
            ? "Shows while the component is under a mouse, or something in it has keyboard focus (touch screens skip it)."
            : "Shows while the component is clicked or tapped, on top of Hover."
          : state === "hover"
            ? "Shows under a mouse and on keyboard focus (touch screens skip it)."
            : "Shows while clicked or tapped, on top of Hover."}{" "}
        Grey values are inherited; layout and type stay as Default.
      </Note>
    </PanelSection>
  );
}

/** Default, Hover or Pressed: which the Style panel edits and the canvas shows. */
function StateSwitcher() {
  const { state, setState } = useStyleState();
  const { styles } = useLayerStyles();
  return (
    <Segmented
      type="single"
      aria-label="State"
      value={state}
      onValueChange={(next) => next && setState(next as EditState)}
      className="mx-2.5 mb-1.5 w-auto"
    >
      {(["default", ...styleStates] as const).map((option) => {
        const set =
          option !== "default" &&
          Object.keys(styles?.[option] ?? {}).length > 0;
        return (
          <SegmentedItem
            key={option}
            value={option}
            aria-label={set ? `${stateLabel[option]} (set)` : undefined}
            className="text-[11px]"
          >
            {stateLabel[option]}
            {set && (
              <span
                aria-hidden
                className="size-1.25 shrink-0 rounded-full bg-tint"
              />
            )}
          </SegmentedItem>
        );
      })}
    </Segmented>
  );
}

function TypeSection() {
  return (
    <PanelSection title="Type">
      <StyleRow
        label="Size"
        property="fontSize"
        presets={fontSizes}
        placeholder="Preset"
        measured="fontSize"
        range={{ min: 1, max: 400 }}
      />
      <StyleRow
        label="Weight"
        property="fontWeight"
        presets={[
          ["400", "Regular"],
          ["500", "Medium"],
          ["600", "Semibold"],
        ]}
        placeholder="Preset"
      />
      <StyleRow
        label="Line height"
        property="lineHeight"
        placeholder="Preset"
      />
      <StyleRow
        label="Letter spacing"
        property="letterSpacing"
        placeholder="Preset"
      />
      <StyleRow label="Colour" property="color" color placeholder="Inherit" />
      <SegmentRow
        label="Align"
        property="textAlign"
        options={[
          ["left", <AlignLeft key="l" className="size-3.5" />, "Left"],
          ["center", <AlignCenter key="c" className="size-3.5" />, "Centre"],
          ["right", <AlignRight key="r" className="size-3.5" />, "Right"],
          [
            "justify",
            <TextAlignJustify key="j" className="size-3.5" />,
            "Justify",
          ],
        ]}
      />
      <StyleRow
        label="Max width"
        property="maxWidth"
        presets={[["none", "None"]]}
      />
      <StyleRow
        label="Transform"
        property="textTransform"
        presets={[
          ["uppercase", "Uppercase"],
          ["none", "None"],
        ]}
      />
    </PanelSection>
  );
}

/** What each motion looks like, in the reference's terms. */
const motionLabels: Record<(typeof motionTypes)[number], string> = {
  appear: "Slide up on load",
  "appear-zoom": "Settle on load",
  "appear-grow": "Grow on load",
  reveal: "Slide up into view",
  grow: "Grow into view",
  fade: "Fade into view",
  wipe: "Wipe into view",
  line: "Draw line",
  zoom: "Zoom on scroll",
  "zoom-out": "Zoom out on scroll",
};
const motionField: Field[] = [
  {
    type: "choice",
    key: "motion.type",
    label: "Motion",
    options: [
      ["__none", "None"],
      ...motionTypes.map(
        (type) => [type, motionLabels[type]] as [string, string],
      ),
    ],
  },
  { type: "number", key: "motion.delay", label: "Delay (s)", min: 0, max: 5 },
  { type: "number", key: "motion.y", label: "Rise (px)", min: -200, max: 200 },
];
const tagField = (name: keyof typeof primitiveTags): Field => ({
  type: "choice",
  key: "tag",
  label: "Tag",
  options: primitiveTags[name].map((tag) => [tag, tag]),
});

/** What a primitive's own props are, by type: content first. */
function contentFields(
  name: string,
  hasImage: boolean,
  textStyles: [string, string][],
): Field[] {
  switch (name) {
    case "Text":
    case "Heading":
      return [
        { type: "text", key: "text", label: "Text", multiline: true },
        tagField(name),
        {
          type: "choice",
          key: "preset",
          label: "Style",
          options: [["__none", "None"], ...textStyles],
        },
        {
          type: "choice",
          key: "effect",
          label: "Effect",
          options: [
            ["__none", "None"],
            ["fill", "Fill on scroll"],
            ["chars", "Letter by letter"],
            ["count", "Count up"],
          ],
        },
      ];
    case "Button":
      return [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link to" },
        { type: "text", key: "anchor", label: "Anchor id" },
        {
          type: "choice",
          key: "variant",
          label: "Style",
          options: [
            ["accent", "Orange"],
            ["dark", "Black"],
            ["light", "Off-white"],
            ["outline-dark", "Outline on light"],
            ["outline-light", "Outline on dark"],
            ["link", "Text link"],
          ],
        },
        { type: "toggle", key: "arrow", label: "Arrow", fallback: false },
      ];
    case "Image":
      return [
        { type: "image", key: "", label: "Image" },
        {
          type: "choice",
          key: "fit",
          label: "Fit",
          options: [
            ["cover", "Fill"],
            ["contain", "Fit"],
          ],
        },
        { type: "toggle", key: "hoverZoom", label: "Zoom on hover" },
        { type: "toggle", key: "eager", label: "Load first" },
        {
          type: "toggle",
          key: "lightbox",
          label: "Full screen",
          labels: ["On click", "Off"],
        },
      ];
    // PRD 79's embeds and the containers that take turns.
    case "VideoEmbed":
      return [
        {
          type: "video",
          key: "",
          label: "Video",
          placeholder: "YouTube, Vimeo or Loom link",
          parse: videoInput,
        },
        {
          type: "text",
          key: "title",
          label: "Title",
          placeholder: "Names the play button",
        },
        {
          type: "choice",
          key: "ratio",
          label: "Shape",
          options: videoRatioOptions,
        },
      ];
    case "MapEmbed":
      return [
        {
          type: "text",
          key: "place",
          label: "Place",
          placeholder: "Address, place or embed link",
          parse: mapInput,
        },
        {
          type: "number",
          key: "zoom",
          label: "Zoom",
          min: embedLimits.zoom.min,
          max: embedLimits.zoom.max,
        },
        { type: "choice", key: "ratio", label: "Shape", options: ratioOptions },
        {
          type: "text",
          key: "title",
          label: "Title",
          placeholder: "Map of the place",
        },
      ];
    case "HtmlEmbed":
      return [
        {
          type: "code",
          key: "html",
          label: "Embed code",
          max: embedLimits.html,
          validate: (code) =>
            code.length > embedLimits.html ? embedErrors.html : null,
          hint: "It runs in a sandbox on the live page, never on the canvas.",
        },
        {
          type: "number",
          key: "height",
          label: "Height",
          min: embedLimits.height.min,
          max: embedLimits.height.max,
        },
        {
          type: "toggle",
          key: "fit",
          label: "Fit content",
          labels: ["On", "Off"],
        },
        {
          type: "text",
          key: "title",
          label: "Title",
          placeholder: "Embedded content",
        },
      ];
    case "Tabs":
      return [
        {
          type: "text",
          key: "label",
          label: "Name",
          placeholder: "For screen readers",
        },
        {
          type: "choice",
          key: "look",
          label: "Look",
          options: [
            ["pills", "Pills"],
            ["line", "Line"],
          ],
        },
      ];
    case "Accordion":
      return [
        {
          type: "choice",
          key: "look",
          label: "Look",
          options: [
            ["cards", "Cards"],
            ["lines", "Lines"],
          ],
        },
        {
          type: "toggle",
          key: "multiple",
          label: "Open at once",
          labels: ["Several", "One"],
        },
        {
          type: "toggle",
          key: "first",
          label: "First answer",
          fallback: true,
          labels: ["Open", "Closed"],
        },
      ];
    case "Slideshow":
      return [
        {
          type: "text",
          key: "label",
          label: "Name",
          placeholder: "For screen readers",
        },
        {
          type: "number",
          key: "perView",
          label: "Per view",
          min: embedLimits.perView.min,
          max: embedLimits.perView.max,
        },
        {
          type: "toggle",
          key: "autoplay",
          label: "Autoplay",
          labels: ["On", "Off"],
        },
        {
          type: "number",
          key: "interval",
          label: "Seconds",
          min: embedLimits.interval.min,
          max: embedLimits.interval.max,
        },
        {
          type: "toggle",
          key: "loop",
          label: "Loop",
          fallback: true,
          labels: ["On", "Off"],
        },
        { type: "toggle", key: "arrows", label: "Arrows", fallback: true },
        { type: "toggle", key: "dots", label: "Dots", fallback: true },
      ];
    case "Icon":
      return [
        {
          type: "choice",
          key: "name",
          label: "Icon",
          options: iconNames.map((icon) => [icon, icon]),
        },
        { type: "number", key: "size", label: "Size", min: 8, max: 200 },
      ];
    case "Section":
    case "Stack":
    case "Grid":
      return [
        tagField(name),
        { type: "href", key: "href", label: "Link to" },
        { type: "text", key: "anchor", label: "Anchor id" },
        { type: "image", key: "image", label: "Background", optional: true },
        ...(hasImage
          ? ([
              {
                type: "choice",
                key: "imageMotion",
                label: "Motion",
                options: [
                  ["__none", "None"],
                  ["appear-zoom", "Settle"],
                  ["zoom", "Scroll"],
                ],
              },
            ] satisfies Field[])
          : []),
      ];
    default:
      return [];
  }
}

const naturalDisplay: Record<string, string> = {
  Section: "flex",
  Stack: "flex",
  Grid: "grid",
  Button: "inline-flex",
  Icon: "flex",
  Tabs: "flex",
  Accordion: "flex",
  Slideshow: "flex",
  Item: "flex",
};

const ratioOptions: [string, string][] = embedRatios.map((ratio) => [
  ratio,
  ratio === "1 / 1" ? "Square" : ratio.replace(" / ", ":"),
]);
/** A library video can keep its own shape (its poster's); a link is 16:9. */
const videoRatioOptions: [string, string][] = [
  [videoOwnRatio, "Video's own"],
  ...ratioOptions,
];

const panelTitles: Record<string, string> = {
  VideoEmbed: "Video",
  MapEmbed: "Map",
  HtmlEmbed: "HTML embed",
};

/** An Item's own field: its words, named for what its container makes it. */
function itemFields(container: ItemContainerName | null): Field[] {
  if (container === "Slideshow")
    return [
      {
        type: "text",
        key: "label",
        label: "Name",
        placeholder: "Shows in Layers",
      },
    ];
  return [
    {
      type: "text",
      key: "label",
      label: container ? itemNames[container] : "Label",
    },
  ];
}

/**
 * The panel for a primitive: which state it edits, then in Default its
 * content and styles for the shown breakpoint, or in a state what that
 * state changes and the transition into it.
 */
/** Which breakpoint (or state) the rows below edit, and where it applies. */
function EditingPill() {
  const breakpoint = useContext(BreakpointContext);
  const { state } = useStyleState();
  return (
    <div
      className={cn(
        "mx-2.5 mb-1 flex items-center justify-between gap-1.5 rounded-md px-2 py-1.25 text-[11px]",
        breakpoint === "desktop" && state === "default"
          ? "bg-input text-muted-foreground"
          : "bg-tint/15 text-foreground",
      )}
    >
      <span className="font-[550]">
        Editing{" "}
        {state === "default" ? breakpointLabel[breakpoint] : stateLabel[state]}
      </span>
      <span className="opacity-70">
        {breakpoint === "desktop" || state !== "default"
          ? "All sizes"
          : `Below ${breakpointMax[breakpoint]}px`}
      </span>
    </div>
  );
}

const frameRadii: Preset[] = [
  ["0", "0"],
  ["8", "8"],
  ["16", "16"],
  ["24", "24"],
];

/**
 * An overlay's frame (PRD 88), its root layer: its fill and text colour at
 * every size, then its corners, border, shadow, padding and height at the
 * breakpoint shown. Empty rows keep the look that suits its kind.
 */
export function FrameStyleSections() {
  return (
    <>
      <PanelSection title="Colours">
        <ColorProp label="Fill" name="background" fallback="#ffffff" />
        <ColorProp label="Text" name="color" fallback="#111111" />
      </PanelSection>
      <EditingPill />
      <PanelSection title="Corners and border">
        <StyleRow
          label="Radius"
          property="borderRadius"
          presets={frameRadii}
          placeholder="Default"
        />
        <StyleRow label="Border" property="border" placeholder="None" />
        <StyleRow
          label="Shadow"
          property="boxShadow"
          presets={shadows}
          placeholder="Default"
        />
      </PanelSection>
      <PanelSection title="Size">
        <StyleRow
          label="Padding"
          property="padding"
          presets={spaces}
          placeholder="0"
          range={{ min: 0 }}
        />
        <StyleRow
          label="Max height"
          property="maxHeight"
          placeholder="The screen"
        />
        <Note>Taller content scrolls inside it.</Note>
      </PanelSection>
    </>
  );
}

/**
 * A site section's own layout at the breakpoint the canvas shows (PRD 77,
 * part B): whether it shows there, the room above and below it, and the
 * link style its text links take. Its content stays in its own panel.
 */
export function SectionLayoutPanel() {
  const breakpoint = useContext(BreakpointContext);
  return (
    <PanelSection title={`Layout on ${breakpointLabel[breakpoint]}`}>
      <VisibilityRow display="revert-layer" />
      <Measures kind="padding">
        <StyleRow
          label="Padding top"
          property="paddingTop"
          presets={spaces}
          measured="paddingTop"
          range={{ min: 0 }}
        />
        <StyleRow
          label="Padding bottom"
          property="paddingBottom"
          presets={spaces}
          measured="paddingBottom"
          range={{ min: 0 }}
        />
      </Measures>
      <Measures kind="margin">
        <StyleRow
          label="Margin top"
          property="marginTop"
          presets={spaces}
          measured="marginTop"
          range={{}}
        />
        <StyleRow
          label="Margin bottom"
          property="marginBottom"
          presets={spaces}
          measured="marginBottom"
          range={{}}
        />
      </Measures>
      <LinkStyleRow />
    </PanelSection>
  );
}

/** The section's link style, when the site has more than its own. */
function LinkStyleRow() {
  const styles = useSiteStyles();
  const { linkStyle, actions } = useNode((node) => ({
    linkStyle: node.data.props.linkStyle as string | undefined,
  }));
  const own = styles?.links.filter((link) => linkStyleIdPattern.test(link.id));
  const site = styles?.links[0];
  if (!site || !own?.length) return null;
  return (
    <Pick
      label="Links"
      value={linkStyle ?? site.id}
      options={[site, ...own].map((link) => [link.id, link.name] as const)}
      onChange={(next) =>
        actions.setProp((props: { linkStyle?: string }) => {
          if (next === site.id) delete props.linkStyle;
          else props.linkStyle = next;
        })
      }
    />
  );
}

export function PrimitivePanel({ name }: { name: string }) {
  // A new selection starts on Default, and a Spacer never leaves it.
  const { state } = useStyleState();
  return (
    <>
      {hasEffects(name) && <StateSwitcher />}
      <EditingPill />
      {state !== "default" ? (
        <>
          <StateSection />
          <TransitionSection />
        </>
      ) : (
        <DefaultSections name={name} />
      )}
    </>
  );
}

/** A Spacer is only room: it has no states, fill or scroll effect. */
const hasEffects = (name: string) => name !== "Spacer";

/** Default's sections: content, visibility, the styles and the motion. */
function DefaultSections({ name }: { name: string }) {
  const { hasImage, parent } = useNode((node) => ({
    hasImage: Boolean((node.data.props as { image?: unknown }).image),
    parent: node.data.parent,
  }));
  const { parentName } = useEditor((state) => ({
    parentName: parent ? state.nodes[parent]?.data.name : undefined,
  }));
  const holder = isItemContainer(parentName) ? parentName : null;
  const textStyles = useTextStyleOptions();
  const content =
    name === "Item"
      ? itemFields(holder)
      : contentFields(name, hasImage, textStyles);
  const title =
    name === "Item" && holder ? itemNames[holder] : (panelTitles[name] ?? name);
  const effects = hasEffects(name);
  const box =
    name === "Section" ||
    name === "Stack" ||
    name === "Grid" ||
    name === "Item";
  const textual = name === "Text" || name === "Heading" || name === "Button";
  return (
    <>
      {content.length > 0 && (
        <PanelSection title={title}>
          <Fields fields={content} />
        </PanelSection>
      )}
      {isItemContainer(name) && <ItemsSection container={name} />}
      <PanelSection title="Visibility">
        <VisibleRow />
        <VisibilityRow display={naturalDisplay[name] ?? "block"} />
      </PanelSection>
      {box && <LayoutSection grid={name === "Grid"} />}
      {textual && <TypeSection />}
      <SizeSection />
      {effects && <FillSection text={!textual} />}
      <PanelSection title="Motion">
        <Fields fields={motionField} />
      </PanelSection>
      {effects && <ScrollSection />}
    </>
  );
}
