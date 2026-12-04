import { appBlockName } from "./app-block-define.js";
import { siteBlockNames } from "./site.js";

// The layout primitives pages are built from (PRD 23): their names, the tags
// each may render as, the style model (desktop, tablet, phone, hover and
// pressed buckets of CSS properties from a fixed list, plus a layer's
// transition and scroll effect, PRD 79) and the checks the server runs on
// them. The web renders styles with compileStyles; the server validates with
// layoutIssues.

/** PRD 79's embeds and the containers that hold Items, then the Item. */
const interactiveNames = [
  "VideoEmbed",
  "MapEmbed",
  "HtmlEmbed",
  "Tabs",
  "Accordion",
  "Slideshow",
  "Item",
] as const;

/**
 * Primitives added on top of the basic blocks (which are primitives too):
 * PRD 23's, then PRD 79's embeds and the containers that hold Items (a tab,
 * a question or a slide each).
 */
export const layoutBlockNames = ["Grid", "Icon", ...interactiveNames] as const;

/** Breakpoints, widest first. Each inherits the one before it. */
export const breakpoints = ["desktop", "tablet", "phone"] as const;
export type Breakpoint = (typeof breakpoints)[number];
/** The container widths below which tablet and phone styles apply. */
export const breakpointMax = { tablet: 1280, phone: 810 } as const;

// Every CSS property a layer can set, with how a bare number is read: "px"
// for lengths, "" for unitless values.
const lengthKeys = [
  "top",
  "right",
  "bottom",
  "left",
  "inset",
  "width",
  "minWidth",
  "maxWidth",
  "height",
  "minHeight",
  "maxHeight",
  "flexBasis",
  "gap",
  "rowGap",
  "columnGap",
  "padding",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "paddingInline",
  "paddingBlock",
  "margin",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "marginInline",
  "marginBlock",
  "borderRadius",
  "fontSize",
  "letterSpacing",
  // An offset, "x y" (PRD 79's states move a layer with it).
  "translate",
] as const;
const otherKeys = [
  "display",
  "position",
  "zIndex",
  "aspectRatio",
  "flex",
  "flexGrow",
  "flexShrink",
  "alignSelf",
  "justifySelf",
  "order",
  "flexDirection",
  "flexWrap",
  "alignItems",
  "justifyContent",
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridColumn",
  "gridRow",
  "gridAutoFlow",
  "overflow",
  "background",
  "color",
  "opacity",
  "border",
  "borderTop",
  "borderRight",
  "borderBottom",
  "borderLeft",
  "boxShadow",
  "fontWeight",
  "lineHeight",
  "textAlign",
  "textTransform",
  "textDecoration",
  "whiteSpace",
  "objectFit",
  "objectPosition",
  "transform",
  "transformOrigin",
  "pointerEvents",
  "mixBlendMode",
  "isolation",
  "listStyle",
  // PRD 79: a border's colour alone, and the transforms that compose with
  // `transform` (a bare rotate is in degrees).
  "borderColor",
  "scale",
  "rotate",
  // Not CSS: a layer painted over the element's background and under its
  // content (a colour or gradient), as in Framer's fill stack.
  "overlay",
] as const;
export const styleKeys = [...lengthKeys, ...otherKeys] as const;
export type StyleKey = (typeof styleKeys)[number];
const styleKeySet = new Set<string>(styleKeys);
const lengthKeySet = new Set<string>(lengthKeys);

export type StyleValue = string | number;
export type StyleMap = Partial<Record<StyleKey, StyleValue>>;

/**
 * The states a layer can style (PRD 79): hover (a fine pointer over it, or
 * keyboard focus) and pressed (clicked or tapped), on top of hover.
 */
export const styleStates = ["hover", "pressed"] as const;
export type StyleState = (typeof styleStates)[number];
/**
 * What the Style panel lets a state change: colours, fills, the border,
 * corners, shadow, opacity and the transforms. A state's bucket takes any
 * style key (so older content still saves); these are what it offers.
 */
export const stateStyleKeys = [
  "background",
  "overlay",
  "color",
  "borderColor",
  "borderRadius",
  "boxShadow",
  "opacity",
  "scale",
  "rotate",
  "translate",
] as const satisfies readonly StyleKey[];
/** Keys that move a layer: reduced motion leaves them out of states. */
const transformKeys = new Set<string>([
  "scale",
  "rotate",
  "translate",
  "transform",
]);

/** How a layer moves between its states. */
export const transitionEasings = [
  "ease-out",
  "ease-in-out",
  "ease-in",
  "linear",
  "spring",
  "bouncy",
] as const;
export type TransitionEasing = (typeof transitionEasings)[number];
export type Transition = {
  /** seconds */
  duration?: number;
  easing?: TransitionEasing;
  /** seconds */
  delay?: number;
};
/** What a layer with states uses until its transition is set. */
export const defaultTransition = {
  duration: 0.3,
  easing: "ease-out",
  delay: 0,
} as const satisfies Required<Transition>;
// The springs are CSS linear() curves sampled from a damped spring (damping
// 0.6, and 0.4 for bouncy) that settles by the end of the duration. The
// cubic-bezier is for browsers without linear(), which drop that line.
const springCurve =
  "linear(0, 0.13 5%, 0.397 10%, 0.671 15%, 0.885 20%, 1.019 25%, 1.082 30%, 1.094 35%, 1.079 40%, 1.027 50%, 0.997 60%, 0.993 75%, 1)";
const bouncyCurve =
  "linear(0, 0.192 4%, 0.587 8%, 0.959 12%, 1.188 16%, 1.254 20%, 1.202 24%, 1.101 28%, 1.008 32%, 0.936 40%, 0.975 48%, 1.013 56%, 1.013 64%, 1 72%, 0.997 84%, 1)";
const easingCss: Record<TransitionEasing, [css: string, fallback?: string]> = {
  "ease-out": ["cubic-bezier(0.22, 1, 0.36, 1)"],
  "ease-in-out": ["cubic-bezier(0.65, 0, 0.35, 1)"],
  "ease-in": ["cubic-bezier(0.55, 0, 1, 0.45)"],
  linear: ["linear"],
  spring: [springCurve, "cubic-bezier(0.34, 1.56, 0.64, 1)"],
  bouncy: [bouncyCurve, "cubic-bezier(0.34, 1.8, 0.64, 1)"],
};
/**
 * An easing's CSS timing function, and the cubic-bezier for browsers
 * without linear() when it's a spring (an overlay's entrance uses these).
 */
export function transitionEasingCss(
  easing: TransitionEasing,
): [css: string, fallback?: string] {
  return easingCss[easing] ?? easingCss[defaultTransition.easing];
}

/**
 * A state group (PRD 78, part B): Hover and Pressed that play when a layer
 * around this one is hovered or pressed, rather than this one. A
 * component's instance is one: its main is the group (`group`, which gives
 * it the class `stateGroupClass`), and the layers inside it with states
 * play with it (`within`). The name comes from the component's id, so one
 * component inside another keeps its own states.
 */
export const stateGroupPattern = /^[a-z0-9]{1,24}$/;
/** The class a state group's layer carries, which its layers' rules name. */
export const stateGroupClass = (group: string) => `sg-${group}`;
const isStateGroup = (value: unknown): value is string =>
  typeof value === "string" && stateGroupPattern.test(value);

/**
 * A scroll effect (PRD 79): the layer moves, scales, turns or fades from
 * `from` to `to` as it passes through the screen (`range`), or drifts at a
 * parallax `speed` (below 1 slower than the page, above 1 faster).
 */
export const scrollRanges = ["pass", "enter", "exit", "center"] as const;
export type ScrollRange = (typeof scrollRanges)[number];
export type ScrollPose = {
  /** pixels */
  x?: number;
  y?: number;
  scale?: number;
  /** degrees */
  rotate?: number;
  opacity?: number;
};
export type ScrollEffect =
  | {
      type: "transform";
      from?: ScrollPose;
      to?: ScrollPose;
      range?: ScrollRange;
    }
  | { type: "parallax"; speed?: number };
export const scrollLimits = {
  x: { min: -2000, max: 2000 },
  y: { min: -2000, max: 2000 },
  scale: { min: 0, max: 5 },
  rotate: { min: -720, max: 720 },
  opacity: { min: 0, max: 1 },
  speed: { min: 0.5, max: 1.5 },
} as const;
/** Transition durations and delays, in seconds. */
export const transitionLimits = { min: 0, max: 5 } as const;
/** A parallax layer's speed until one is chosen. */
export const defaultParallaxSpeed = 0.8;
/** How long the editor's preview of a scroll effect plays, in seconds. */
export const scrollPreviewSeconds = 1.6;
// Where in the layer's pass through the screen each range runs, as an
// animation-range: the whole pass, coming in, going out, or until centred.
const scrollRangeCss: Record<ScrollRange, string> = {
  pass: "cover 0% cover 100%",
  enter: "entry 0% entry 100%",
  exit: "exit 0% exit 100%",
  center: "cover 0% cover 50%",
};

/**
 * A layer's styles: desktop, then what tablet and phone change, its hover
 * and pressed states, how it moves between them, its scroll effect, and
 * the state group it is or plays with (see `stateGroupPattern`).
 */
export type Styles = Partial<Record<Breakpoint | StyleState, StyleMap>> & {
  transition?: Transition;
  scroll?: ScrollEffect;
  /** This layer is a state group of this name. */
  group?: string;
  /** This layer's states play when the group of this name is hovered or pressed. */
  within?: string;
};
/** The buckets that hold CSS properties. */
const mapBuckets = [...breakpoints, ...styleStates] as const;
const styleBuckets = new Set<string>(mapBuckets);

/**
 * The site container on one element: content centred in the container width
 * (1172px, 1352 from 1440, 1632 from 1920; 768/630/430 below), with the
 * gutter (16px, 0 from 1280) inside it. kit/site.css sets both per tier.
 */
export const wrapPadding =
  "calc(max(0px, (100% - var(--container)) / 2) + var(--gutter))";

// Short CSS values only: words, numbers, units, colours, var(), calc(),
// gradients. No url() or other ways to load things, and nothing that could
// end the declaration.
const safeValue = /^[\w\s#%.,()/*+-]*$/;
const blockedFunction = /(url|image|image-set|element|expression|attr)\s*\(/i;
export function isSafeStyleValue(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value);
  return (
    typeof value === "string" &&
    value.length <= 300 &&
    safeValue.test(value) &&
    !blockedFunction.test(value) &&
    !value.includes("/*") &&
    !value.includes("*/")
  );
}

/** Tags each primitive may render as. The first is the default. */
export const primitiveTags = {
  Section: ["section", "div", "header", "footer", "article", "aside", "nav"],
  Stack: [
    "div",
    "section",
    "ul",
    "ol",
    "li",
    "nav",
    "header",
    "footer",
    "article",
    "aside",
    "figure",
    "form",
  ],
  Grid: ["div", "ul", "ol", "section", "nav", "article"],
  Text: [
    "p",
    "span",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "blockquote",
    "label",
    "figcaption",
  ],
  Heading: ["h2", "h1", "h3", "h4", "h5", "h6", "p", "span"],
} as const satisfies Record<string, readonly string[]>;

/** The site's type scale (kit/site.css), offered as text presets. */
export const typePresets = [
  "display",
  "hero",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "stat-lg",
  "stat",
  "step",
  "lg",
  "body",
  "sm",
  "tag",
  "btn",
  "kicker",
] as const;
export type TypePreset = (typeof typePresets)[number];
/**
 * A site's own text style (PRD 77, part B), which a Text or Heading's
 * preset may name beside the template's, and its own link style, which a
 * site section's `linkStyle` may name (site-styles.ts holds the rest).
 */
export const textStyleIdPattern = /^x-[a-z0-9]{6}$/;
export const linkStyleIdPattern = /^l-[a-z0-9]{6}$/;
const presetOk = (value: unknown) =>
  oneOf(typePresets, value) ||
  (typeof value === "string" && textStyleIdPattern.test(value));
const linkStyleOk = (value: unknown) =>
  value === undefined ||
  (typeof value === "string" && linkStyleIdPattern.test(value));

export const buttonVariants = [
  "accent",
  "light",
  "dark",
  "outline-light",
  "outline-dark",
  "link",
] as const;

export const motionTypes = [
  "appear",
  "appear-zoom",
  "appear-grow",
  "reveal",
  "grow",
  "fade",
  "wipe",
  "line",
  "zoom",
  "zoom-out",
] as const;
export type MotionType = (typeof motionTypes)[number];
export type Motion = {
  type: MotionType;
  /** seconds */
  delay?: number;
  /** pixels */
  y?: number;
  x?: number;
};
export const textEffects = ["fill", "chars", "count"] as const;

export const layoutLimits = { depth: 32 } as const;

const kebab = (key: string) =>
  key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function cssValue(key: string, value: StyleValue) {
  if (typeof value === "number") {
    if (key === "rotate") return `${value}deg`;
    return lengthKeySet.has(key) && value !== 0 ? `${value}px` : String(value);
  }
  if (key === "paddingInline" && value === "wrap") return wrapPadding;
  if (value === "gutter") return "var(--gutter)";
  return value;
}

type KeyFilter = (key: string) => boolean;
const moves: KeyFilter = (key) => transformKeys.has(key);
const stays: KeyFilter = (key) => !transformKeys.has(key);

function declarations(map: StyleMap | undefined, keep?: KeyFilter) {
  let css = "";
  for (const [key, value] of Object.entries(map ?? {})) {
    if (
      key === "overlay" ||
      !styleKeySet.has(key) ||
      (keep && !keep(key)) ||
      value === undefined ||
      value === "" ||
      !isSafeStyleValue(value)
    )
      continue;
    css += `${kebab(key)}:${cssValue(key, value)};`;
  }
  return css;
}

/** A bucket's declarations under one selector, its overlay on ::after. */
function block(
  map: StyleMap | undefined,
  selector: string,
  keep: KeyFilter = () => true,
) {
  const css = declarations(map, keep);
  const overlay = map?.overlay;
  let out = css ? `${selector}{${css}}` : "";
  if (overlay !== undefined && isSafeStyleValue(overlay) && keep("overlay"))
    out += `${selector}::after{background:${overlay || "none"};}`;
  return out;
}
const within = (at: string, css: string) => (css ? `${at}{${css}}` : "");

/**
 * How compileStyles draws a layer. "live" is the visitor's page: states on
 * hover, keyboard focus and press, the scroll effect as the layer scrolls
 * by. "canvas" is the editor at rest, with no states, no transition and
 * nothing scrolling. The rest are the editor previewing one layer: "rest"
 * is the canvas with the transition (played from a state back to rest),
 * "hover" and "pressed" draw that state (pressed on top of hover), and
 * "scroll" plays the scroll effect once.
 */
export type StyleView =
  | "live"
  | "canvas"
  | "rest"
  | "hover"
  | "pressed"
  | "scroll";

const finePointer = "@media (hover: hover) and (pointer: fine)";
const motionAllowed = "@media (prefers-reduced-motion: no-preference)";
const scrollTimelines = "@supports (animation-timeline: view())";

/**
 * Where a state plays, live: the layer itself, or the state group it plays
 * with (PRD 78, part B). Hover is for fine pointers (a touch would leave it
 * stuck on) and keyboard focus, on the layer or, for a group, anything in
 * it; pressed is :active.
 */
function liveTargets(
  styles: Styles,
  selector: string,
  state: StyleState,
): [selector: string, at?: string][] {
  const group = isStateGroup(styles.within)
    ? `.${stateGroupClass(styles.within)}`
    : null;
  if (state === "pressed")
    return [[group ? `${group}:active ${selector}` : `${selector}:active`]];
  if (group)
    return [
      [`${group}:hover ${selector}`, finePointer],
      [`${group}:has(:focus-visible) ${selector}`],
    ];
  return [
    [`${selector}:hover`, finePointer],
    [`${selector}:focus-visible`],
    // A group's own states show while something in it has keyboard focus.
    ...(isStateGroup(styles.group)
      ? [[`${selector}:has(:focus-visible)`] as [string]]
      : []),
  ];
}

/**
 * The states' rules (see liveTargets for where they play live). What moves
 * the layer (scale, rotate, translate) is left out for visitors who reduce
 * motion. A preview draws the whole state outright, at a state's
 * specificity: the editor asked to see it.
 */
function stateRules(styles: Styles, selector: string, view: StyleView) {
  if (view !== "live" && view !== "hover" && view !== "pressed") return "";
  const shown: readonly StyleState[] =
    view === "hover" ? ["hover"] : styleStates;
  let still = "";
  let moving = "";
  for (const state of shown) {
    const map = styles[state];
    if (!map) continue;
    const targets: [selector: string, at?: string][] =
      view !== "live"
        ? [[`${selector}${selector}`]]
        : liveTargets(styles, selector, state);
    const wrap = (at: string | undefined, css: string) =>
      at ? within(at, css) : css;
    for (const [target, at] of targets) {
      still += wrap(at, block(map, target, stays));
      moving += wrap(at, block(map, target, moves));
    }
  }
  return still + (view === "live" ? within(motionAllowed, moving) : moving);
}

type Range = { readonly min: number; readonly max: number };
/** A finite number within the range. */
export const isNumberIn = (value: unknown, range: Range) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= range.min &&
  value <= range.max;
/**
 * A stored number brought into its range, unrounded, or the fallback when
 * it isn't a finite number.
 */
export function numberIn<T>(value: unknown, range: Range, fallback: T) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(range.max, Math.max(range.min, value))
    : fallback;
}
// A reveal motion's own timing (kit/site.css), kept for opacity and
// transform when a state doesn't change them, so a layer that slides into
// view and has a hover still slides in as before.
const revealTiming =
  "var(--reveal-duration, 0.75s) var(--reveal-ease, var(--ease-out-quad, ease-out)) var(--reveal-delay, 0s)";

/**
 * The transition between a layer's states, once it has any: every property
 * a state sets, plus the colours a button's own hover changes, at the
 * layer's timing (or `defaultTransition`). Under reduced motion the states
 * don't move the layer, so only the colour fades are left to run. The
 * canvas leaves it out, so an edit at rest shows at once.
 */
function transitionRules(styles: Styles, selector: string, view: StyleView) {
  if (view === "canvas" || view === "scroll") return "";
  const keys = styleStates.flatMap((state) =>
    Object.keys(styles[state] ?? {}).filter((key) => styleKeySet.has(key)),
  );
  if (keys.length === 0) return "";
  const overlay = keys.includes("overlay");
  const properties = new Set(["color", "background-color", "border-color"]);
  for (const key of keys) if (key !== "overlay") properties.add(kebab(key));
  const { duration, delay, easing } = styles.transition ?? {};
  const [curve, fallback] =
    easingCss[
      transitionEasings.includes(easing as TransitionEasing)
        ? (easing as TransitionEasing)
        : defaultTransition.easing
    ];
  const timing = (ease: string) =>
    `${numberIn(duration, transitionLimits, defaultTransition.duration)}s ${ease} ${numberIn(delay, transitionLimits, 0)}s`;
  const list = (ease: string) => {
    const items = [...properties].map(
      (property) => `${property} ${timing(ease)}`,
    );
    for (const property of ["opacity", "transform"])
      if (!properties.has(property)) items.push(`${property} ${revealTiming}`);
    return items.join(",");
  };
  const rule = (target: string, value: (ease: string) => string) =>
    `${target}{${fallback ? `transition:${value(fallback)};` : ""}transition:${value(curve)};}`;
  return (
    rule(selector, list) +
    (overlay
      ? rule(`${selector}::after`, (ease) => `background ${timing(ease)}`)
      : "")
  );
}

const poseKeys = ["x", "y", "scale", "rotate", "opacity"] as const;
type PoseKey = (typeof poseKeys)[number];
const poseValue = (pose: ScrollPose | undefined, key: PoseKey, rest: number) =>
  numberIn(pose?.[key], scrollLimits[key], rest);

/**
 * A scroll effect as keyframe values: `move` for transform, `fade` for
 * filter: opacity(). Both are added to the layer's own (see scrollRules). A
 * pose leaves out what stays at rest (no move, scale 1, no turn, opaque).
 */
function scrollFrames(effect: ScrollEffect | undefined) {
  if (!effect || typeof effect !== "object") return null;
  if (effect.type === "parallax") {
    const speed = numberIn(
      effect.speed,
      scrollLimits.speed,
      defaultParallaxSpeed,
    );
    const lag = Math.round((1 - speed) * 1000) / 1000;
    if (lag === 0) return null;
    // Over the whole pass the page scrolls 100vh plus the layer's height;
    // the layer covers (1 - speed) of that less, half above its place and
    // half below (a translate's % is of the layer's own height).
    const shift = (sign: number) =>
      `translateY(calc(${sign * lag} * (50vh + 50%)))`;
    return {
      move: [shift(-1), shift(1)],
      fade: null,
      range: scrollRangeCss.pass,
    };
  }
  if (effect.type !== "transform") return null;
  const { from, to } = effect;
  const set = (key: PoseKey) =>
    from?.[key] !== undefined || to?.[key] !== undefined;
  const pose = (at: ScrollPose | undefined) =>
    `translate(${poseValue(at, "x", 0)}px, ${poseValue(at, "y", 0)}px) rotate(${poseValue(at, "rotate", 0)}deg) scale(${poseValue(at, "scale", 1)})`;
  const move = (["x", "y", "scale", "rotate"] as const).some(set)
    ? [pose(from), pose(to)]
    : null;
  const fade = set("opacity")
    ? [
        String(poseValue(from, "opacity", 1)),
        String(poseValue(to, "opacity", 1)),
      ]
    : null;
  if (!move && !fade) return null;
  const range = scrollRanges.includes(effect.range as ScrollRange)
    ? (effect.range as ScrollRange)
    : "pass";
  return { move, fade, range: scrollRangeCss[range] };
}

/**
 * The scroll effect, all CSS: a scroll-driven animation on the layer's view
 * timeline where the browser has them (Chrome, Edge, Safari 26, Firefox
 * 159), nothing where it doesn't, and nothing for reduced motion. It is
 * added to the layer's own transform and opacity, so a rotated layer stays
 * rotated and a hover's opacity still shows (the fade is a filter, which
 * multiplies). While it runs it replaces the layer's reveal or on-load
 * motion, and the page clips sideways overflow so a layer moving in from
 * the side never widens a phone's page. A preview plays one pass, start to
 * end, on a timer. The selector is one class, which names the keyframes.
 */
function scrollRules(styles: Styles, selector: string, view: StyleView) {
  if (view !== "live" && view !== "scroll") return "";
  const frames = scrollFrames(styles.scroll);
  if (!frames) return "";
  const name = `${selector.replace(/[^\w-]/g, "")}-scroll`;
  const frame = (end: 0 | 1) =>
    (frames.move ? `transform:${frames.move[end]};` : "") +
    (frames.fade ? `filter:opacity(${frames.fade[end]});` : "");
  const keyframes = `@keyframes ${name}{from{${frame(0)}}to{${frame(1)}}}`;
  const run = (timing: string) =>
    `animation:${name} ${timing};animation-composition:add;`;
  if (view === "scroll")
    return (
      within(
        motionAllowed,
        `${selector}${selector}{${run(`${scrollPreviewSeconds}s ${easingCss["ease-in-out"][0]} both`)}}`,
      ) + keyframes
    );
  return (
    within(
      motionAllowed,
      within(
        scrollTimelines,
        // The shorthand resets the duration, timeline and range, so they
        // come after it (an auto duration fills the timeline).
        `${selector}{${run("linear both")}animation-duration:auto;animation-timeline:view();animation-range:${frames.range};}` +
          `${selector}[data-reveal]:not([data-shown]){opacity:1;transform:none;}` +
          `.site:has(${selector}){overflow-x:clip;}`,
      ),
    ) + keyframes
  );
}

/**
 * The CSS for a layer's styles under one selector: desktop, its states, then
 * the tablet and phone container queries (a state's selector outranks them,
 * so a hover colour wins at every width), its transition and its scroll
 * effect. `view` says where it's drawn (see StyleView). Returns "" when there
 * is nothing to set.
 */
export function compileStyles(
  styles: Styles | undefined,
  selector: string,
  view: StyleView = "live",
) {
  if (!styles) return "";
  return [
    block(styles.desktop, selector),
    stateRules(styles, selector, view),
    within(
      `@container page (max-width: ${breakpointMax.tablet - 0.02}px)`,
      block(styles.tablet, selector),
    ),
    within(
      `@container page (max-width: ${breakpointMax.phone - 0.02}px)`,
      block(styles.phone, selector),
    ),
    transitionRules(styles, selector, view),
    scrollRules(styles, selector, view),
  ].join("");
}

/** True when any bucket gives the layer an overlay (it then needs ::after). */
export function hasOverlay(styles: Styles | undefined) {
  return mapBuckets.some((bucket) => {
    const overlay = styles?.[bucket]?.overlay;
    return overlay !== undefined && overlay !== "";
  });
}

/** The value a breakpoint ends up with: its own, else the next wider one's. */
export function effectiveStyle(
  styles: Styles | undefined,
  breakpoint: Breakpoint,
  key: StyleKey,
): StyleValue | undefined {
  const order = breakpoints.slice(0, breakpoints.indexOf(breakpoint) + 1);
  for (const bp of order.reverse()) {
    const value = styles?.[bp]?.[key];
    if (value !== undefined) return value;
  }
  return undefined;
}

type Props = Record<string, unknown>;
export type LayoutIssue =
  | "style"
  | "transition"
  | "scroll"
  | "tag"
  | "preset"
  | "variant"
  | "motion"
  | "effect"
  | "linkStyle";

const isRecord = (value: unknown): value is Props =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const onlyKeys = (record: Props, keys: readonly string[]) =>
  Object.keys(record).every((key) => keys.includes(key));
/** Unset, or a number within the range. */
const numberWithin = (value: unknown, range: Range) =>
  value === undefined || isNumberIn(value, range);

function transitionIssue(value: unknown) {
  if (value === undefined) return false;
  return (
    !isRecord(value) ||
    !onlyKeys(value, ["duration", "easing", "delay"]) ||
    !numberWithin(value.duration, transitionLimits) ||
    !numberWithin(value.delay, transitionLimits) ||
    !oneOf(transitionEasings, value.easing)
  );
}

const poseIssue = (value: unknown) =>
  value !== undefined &&
  (!isRecord(value) ||
    !onlyKeys(value, poseKeys) ||
    poseKeys.some((key) => !numberWithin(value[key], scrollLimits[key])));

function scrollIssue(value: unknown) {
  if (value === undefined) return false;
  if (!isRecord(value)) return true;
  if (value.type === "parallax")
    return (
      !onlyKeys(value, ["type", "speed"]) ||
      !numberWithin(value.speed, scrollLimits.speed)
    );
  if (value.type === "transform")
    return (
      !onlyKeys(value, ["type", "from", "to", "range"]) ||
      poseIssue(value.from) ||
      poseIssue(value.to) ||
      !oneOf(scrollRanges, value.range)
    );
  return true;
}

/** What's wrong with a layer's `style`: a bucket, its transition or scroll. */
function styleIssue(value: unknown): LayoutIssue | null {
  if (value === undefined) return null;
  if (!isRecord(value)) return "style";
  for (const [bucket, map] of Object.entries(value)) {
    if (bucket === "transition") {
      if (transitionIssue(map)) return "transition";
      continue;
    }
    if (bucket === "scroll") {
      if (scrollIssue(map)) return "scroll";
      continue;
    }
    if (bucket === "group" || bucket === "within") {
      if (map !== undefined && !isStateGroup(map)) return "style";
      continue;
    }
    if (!styleBuckets.has(bucket)) return "style";
    if (map === undefined) continue;
    if (!isRecord(map)) return "style";
    for (const [key, v] of Object.entries(map))
      if (!styleKeySet.has(key) || !isSafeStyleValue(v)) return "style";
  }
  return null;
}

/** Unset, or one of the list's strings. */
export const oneOf = (list: readonly string[], value: unknown) =>
  value === undefined || (typeof value === "string" && list.includes(value));

/** The primitives these checks cover; site blocks keep their own props. */
export const primitiveNames = [
  "Section",
  "Stack",
  "Grid",
  "Text",
  "Heading",
  "Button",
  "Image",
  "Icon",
  "Divider",
  "Spacer",
  ...interactiveNames,
] as const;
const primitiveNameSet = new Set<string>(primitiveNames);

/**
 * What a site section's Layout panel sets at each breakpoint (PRD 77, part
 * B): whether it shows, and the room around and inside it.
 */
export const sectionStyleKeys = [
  "display",
  "paddingTop",
  "paddingBottom",
  "marginTop",
  "marginBottom",
] as const satisfies readonly StyleKey[];
const sectionKeySet = new Set<string>(sectionStyleKeys);
// A block from code (PRD 105, part C2) is a section too.
const siteBlockNameSet = new Set<string>([...siteBlockNames, appBlockName]);

/** What's wrong with a site section's `style` and `linkStyle`, or null. */
export function sectionLayoutIssue(props: Props): LayoutIssue | null {
  if (!linkStyleOk(props.linkStyle)) return "linkStyle";
  const style = props.style;
  if (style === undefined) return null;
  if (!isRecord(style)) return "style";
  for (const [bucket, map] of Object.entries(style)) {
    if (!(breakpoints as readonly string[]).includes(bucket)) return "style";
    if (map === undefined) continue;
    if (!isRecord(map)) return "style";
    for (const [key, value] of Object.entries(map))
      if (!sectionKeySet.has(key) || !isSafeStyleValue(value)) return "style";
  }
  return null;
}

/** What's wrong with a primitive's props, by block name. Other blocks pass. */
export function layoutIssues(name: string, props: Props): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  if (siteBlockNameSet.has(name)) {
    const section = sectionLayoutIssue(props);
    return section ? [section] : issues;
  }
  if (!primitiveNameSet.has(name)) return issues;
  const style = styleIssue(props.style);
  if (style) issues.push(style);
  const tags = (primitiveTags as Record<string, readonly string[]>)[name];
  if (props.tag !== undefined && (!tags || !oneOf(tags, props.tag)))
    issues.push("tag");
  if (!presetOk(props.preset)) issues.push("preset");
  if (name === "Button" && props.variant !== undefined) {
    // "primary" and "secondary" are the editor's first buttons (PRD 20).
    if (!oneOf([...buttonVariants, "primary", "secondary"], props.variant))
      issues.push("variant");
  }
  if (props.motion !== undefined) {
    const motion = props.motion as Props | null;
    if (
      !motion ||
      typeof motion !== "object" ||
      !oneOf(motionTypes, motion.type) ||
      ["delay", "x", "y"].some(
        (key) =>
          motion[key] !== undefined &&
          !(typeof motion[key] === "number" && Number.isFinite(motion[key])),
      )
    )
      issues.push("motion");
  }
  if (!oneOf(textEffects, props.effect)) issues.push("effect");
  return issues;
}
