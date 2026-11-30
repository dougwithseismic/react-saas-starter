// The layout primitives pages are built from (PRD 23): their names, the tags
// each may render as, the style model (desktop, tablet, phone and hover
// buckets of CSS properties from a fixed list) and the checks the server runs
// on them. The web renders styles with compileStyles; the server validates
// with layoutIssues.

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
/** A layer's styles: desktop, then what tablet and phone change, and hover. */
export type Styles = Partial<Record<Breakpoint | "hover", StyleMap>>;
const styleBuckets = new Set<string>([...breakpoints, "hover"]);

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
  if (typeof value === "number")
    return lengthKeySet.has(key) && value !== 0 ? `${value}px` : String(value);
  if (key === "paddingInline" && value === "wrap") return wrapPadding;
  if (value === "gutter") return "var(--gutter)";
  return value;
}

function declarations(map: StyleMap | undefined) {
  let css = "";
  for (const [key, value] of Object.entries(map ?? {})) {
    if (
      key === "overlay" ||
      !styleKeySet.has(key) ||
      value === undefined ||
      value === "" ||
      !isSafeStyleValue(value)
    )
      continue;
    css += `${kebab(key)}:${cssValue(key, value)};`;
  }
  return css;
}

/**
 * The CSS for a layer's styles under one selector: desktop, hover, then the
 * tablet and phone container queries, so narrower breakpoints win. Returns ""
 * when there is nothing to set.
 */
export function compileStyles(styles: Styles | undefined, selector: string) {
  if (!styles) return "";
  const rules: string[] = [];
  const add = (css: string, wrap?: string) => {
    if (!css) return;
    rules.push(wrap ? `${wrap}{${css}}` : css);
  };
  const block = (map: StyleMap | undefined, suffix = "") => {
    const css = declarations(map);
    const overlay = map?.overlay;
    let out = css ? `${selector}${suffix}{${css}}` : "";
    if (overlay !== undefined && isSafeStyleValue(overlay))
      out += `${selector}${suffix}::after{background:${overlay || "none"};}`;
    return out;
  };
  add(block(styles.desktop));
  add(block(styles.hover, ":hover"));
  add(
    block(styles.tablet),
    `@container page (max-width: ${breakpointMax.tablet - 0.02}px)`,
  );
  add(
    block(styles.phone),
    `@container page (max-width: ${breakpointMax.phone - 0.02}px)`,
  );
  return rules.join("");
}

/** True when any bucket gives the layer an overlay (it then needs ::after). */
export function hasOverlay(styles: Styles | undefined) {
  return Object.values(styles ?? {}).some(
    (map) => map?.overlay !== undefined && map.overlay !== "",
  );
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
  | "tag"
  | "preset"
  | "variant"
  | "motion"
  | "effect";

function styleIssues(value: unknown): boolean {
  if (value === undefined) return false;
  if (!value || typeof value !== "object" || Array.isArray(value)) return true;
  for (const [bucket, map] of Object.entries(value)) {
    if (!styleBuckets.has(bucket)) return true;
    if (map === undefined) continue;
    if (!map || typeof map !== "object" || Array.isArray(map)) return true;
    for (const [key, v] of Object.entries(map))
      if (!styleKeySet.has(key) || !isSafeStyleValue(v)) return true;
  }
  return false;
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

/** What's wrong with a primitive's props, by block name. Other blocks pass. */
export function layoutIssues(name: string, props: Props): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  if (!primitiveNameSet.has(name)) return issues;
  if (styleIssues(props.style)) issues.push("style");
  const tags = (primitiveTags as Record<string, readonly string[]>)[name];
  if (props.tag !== undefined && (!tags || !oneOf(tags, props.tag)))
    issues.push("tag");
  if (!oneOf(typePresets, props.preset)) issues.push("preset");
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
