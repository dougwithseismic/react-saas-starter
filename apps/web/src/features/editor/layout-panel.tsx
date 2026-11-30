/*
 * The Style panel for layout primitives (PRD 23). Every style control edits
 * the breakpoint the editor is showing: desktop sets the base, tablet and
 * phone override it, as in Framer. An overridden value shows a blue dot that
 * resets it. Site tokens (colours, the type scale, the gutter, the section
 * rhythm) are presets; any other value can be typed.
 */
import { useEditor, useNode } from "@craftjs/core";
import {
  type Breakpoint,
  breakpointMax,
  effectiveStyle,
  embedErrors,
  embedLimits,
  embedRatios,
  type ItemContainerName,
  isItemContainer,
  isSafeStyleValue,
  itemNames,
  mapInput,
  motionTypes,
  primitiveTags,
  type StyleKey,
  type Styles,
  type StyleValue,
  typePresets,
  videoInput,
} from "@repo/contracts";
import {
  cn,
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
  Switch,
  Tooltip,
} from "@repo/ui";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useState,
} from "react";
import { type Field, Fields } from "../site/kit/fields";
import { iconNames } from "../site/primitives";
import { ItemsSection } from "./items";

/** The breakpoint the canvas shows, which the Style panel edits. */
export const BreakpointContext = createContext<Breakpoint>("desktop");
const breakpointLabel: Record<Breakpoint, string> = {
  desktop: "Desktop",
  tablet: "Tablet",
  phone: "Phone",
};

type Props = Record<string, unknown>;

/** The selected layer's styles at the shown breakpoint, and setters. */
function useStyles() {
  const breakpoint = useContext(BreakpointContext);
  const { styles, actions } = useNode((node) => ({
    styles: (node.data.props as Props).style as Styles | undefined,
  }));
  function update(change: (styles: Styles) => void) {
    actions.setProp((props: Props) => {
      // props is an immer draft: change the styles in place.
      props.style ??= {};
      const next = props.style as Styles;
      change(next);
      for (const bucket of Object.keys(next) as (keyof Styles)[])
        if (Object.keys(next[bucket] ?? {}).length === 0) delete next[bucket];
    }, 300);
  }
  return {
    breakpoint,
    read(key: StyleKey) {
      const own = styles?.[breakpoint]?.[key];
      return {
        value: effectiveStyle(styles, breakpoint, key),
        overridden: breakpoint !== "desktop" && own !== undefined,
      };
    },
    set(key: StyleKey, value: StyleValue | undefined) {
      update((next) => {
        const map = { ...next[breakpoint] };
        if (value === undefined || value === "") delete map[key];
        else map[key] = value;
        next[breakpoint] = map;
      });
    },
  };
}

function parseValue(text: string): StyleValue | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
}

/** A dot that resets a value overriding the larger breakpoint. */
function Override({ on, onReset }: { on: boolean; onReset: () => void }) {
  if (!on) return null;
  return (
    <Tooltip content="Overrides the larger breakpoint. Click to reset.">
      <button
        type="button"
        aria-label="Reset to the larger breakpoint"
        onClick={onReset}
        className="size-1.5 shrink-0 rounded-full bg-tint"
      />
    </Tooltip>
  );
}

type Preset = [value: string, label: string];

/** One CSS property: a typed value, optional presets, and the override dot. */
function StyleRow({
  label,
  property,
  presets,
  placeholder,
}: {
  label: string;
  property: StyleKey;
  presets?: Preset[];
  placeholder?: string;
}) {
  const id = useId();
  const style = useStyles();
  const { value, overridden } = style.read(property);
  const shown = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => setDraft(shown), [shown]);
  function commit(text: string) {
    const next = parseValue(text);
    if (next !== undefined && !isSafeStyleValue(next)) {
      setError(true);
      return;
    }
    setError(false);
    if (String(next ?? "") !== shown) style.set(property, next);
  }
  const preset = presets?.find(([option]) => option === shown);
  return (
    <PropertyRow
      label={
        <span className="flex items-center gap-1.5">
          {label}
          <Override
            on={overridden}
            onReset={() => style.set(property, undefined)}
          />
        </span>
      }
      htmlFor={id}
    >
      <div className="flex w-full min-w-0 gap-1">
        <Input
          id={id}
          // A preset shows its name until you type in the field.
          value={preset && !editing ? preset[1] : draft}
          placeholder={placeholder ?? "Auto"}
          aria-invalid={error || undefined}
          onFocus={() => {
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
          }}
          className="min-w-0 flex-1"
        />
        {presets && (
          <Select
            value=""
            onValueChange={(next) => style.set(property, parseValue(next))}
          >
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
        )}
      </div>
    </PropertyRow>
  );
}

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

// The site's palette (kit/site.css): the neutrals and orange, then the
// pastel card fills. Older pages' values (var(--ink), var(--lime)…) are
// aliases of these, so they still resolve.
const colors: Preset[] = [
  ["var(--neutral)", "Black"],
  ["var(--secondary)", "Charcoal"],
  ["var(--faq)", "Graphite"],
  ["var(--dark-text)", "Text"],
  ["var(--light-text)", "Light text"],
  ["var(--grey)", "Grey"],
  ["var(--stroke)", "Stroke"],
  ["var(--card)", "Card"],
  ["var(--off-white)", "Off-white"],
  ["#ffffff", "White"],
  ["var(--primary)", "Orange"],
  ["var(--primary-2)", "Orange (hover)"],
  ["var(--sky)", "Sky"],
  ["var(--mint)", "Mint"],
  ["var(--rose)", "Rose"],
  ["var(--lemon)", "Lemon"],
  ["var(--peach)", "Peach"],
  ["var(--pink)", "Pink"],
  ["var(--leaf)", "Leaf"],
  ["var(--ice)", "Ice"],
  ["var(--apricot)", "Apricot"],
  ["var(--pistachio)", "Pistachio"],
  ["var(--lilac)", "Lilac"],
  ["var(--sand)", "Sand"],
  ["var(--cyan)", "Cyan"],
  ["transparent", "None"],
];
// The reference's size steps, then its rhythm, which changes per tier.
const spaces: Preset[] = [
  ...[0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80].map(
    (n) => [String(n), `${n}`] as Preset,
  ),
  ["var(--title-gap)", "Title gap (50)"],
  ["var(--global-gap)", "Global gap (80)"],
  ["var(--section-gap)", "Section gap (100)"],
];
const gutter: Preset[] = [
  ["gutter", "Gutter (16, 0 from 1280)"],
  ["wrap", "Site container"],
  ...spaces,
];
const sizes: Preset[] = [
  ["100%", "Fill"],
  ["fit-content", "Fit content"],
  ["auto", "Auto"],
];
// The type scale's sizes at the base tier (heading 1 is 100, 130 from 1440):
// the Style presets on Text and Heading follow every tier.
const fontSizes: Preset[] = [
  12, 14, 16, 18, 22, 26, 32, 40, 50, 60, 80, 100, 130,
].map((n) => [String(n), `${n}`]);
const flexAlign: [string, ReactNode, string][] = [
  ["flex-start", "Start", "Start"],
  ["center", "Mid", "Centre"],
  ["flex-end", "End", "End"],
  ["stretch", "Fill", "Stretch"],
];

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

function LayoutSection({ grid }: { grid: boolean }) {
  const style = useStyles();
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
          <SegmentRow label="Align" property="alignItems" options={flexAlign} />
          <SegmentRow
            label="Distribute"
            property="justifyContent"
            options={[
              ["flex-start", "Start", "Start"],
              ["center", "Mid", "Centre"],
              ["flex-end", "End", "End"],
              ["space-between", "Apart", "Space between"],
            ]}
          />
        </>
      )}
      <StyleRow label="Gap" property="gap" presets={spaces} placeholder="0" />
      {grid && <StyleRow label="Row gap" property="rowGap" presets={spaces} />}
      <StyleRow
        label="Padding"
        property="padding"
        presets={spaces}
        placeholder="0"
      />
      <StyleRow label="Padding top" property="paddingTop" presets={spaces} />
      <StyleRow
        label="Padding bottom"
        property="paddingBottom"
        presets={spaces}
      />
      <StyleRow
        label="Padding sides"
        property="paddingInline"
        presets={gutter}
      />
    </PanelSection>
  );
}

function SizeSection() {
  return (
    <PanelSection title="Size and position">
      <StyleRow label="Width" property="width" presets={sizes} />
      <StyleRow
        label="Max width"
        property="maxWidth"
        presets={[["none", "None"]]}
      />
      <StyleRow label="Height" property="height" presets={sizes} />
      <StyleRow label="Min height" property="minHeight" />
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
      <StyleRow label="Margin" property="margin" placeholder="0" />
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

function FillSection({ text = true }: { text?: boolean }) {
  return (
    <PanelSection title="Fill and border">
      <StyleRow
        label="Fill"
        property="background"
        presets={colors}
        placeholder="None"
      />
      <StyleRow
        label="Overlay"
        property="overlay"
        presets={colors}
        placeholder="None"
      />
      {text && (
        <StyleRow
          label="Text colour"
          property="color"
          presets={colors}
          placeholder="Inherit"
        />
      )}
      <StyleRow
        label="Radius"
        property="borderRadius"
        presets={[
          ["0", "0"],
          ["2", "2"],
          ["4", "4"],
          ["100", "Pill"],
        ]}
        placeholder="0"
      />
      <StyleRow
        label="Border"
        property="border"
        placeholder="1px solid var(--line)"
      />
      <StyleRow label="Opacity" property="opacity" placeholder="1" />
      <StyleRow
        label="Overflow"
        property="overflow"
        presets={[
          ["hidden", "Clip"],
          ["visible", "Visible"],
        ]}
      />
    </PanelSection>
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
      <StyleRow
        label="Colour"
        property="color"
        presets={colors}
        placeholder="Inherit"
      />
      <SegmentRow
        label="Align"
        property="textAlign"
        options={[
          ["left", <AlignLeft key="l" className="size-3.5" />, "Left"],
          ["center", <AlignCenter key="c" className="size-3.5" />, "Centre"],
          ["right", <AlignRight key="r" className="size-3.5" />, "Right"],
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
/** The type presets (kit/site.css .t-*), named for what they're for. */
const presetLabels: Record<(typeof typePresets)[number], string> = {
  display: "Display (404)",
  hero: "Hero title",
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
  h4: "Heading 4",
  h5: "Heading 5",
  h6: "Heading 6",
  "stat-lg": "Big number",
  stat: "Number",
  step: "Step label",
  lg: "Large text",
  body: "Body",
  sm: "Small text",
  tag: "Tag",
  btn: "Button text",
  kicker: "• Label",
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
function contentFields(name: string, hasImage: boolean): Field[] {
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
          options: [
            ["__none", "None"],
            ...typePresets.map(
              (preset) => [preset, presetLabels[preset]] as [string, string],
            ),
          ],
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
          type: "text",
          key: "url",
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
        { type: "choice", key: "ratio", label: "Shape", options: ratioOptions },
        { type: "image", key: "poster", label: "Poster", optional: true },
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

/** The panel for a primitive: content, then styles for the shown breakpoint. */
export function PrimitivePanel({ name }: { name: string }) {
  const breakpoint = useContext(BreakpointContext);
  const box =
    name === "Section" ||
    name === "Stack" ||
    name === "Grid" ||
    name === "Item";
  const textual = name === "Text" || name === "Heading" || name === "Button";
  const { hasImage, parent } = useNode((node) => ({
    hasImage: Boolean((node.data.props as { image?: unknown }).image),
    parent: node.data.parent,
  }));
  const { parentName } = useEditor((state) => ({
    parentName: parent ? state.nodes[parent]?.data.name : undefined,
  }));
  const holder = isItemContainer(parentName) ? parentName : null;
  const content =
    name === "Item" ? itemFields(holder) : contentFields(name, hasImage);
  const title =
    name === "Item" && holder ? itemNames[holder] : (panelTitles[name] ?? name);
  return (
    <>
      <div
        className={cn(
          "mx-2.5 mb-1 flex items-center justify-between gap-1.5 rounded-md px-2 py-1.25 text-[11px]",
          breakpoint === "desktop"
            ? "bg-input text-muted-foreground"
            : "bg-tint/15 text-foreground",
        )}
      >
        <span className="font-[550]">
          Editing {breakpointLabel[breakpoint]}
        </span>
        <span className="opacity-70">
          {breakpoint === "desktop"
            ? "All sizes"
            : `Below ${breakpointMax[breakpoint]}px`}
        </span>
      </div>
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
      {name !== "Spacer" && <FillSection text={!textual} />}
      <PanelSection title="Motion">
        <Fields fields={motionField} />
      </PanelSection>
    </>
  );
}
