import { z } from "zod";
import {
  breakpointMax,
  linkStyleIdPattern,
  type TypePreset,
  textStyleIdPattern,
  typePresets,
} from "./layout.js";

/*
 * Site styles (PRD 77, part B): the colours, text styles, link styles and
 * fonts the whole site uses, edited in the page editor's Styles tab and
 * published like a page. The site template's tokens (kit/site.css) and type
 * scale are the built-in styles, so a site whose styles were never edited
 * looks exactly as before: nothing is emitted until a value changes.
 *
 * A colour style is a CSS variable on every `.site` root: the built-ins are
 * the template's own (`--primary`, `--neutral` …), so every layer and block
 * that already uses them follows an edit; a new one is `--c-<id>`. A text
 * style is the class a Text or Heading's preset sets (`.t-h1`, or
 * `.t-x-<id>` for a new one). A link style colours text links. Fonts are
 * files in the media library (a Google font is copied there when added), so
 * the live site never asks Google for them.
 */

/** Values the editor and the server keep styles within. */
export const siteStyleLimits = {
  colors: 80,
  text: 40,
  links: 12,
  fonts: 12,
  /** Files per font: a Google family's subsets and weights. */
  faces: 48,
  name: 40,
  family: 60,
  /** Font sizes, in px. */
  size: { min: 6, max: 400 },
  lineHeight: { min: 0.5, max: 4 },
  /** Letter spacing, in em. */
  tracking: { min: -0.2, max: 1 },
  /** Bytes of one font file copied from Google. */
  fontFileBytes: 2 * 1024 * 1024,
} as const;

/** A hex colour: #rgb, #rgba, #rrggbb or #rrggbbaa. */
export const hexColorPattern = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A new colour, text, link or font style's id. */
const ownId = (prefix: string) => new RegExp(`^${prefix}-[a-z0-9]{6}$`);
export const colorStyleIdPattern = ownId("c");
export const fontIdPattern = ownId("f");
/**
 * A library file's address, the only place a font may come from, with its
 * revision (cached for a year).
 */
const fontSrcPattern =
  /^\/media\/[0-9a-f]{32}\/[\w.-]{1,40}(\?v=[0-9a-f]{1,16})?$/;
/** A family name: letters, digits and spaces, quoted when emitted. */
export const fontFamilyPattern = /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/;
const unicodeRangePattern = /^[Uu0-9A-Fa-f+?,\s-]{1,2000}$/;

/** A fresh id for a new style: "c-k3x9a2". */
export function newStyleId(prefix: "c" | "x" | "l" | "f") {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 6; i++)
    id += letters[Math.floor(Math.random() * letters.length)];
  return `${prefix}-${id}`;
}

/* Colours ----------------------------------------------------------- */

/**
 * The template's colours (kit/site.css), in the order the editor lists
 * them. The id is the CSS variable's name without its dashes.
 */
export const builtInColors = [
  ["primary", "Primary", "#2f6bff"],
  ["primary-2", "Primary hover", "#1f55e0"],
  ["accent", "Accent", "#ffe270"],
  ["accent-2", "Accent hover", "#ffd84a"],
  ["blue", "Blue", "#6fa6ff"],
  ["neutral", "Ink", "#141b33"],
  ["secondary", "Deep ink", "#1c2440"],
  ["night", "Night", "#0b1226"],
  ["faq", "Slate", "#2a3350"],
  ["dark-text", "Text", "#141b33b8"],
  ["light-text", "Light text", "#8d93a5"],
  ["grey", "Grey", "#6b7185"],
  ["stroke", "Stroke", "#e1e3e8"],
  ["card", "Card", "#f5f6f8"],
  ["off-white", "White", "#ffffff"],
  ["page", "Page", "#ffffff"],
  ["sky", "Sky", "#cfe2ff"],
  ["mint", "Mint", "#e2ecff"],
  ["rose", "Rose", "#fff9e3"],
  ["lemon", "Lemon", "#fff3b0"],
  ["peach", "Peach", "#ffeeb8"],
  ["pink", "Pink", "#fff4c7"],
  ["leaf", "Leaf", "#eaf1ff"],
  ["ice", "Ice", "#e6f0ff"],
  ["apricot", "Apricot", "#fff6dc"],
  ["pistachio", "Pistachio", "#eef4ff"],
  ["lilac", "Lilac", "#dfe9ff"],
  ["sand", "Sand", "#f6f0dc"],
  ["cyan", "Cyan", "#a9d0ff"],
] as const;
/**
 * The colours the template shipped before the Operator Stack look (the
 * orange and Tanker one). A saved site still holding one of these never
 * chose it, so it reads as the template's colour today.
 */
const formerColors: Record<string, string> = {
  primary: "#ff5600",
  "primary-2": "#e14c00",
  neutral: "#111111",
  secondary: "#1e1e1e",
  faq: "#3e3c3d",
  "dark-text": "#000000b3",
  "light-text": "#a3a3a3",
  grey: "#878787",
  stroke: "#cecece",
  card: "#f5f5f5",
  "off-white": "#fefefe",
  sky: "#dfeef3",
  mint: "#cbffed",
  rose: "#fbe8f0",
  lemon: "#fdfdcd",
  peach: "#ffe2ce",
  pink: "#fab3db",
  leaf: "#c8fd83",
  ice: "#cafcff",
  apricot: "#ffecde",
  pistachio: "#dfffb2",
  lilac: "#e9d7ff",
  sand: "#f3ecd4",
  cyan: "#70e6ed",
};
const builtInColorIds = new Set<string>(builtInColors.map(([id]) => id));
const builtInColorValues = new Map<string, string>(
  builtInColors.map(([id, , value]) => [id, value]),
);

const styleName = z.string().trim().min(1).max(siteStyleLimits.name);
const hexColor = z.string().regex(hexColorPattern, "Use a hex colour");

export const siteColorStyleSchema = z.object({
  id: z
    .string()
    .refine((id) => builtInColorIds.has(id) || colorStyleIdPattern.test(id)),
  name: styleName,
  light: hexColor,
  /** Its colour in dark mode; empty keeps the light one. */
  dark: z.union([hexColor, z.literal("")]).default(""),
});
export type SiteColorStyle = z.infer<typeof siteColorStyleSchema>;

/** The CSS variable a colour style sets. */
export const colorVariable = (id: string) => `--${id}`;
/** How a layer refers to a colour style. */
export const colorRef = (id: string) => `var(${colorVariable(id)})`;
/** The colour style a `var(--…)` value names, if any. */
export function colorStyleOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = /^var\(--([a-z0-9-]+)\)$/.exec(value.trim())?.[1];
  return id && (builtInColorIds.has(id) || colorStyleIdPattern.test(id))
    ? id
    : null;
}

/** A colour a link style uses: a hex value or a colour style. */
const colorValue = z
  .string()
  .refine(
    (value) =>
      value === "" || hexColorPattern.test(value) || !!colorStyleOf(value),
    "Use a hex colour or a colour style",
  );

/* Text -------------------------------------------------------------- */

export type TextCase = "none" | "uppercase" | "lowercase" | "capitalize";

const px = z
  .number()
  .min(siteStyleLimits.size.min)
  .max(siteStyleLimits.size.max);
/** The editor's breakpoints a text style's size can differ at. */
const sizeSchema = z
  .object({
    desktop: px.optional(),
    tablet: px.optional(),
    phone: px.optional(),
  })
  .default({});

/** "display" and "body" are the site's two font roles; else a font's id. */
const fontRef = z
  .string()
  .refine(
    (value) =>
      value === "display" || value === "body" || fontIdPattern.test(value),
  );

export const siteTextStyleSchema = z.object({
  id: z
    .string()
    .refine(
      (id) =>
        (typePresets as readonly string[]).includes(id) ||
        textStyleIdPattern.test(id),
    ),
  name: styleName,
  // Unset is the template's own value for a built-in style.
  font: fontRef.optional(),
  size: sizeSchema,
  weight: z.number().int().min(100).max(1000).optional(),
  lineHeight: z
    .number()
    .min(siteStyleLimits.lineHeight.min)
    .max(siteStyleLimits.lineHeight.max)
    .optional(),
  tracking: z
    .number()
    .min(siteStyleLimits.tracking.min)
    .max(siteStyleLimits.tracking.max)
    .optional(),
  case: z.enum(["none", "uppercase", "lowercase", "capitalize"]).optional(),
});
export type SiteTextStyle = z.infer<typeof siteTextStyleSchema>;

/** What a built-in text style is in the template: placeholders and previews. */
export type TemplateType = {
  font: "display" | "body";
  /** Sizes at the editor's Desktop (1440), Tablet (810) and Phone (390). */
  size: { desktop: number; tablet: number; phone: number };
  weight: number;
  lineHeight: number;
  tracking: number;
  case: TextCase;
};
const type = (
  font: "display" | "body",
  weight: number,
  [desktop, tablet, phone]: [number, number, number],
  lineHeight: number,
  tracking: number,
  textCase: TextCase = "none",
): TemplateType => ({
  font,
  size: { desktop, tablet, phone },
  weight,
  lineHeight,
  tracking,
  case: textCase,
});
const body = (desktop: number, tablet: number, phone: number) =>
  type("body", 400, [desktop, tablet, phone], 1.5, 0);
/**
 * The template's type scale (kit/site.css), measured at the three frames:
 * Tanker for display type and the first three headings, Geist for the
 * rest.
 */
export const templateType: Record<TypePreset, TemplateType> = {
  display: type("display", 400, [240, 180, 96], 0.9, 0),
  hero: type("display", 400, [72, 48, 36], 1, 0),
  h1: type("display", 400, [72, 48, 36], 1, 0),
  h2: type("display", 400, [44, 32, 26], 1.1, 0),
  h3: type("display", 400, [24, 20, 20], 1.17, 0),
  h4: type("body", 500, [20, 20, 18], 1.3, -0.005),
  h5: type("body", 500, [18, 18, 16], 1.35, 0),
  h6: type("body", 500, [16, 16, 16], 1.25, 0),
  "stat-lg": type("display", 400, [72, 48, 36], 1, 0),
  stat: type("display", 400, [40, 32, 28], 1.05, 0),
  step: type("body", 500, [16, 16, 16], 1.25, 0),
  lg: type("body", 400, [18, 18, 16], 1.45, 0),
  body: body(16, 16, 15),
  sm: type("body", 400, [14, 14, 14], 1.45, 0),
  tag: type("body", 500, [11, 11, 11], 1.2, 0.01, "uppercase"),
  btn: type("body", 500, [13, 13, 13], 1.35, 0),
  kicker: type("body", 500, [12, 12, 12], 1.2, 0.02, "uppercase"),
};

/** The type presets, named for what they're for. */
export const textStyleNames: Record<TypePreset, string> = {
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

/** The class a text style's layers carry. */
export const textStyleClass = (id: string) =>
  id === "kicker" ? "site-kicker" : `t-${id}`;
/** Whether a Text or Heading's `preset` names a text style. */
export const isTextStyleId = (value: unknown) =>
  typeof value === "string" &&
  ((typePresets as readonly string[]).includes(value) ||
    textStyleIdPattern.test(value));

/* Links ------------------------------------------------------------- */

export const linkUnderlines = ["none", "always", "hover"] as const;
export const siteLinkStyleSchema = z.object({
  id: z.string().refine((id) => id === "link" || linkStyleIdPattern.test(id)),
  name: styleName,
  color: colorValue.default(""),
  hover: colorValue.default(""),
  underline: z.enum(linkUnderlines).optional(),
  weight: z.number().int().min(100).max(1000).optional(),
});
export type SiteLinkStyle = z.infer<typeof siteLinkStyleSchema>;
/** The class a layer gets for a link style other than the site's own. */
export const linkStyleClass = (id: string) => `ls-${id}`;
/** Whether a layer's `links` prop names a link style. */
export const isLinkStyleId = (value: unknown) =>
  typeof value === "string" && linkStyleIdPattern.test(value);

/* Fonts ------------------------------------------------------------- */

export const fontCategories = [
  "sans-serif",
  "serif",
  "display",
  "handwriting",
  "monospace",
] as const;
export type FontCategory = (typeof fontCategories)[number];

const faceSchema = z.object({
  /** 400, or a variable font's range, "100 900". */
  weight: z.union([
    z.number().int().min(1).max(1000),
    z.string().regex(/^\d{1,4} \d{1,4}$/),
  ]),
  style: z.enum(["normal", "italic"]).default("normal"),
  src: z.string().regex(fontSrcPattern),
  unicodeRange: z.string().regex(unicodeRangePattern).optional(),
});
export type SiteFontFace = z.infer<typeof faceSchema>;

export const siteFontSchema = z.object({
  id: z.string().regex(fontIdPattern),
  family: z.string().regex(fontFamilyPattern),
  source: z.enum(["google", "upload"]),
  category: z.enum(fontCategories).default("sans-serif"),
  faces: z.array(faceSchema).min(1).max(siteStyleLimits.faces),
});
export type SiteFont = z.infer<typeof siteFontSchema>;

/* The whole set ------------------------------------------------------ */

const rolesSchema = z
  .object({
    // A font's id; empty is the template's (Tanker, then Geist).
    display: z.union([z.string().regex(fontIdPattern), z.literal("")]),
    body: z.union([z.string().regex(fontIdPattern), z.literal("")]),
  })
  .default({ display: "", body: "" });

const unique = (list: { id: string }[]) =>
  new Set(list.map((each) => each.id)).size === list.length;

export const siteStylesSchema = z
  .object({
    colors: z
      .array(siteColorStyleSchema)
      .max(siteStyleLimits.colors)
      .refine(unique, "Two colours share an id"),
    text: z
      .array(siteTextStyleSchema)
      .max(siteStyleLimits.text)
      .refine(unique, "Two text styles share an id"),
    links: z
      .array(siteLinkStyleSchema)
      .max(siteStyleLimits.links)
      .refine(unique, "Two link styles share an id"),
    fonts: z
      .array(siteFontSchema)
      .max(siteStyleLimits.fonts)
      .refine(unique, "Two fonts share an id"),
    roles: rolesSchema,
    /** Dark mode: colours follow the visitor's setting. */
    dark: z.boolean().default(false),
  })
  .superRefine((styles, ctx) => {
    const fonts = new Set(styles.fonts.map((font) => font.id));
    const known = (id: string | undefined) =>
      !id || id === "display" || id === "body" || fonts.has(id);
    if (!known(styles.roles.display) || !known(styles.roles.body))
      ctx.addIssue({ code: "custom", message: "A font role names no font" });
    for (const style of styles.text)
      if (!known(style.font))
        ctx.addIssue({
          code: "custom",
          message: `${style.name} uses a font the site doesn't have`,
        });
  });
export type SiteStyles = z.infer<typeof siteStylesSchema>;

/** The template's styles: what a site starts with. */
export const defaultSiteStyles: SiteStyles = {
  colors: builtInColors.map(([id, name, light]) => ({
    id,
    name,
    light,
    dark: "",
  })),
  text: typePresets.map((id) => ({ id, name: textStyleNames[id], size: {} })),
  links: [{ id: "link", name: "Text links", color: "", hover: "" }],
  fonts: [],
  roles: { display: "", body: "" },
  dark: false,
};

/**
 * Stored styles over the template's: every built-in style is there, in the
 * template's order, with the stored values; then the site's own. Anything
 * unreadable falls back to the template, so a page always renders.
 */
export function resolveSiteStyles(stored: unknown): SiteStyles {
  const parsed = siteStylesSchema.safeParse(stored);
  if (!parsed.success) return defaultSiteStyles;
  const saved = parsed.data;
  const merge = <T extends { id: string }>(defaults: T[], own: T[]) => {
    const byId = new Map(own.map((each) => [each.id, each]));
    const builtIn = new Set(defaults.map((each) => each.id));
    return [
      ...defaults.map((each) => byId.get(each.id) ?? each),
      ...own.filter((each) => !builtIn.has(each.id)),
    ];
  };
  // A built-in colour saved at its former template value follows the
  // template's colour now.
  const colors = saved.colors.map((color) =>
    formerColors[color.id] === color.light.toLowerCase()
      ? { ...color, light: builtInColorValues.get(color.id) ?? color.light }
      : color,
  );
  return {
    colors: merge(defaultSiteStyles.colors, colors),
    text: merge(defaultSiteStyles.text, saved.text),
    links: merge(defaultSiteStyles.links, saved.links),
    fonts: saved.fonts,
    roles: saved.roles,
    dark: saved.dark,
  };
}

/** Whether these styles change anything about the template's look. */
export function stylesEdited(styles: SiteStyles) {
  return siteStylesCss(styles) !== "";
}

/** Whether a style is the template's own (which can be renamed, not removed). */
export const isBuiltInStyle = (id: string) =>
  builtInColorIds.has(id) ||
  (typePresets as readonly string[]).includes(id) ||
  id === "link";

/* CSS ---------------------------------------------------------------- */

const fallbacks: Record<FontCategory, string> = {
  "sans-serif": "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  display: "system-ui, sans-serif",
  handwriting: "cursive",
  monospace: "ui-monospace, monospace",
};
/** The font-family value for a font. */
export const fontStack = (font: Pick<SiteFont, "family" | "category">) =>
  `"${font.family}", ${fallbacks[font.category]}`;

const formats: Record<string, string> = {
  woff2: "woff2",
  woff: "woff",
  otf: "opentype",
  ttf: "truetype",
};
const formatOf = (src: string) =>
  formats[/\.(\w+)(?:\?|$)/.exec(src)?.[1] ?? ""] ?? "truetype";

function fontFaces(fonts: SiteFont[]) {
  let css = "";
  for (const font of fonts)
    for (const face of font.faces)
      css +=
        `@font-face{font-family:"${font.family}";` +
        `src:url("${face.src}") format("${formatOf(face.src)}");` +
        `font-weight:${face.weight};font-style:${face.style};font-display:swap;` +
        (face.unicodeRange ? `unicode-range:${face.unicodeRange};` : "") +
        "}";
  return css;
}

const decls = (entries: [string, string | number | undefined][]) =>
  entries
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([property, value]) => `${property}:${value};`)
    .join("");

const tabletQuery = `@container page (max-width: ${breakpointMax.tablet - 0.02}px)`;
const phoneQuery = `@container page (max-width: ${breakpointMax.phone - 0.02}px)`;
const desktopQuery = `@container page (min-width: ${breakpointMax.tablet}px)`;
// A template style's tablet size stops above phones, so its phone size stays.
const tabletOnlyQuery = `@container page (min-width: ${breakpointMax.phone}px) and (max-width: ${breakpointMax.tablet - 0.02}px)`;
/**
 * Every rule weighs nothing (`:where`), and isn't in a cascade layer: it
 * beats the template's layered CSS, and any layer's own class beats it,
 * wherever the sheets sit in the page.
 */
const within = (selector: string) => `:where(${selector})`;
const site = within(".site");
const light = within('[data-scheme="light"] .site');
const dark = within('[data-scheme="dark"] .site');

/**
 * The CSS for a set of styles: an empty string for the template's own. A
 * layer's own size or colour still wins over its style.
 */
export function siteStylesCss(styles: SiteStyles): string {
  const fonts = new Map(styles.fonts.map((font) => [font.id, font]));
  // Colours: what differs from the template, and the dark set.
  const vars: string[] = [];
  const darkVars: string[] = [];
  const lightVars: string[] = [];
  for (const color of styles.colors) {
    const name = colorVariable(color.id);
    if (builtInColorValues.get(color.id) !== color.light.toLowerCase())
      vars.push(`${name}:${color.light};`);
    if (styles.dark && color.dark) {
      darkVars.push(`${name}:${color.dark};`);
      lightVars.push(`${name}:${color.light};`);
    }
  }
  const role = (id: string) => {
    const font = fonts.get(id);
    return font ? fontStack(font) : undefined;
  };
  const displayFont = role(styles.roles.display);
  const bodyFont = role(styles.roles.body);
  if (displayFont) vars.push(`--font-display:${displayFont};`);
  if (bodyFont) vars.push(`--font-body:${bodyFont};`);
  let css = "";
  if (vars.length) css += `${site}{${vars.join("")}}`;
  if (darkVars.length) {
    const scheme = "color-scheme:dark;";
    css += `@media (prefers-color-scheme: dark){${site}{${darkVars.join("")}${scheme}}}`;
    css += `${light}{${lightVars.join("")}color-scheme:light;}`;
    css += `${dark}{${darkVars.join("")}${scheme}}`;
  }
  // Text styles: only what was set.
  let desktop = "";
  let tablet = "";
  let tabletOnly = "";
  let phone = "";
  for (const style of styles.text) {
    const selector = within(`.site .${textStyleClass(style.id)}`);
    const own = !(typePresets as readonly string[]).includes(style.id);
    const family =
      style.font === "display"
        ? "var(--font-display)"
        : style.font === "body"
          ? "var(--font-body)"
          : style.font
            ? role(style.font)
            : own
              ? "var(--font-body)"
              : undefined;
    const base = decls([
      ["font-family", family],
      [
        "font-size",
        own && style.size.desktop ? `${style.size.desktop}px` : undefined,
      ],
      ["font-weight", style.weight],
      ["line-height", style.lineHeight],
      [
        "letter-spacing",
        style.tracking === undefined ? undefined : `${style.tracking}em`,
      ],
      ["text-transform", style.case],
    ]);
    if (base) css += `${selector}{${base}}`;
    const size = (value: number | undefined) =>
      value === undefined ? "" : `${selector}{font-size:${value}px;}`;
    if (own) tablet += size(style.size.tablet);
    else {
      desktop += size(style.size.desktop);
      tabletOnly += size(style.size.tablet);
    }
    phone += size(style.size.phone);
  }
  if (desktop) css += `${desktopQuery}{${desktop}}`;
  if (tablet) css += `${tabletQuery}{${tablet}}`;
  if (tabletOnly) css += `${tabletOnlyQuery}{${tabletOnly}}`;
  if (phone) css += `${phoneQuery}{${phone}}`;
  // Link styles: the site's own on text links, the rest on layers that
  // pick them.
  for (const link of styles.links) {
    const scope =
      link.id === "link"
        ? ".site :is(p, li, blockquote, dd, td, figcaption)"
        : `.site .${linkStyleClass(link.id)}`;
    const selector = within(`${scope} a:not([class])`);
    const hovered = within(`${scope} a:not([class]):hover`);
    const rest = decls([
      ["color", link.color],
      [
        "text-decoration",
        link.underline === undefined
          ? undefined
          : link.underline === "always"
            ? "underline"
            : "none",
      ],
      ["text-underline-offset", link.underline ? "0.18em" : undefined],
      ["font-weight", link.weight],
    ]);
    const hover = decls([
      ["color", link.hover],
      ["text-decoration", link.underline === "hover" ? "underline" : undefined],
    ]);
    if (rest) css += `${selector}{${rest}}`;
    if (hover) css += `${hovered}{${hover}}`;
  }
  return fontFaces(styles.fonts) + css;
}

/* Admin and public DTOs ---------------------------------------------- */

/** Admin → the editor's Styles tab. */
export const siteStylesStateSchema = z.object({
  draft: siteStylesSchema,
  published: siteStylesSchema,
  /** The draft differs from what visitors see. */
  changed: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type SiteStylesState = z.infer<typeof siteStylesStateSchema>;

/**
 * Admin → saves the draft: the styles and, from the Styles tab, the
 * `updatedAt` of the draft the change was made on (null: no styles were
 * saved yet). A save made on an older draft than the stored one is refused
 * (409), so two admins never write over each other unseen. Left out,
 * nothing is checked (an agent's or a script's save).
 */
export const siteStylesSaveSchema = siteStylesSchema.safeExtend({
  baseUpdatedAt: z.string().datetime({ offset: true }).nullable().optional(),
});
export type SiteStylesSave = z.infer<typeof siteStylesSaveSchema>;
/** What a refused save (409) says, on the server and in the Styles tab. */
export const siteStylesConflictMessage =
  "Someone else changed the site's styles. Reload to see their version.";

/** The kinds of place a layer using a colour style can be in. */
export const siteStyleUsageKinds = [
  "page",
  "component",
  "form",
  "template",
] as const;
/** One place that uses a style: what it is, its address and its editor. */
export const siteStyleUsageSchema = z.object({
  kind: z.enum(siteStyleUsageKinds),
  id: z.string(),
  title: z.string(),
  /** Its public address, or "" when it has none of its own. */
  path: z.string(),
  /** Where an admin edits it. */
  edit: z.string(),
});
export type SiteStyleUsage = z.infer<typeof siteStyleUsageSchema>;
/**
 * Admin → where the site's own colour styles are used, by id: every place
 * whose draft or published copy has a layer naming it. A colour nothing
 * uses isn't listed. The Styles tab asks before removing one that is.
 */
export const siteStylesUsageSchema = z.object({
  colors: z.record(z.string(), z.array(siteStyleUsageSchema)),
});
export type SiteStylesUsage = z.infer<typeof siteStylesUsageSchema>;

export const googleFontInputSchema = z.object({
  family: z.string().trim().regex(fontFamilyPattern, "Use the font's name"),
  weights: z
    .array(z.number().int().min(100).max(900))
    .min(1)
    .max(9)
    .default([400, 700]),
  italic: z.boolean().default(false),
  /** For a family the picker doesn't list; else the list's own. */
  category: z.enum(fontCategories).optional(),
});
export type GoogleFontInput = z.infer<typeof googleFontInputSchema>;

/**
 * Google families the font picker suggests, with their kind and the
 * weights they have. Any other family can be typed by name.
 */
export const googleFontFamilies: readonly [
  family: string,
  category: FontCategory,
  weights: readonly number[],
][] = [
  ["Inter", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Roboto", "sans-serif", [100, 300, 400, 500, 700, 900]],
  ["Open Sans", "sans-serif", [300, 400, 500, 600, 700, 800]],
  ["Lato", "sans-serif", [100, 300, 400, 700, 900]],
  ["Montserrat", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Poppins", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["DM Sans", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Manrope", "sans-serif", [200, 300, 400, 500, 600, 700, 800]],
  ["Plus Jakarta Sans", "sans-serif", [200, 300, 400, 500, 600, 700, 800]],
  ["Work Sans", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Nunito", "sans-serif", [200, 300, 400, 500, 600, 700, 800, 900]],
  ["Raleway", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Outfit", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Space Grotesk", "sans-serif", [300, 400, 500, 600, 700]],
  ["Sora", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800]],
  ["Figtree", "sans-serif", [300, 400, 500, 600, 700, 800, 900]],
  ["Onest", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Geist", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["IBM Plex Sans", "sans-serif", [100, 200, 300, 400, 500, 600, 700]],
  ["Archivo", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Barlow", "sans-serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["Rubik", "sans-serif", [300, 400, 500, 600, 700, 800, 900]],
  ["Karla", "sans-serif", [200, 300, 400, 500, 600, 700, 800]],
  ["Mulish", "sans-serif", [200, 300, 400, 500, 600, 700, 800, 900]],
  ["Playfair Display", "serif", [400, 500, 600, 700, 800, 900]],
  ["Merriweather", "serif", [300, 400, 700, 900]],
  ["Lora", "serif", [400, 500, 600, 700]],
  ["Libre Baskerville", "serif", [400, 700]],
  ["EB Garamond", "serif", [400, 500, 600, 700, 800]],
  ["Cormorant Garamond", "serif", [300, 400, 500, 600, 700]],
  ["Fraunces", "serif", [100, 200, 300, 400, 500, 600, 700, 800, 900]],
  ["DM Serif Display", "serif", [400]],
  ["Instrument Serif", "serif", [400]],
  ["Source Serif 4", "serif", [200, 300, 400, 500, 600, 700, 800, 900]],
  ["Newsreader", "serif", [200, 300, 400, 500, 600, 700, 800]],
  ["Crimson Pro", "serif", [200, 300, 400, 500, 600, 700, 800, 900]],
  ["Bebas Neue", "display", [400]],
  ["Anton", "display", [400]],
  ["Oswald", "display", [200, 300, 400, 500, 600, 700]],
  ["Archivo Black", "display", [400]],
  ["Syne", "display", [400, 500, 600, 700, 800]],
  ["Unbounded", "display", [200, 300, 400, 500, 600, 700, 800, 900]],
  ["Righteous", "display", [400]],
  ["Abril Fatface", "display", [400]],
  [
    "Big Shoulders Display",
    "display",
    [100, 200, 300, 400, 500, 600, 700, 800, 900],
  ],
  ["Dela Gothic One", "display", [400]],
  ["Caveat", "handwriting", [400, 500, 600, 700]],
  ["Dancing Script", "handwriting", [400, 500, 600, 700]],
  ["Kalam", "handwriting", [300, 400, 700]],
  ["JetBrains Mono", "monospace", [100, 200, 300, 400, 500, 600, 700, 800]],
  ["IBM Plex Mono", "monospace", [100, 200, 300, 400, 500, 600, 700]],
  ["Space Mono", "monospace", [400, 700]],
  ["Fira Code", "monospace", [300, 400, 500, 600, 700]],
];
