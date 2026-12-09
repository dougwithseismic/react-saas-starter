/*
 * The email brand (PRD 145, part A): one design every email the product
 * sends is drawn in, account mail, the newsletter, automations and reports
 * alike. An admin sets it in Admin → Emails → Design; until then it's made
 * from the site's own styles, so a new site's emails already look like it.
 * Colours are checked for contrast here, so the form, the server and the
 * renderer agree on what reads.
 */
import { z } from "zod";
import { emailCatalogIdSchema } from "./emails.js";
import { imageAddressSchema } from "./seo.js";
import {
  defaultSiteStyles,
  type FontCategory,
  fontFamilyPattern,
  hexColorPattern,
  type SiteStyles,
} from "./site-styles.js";

/* Fonts -------------------------------------------------------------- */

/**
 * Font stacks every email client has. A web font goes first, where the
 * client can load it; the rest of the stack is what the others show.
 */
export const emailFontFallbacks = {
  system: {
    label: "System sans",
    stack:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
  },
  sans: { label: "Helvetica, Arial", stack: "Helvetica, Arial, sans-serif" },
  heavy: {
    label: "Arial Black",
    stack: "'Arial Black', 'Helvetica Neue', Arial, sans-serif",
  },
  /**
   * Heavy and narrow, the nearest the inboxes have to a condensed display
   * face such as Tanker: Impact on Windows and Macs, Avenir Next Condensed
   * Heavy on iPhones, Roboto Condensed on Android.
   */
  condensed: {
    label: "Impact (condensed)",
    stack:
      "Impact, 'AvenirNextCondensed-Heavy', 'Avenir Next Condensed', 'sans-serif-condensed', 'Arial Black', sans-serif",
  },
  wide: { label: "Verdana", stack: "Verdana, Geneva, Tahoma, sans-serif" },
  serif: {
    label: "Georgia",
    stack: "Georgia, 'Times New Roman', Times, serif",
  },
  mono: {
    label: "Monospace",
    stack: "Menlo, Consolas, 'Courier New', monospace",
  },
} as const;
export type EmailFontFallback = keyof typeof emailFontFallbacks;
const fallbackIds = Object.keys(emailFontFallbacks) as [
  EmailFontFallback,
  ...EmailFontFallback[],
];

/**
 * Where a web font's file may come from: the media library, or https. It's
 * written into the email's stylesheet, so quotes, brackets and backslashes
 * are refused: they could end the url() or the style.
 */
const fontFileSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      value === "" || /^(?:\/media\/|https:\/\/)[^\s'"()<>\\]+$/.test(value),
    "Use a font file from the media library or an https:// address",
  );

export const emailFontSchema = z.object({
  /** The family asked for first; empty uses only the fallback. */
  family: z.union([
    z.string().regex(fontFamilyPattern, "Use letters, digits and spaces"),
    z.literal(""),
  ]),
  /** The email-safe stack after it. */
  fallback: z.enum(fallbackIds),
  /** The family's file, for clients that load web fonts; empty for none. */
  src: fontFileSchema.default(""),
});
export type EmailFont = z.infer<typeof emailFontSchema>;

/** The font-family value for an email's text. */
export function emailFontStack(font: EmailFont) {
  const fallback = emailFontFallbacks[font.fallback].stack;
  return font.family ? `'${font.family}', ${fallback}` : fallback;
}

/**
 * The site template's own faces, which the server serves for emails at
 * `emailFontPath(file)` on the site's origin (Tanker under its FFL, Geist
 * under the OFL): a design naming one without a file of its own gets
 * these, so Apple Mail and the others that load web fonts show the site's
 * type. One file per weight; Latin only, the stack covering the rest.
 */
export const emailTemplateFaces: Record<
  string,
  readonly { weight: number; file: string }[]
> = {
  Tanker: [{ weight: 400, file: "tanker-400.woff2" }],
  Geist: [
    { weight: 400, file: "geist-400.woff2" },
    { weight: 500, file: "geist-500.woff2" },
    { weight: 600, file: "geist-600.woff2" },
  ],
};
/** Where the server serves a template face's file, on the site's origin. */
export const emailFontPath = (file: string) => `/api/email/fonts/${file}`;
/** A template face's file name, as the route accepts it. */
export const emailFontFiles = Object.values(emailTemplateFaces).flatMap(
  (faces) => faces.map((face) => face.file),
);

/**
 * Faces with capitals only, such as Tanker: headings set in one are set in
 * capitals, so the fallback an inbox shows in its place reads as capitals
 * too, and the smaller headings inside the words take the body's font, as
 * the site's posts do.
 */
export const emailCapsFamilies: readonly string[] = ["Tanker"];

/* The design --------------------------------------------------------- */

export const emailButtonShapes = ["square", "rounded", "pill"] as const;
export type EmailButtonShape = (typeof emailButtonShapes)[number];
export const emailButtonShapeLabels: Record<EmailButtonShape, string> = {
  square: "Square",
  rounded: "Rounded",
  pill: "Pill",
};
/** Each shape's corner, in px. */
export const emailButtonRadius: Record<EmailButtonShape, number> = {
  square: 0,
  rounded: 6,
  pill: 999,
};

export const emailSocialNetworks = {
  x: "X",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  github: "GitHub",
  bluesky: "Bluesky",
  website: "Website",
} as const;
export type EmailSocialNetwork = keyof typeof emailSocialNetworks;

export const emailDesignLimits = {
  socials: 8,
  postalAddress: 300,
  logoWidth: { min: 24, max: 240 },
} as const;

/** A six-digit colour: emails don't blend. */
const solidColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-f]{6}$/i, "Use a six-digit hex colour, like #1a2b3c")
  .transform((value) => value.toLowerCase());

export const emailDesignSchema = z.object({
  logo: z.object({
    /** A path on this site or an https:// address; empty shows the site's name. */
    src: imageAddressSchema,
    /** Its width in px; its height follows. */
    width: z
      .number()
      .int()
      .min(emailDesignLimits.logoWidth.min)
      .max(emailDesignLimits.logoWidth.max),
  }),
  colors: z.object({
    /** Buttons, and links where it reads on the card and no link colour is set. */
    accent: solidColor,
    /**
     * Links (the site's primary colour); unset, the accent where it reads
     * on the card, else the text colour, as designs saved before it.
     */
    link: solidColor.optional(),
    /** Around the card, and under the footer. */
    background: solidColor,
    /** Behind the words. */
    card: solidColor,
    text: solidColor,
  }),
  fonts: z.object({ heading: emailFontSchema, body: emailFontSchema }),
  button: z.enum(emailButtonShapes),
  footer: z.object({
    /**
     * The postal address under every email. It's the newsletter's own (the
     * law asks for one in marketing email), so Newsletter → Sending and
     * this edit the same address.
     */
    postalAddress: z
      .string()
      .trim()
      .max(emailDesignLimits.postalAddress)
      .default(""),
    socials: z
      .array(
        z.object({
          network: z.enum(
            Object.keys(emailSocialNetworks) as [
              EmailSocialNetwork,
              ...EmailSocialNetwork[],
            ],
          ),
          url: z
            .string()
            .trim()
            .max(500)
            .regex(/^https:\/\/\S+$/, "Use an https:// address"),
        }),
      )
      .max(emailDesignLimits.socials)
      .default([]),
  }),
});
export type EmailDesign = z.infer<typeof emailDesignSchema>;
export type EmailDesignInput = z.input<typeof emailDesignSchema>;

/**
 * A save of the design. The postal address is the newsletter's too, so it's
 * sent only when the admin changed it here: left out, it stays as it is, and
 * an edit made on Newsletter → Sending meanwhile isn't put back.
 */
export const emailDesignSaveSchema = emailDesignSchema.extend({
  footer: emailDesignSchema.shape.footer.extend({
    postalAddress: z
      .string()
      .trim()
      .max(emailDesignLimits.postalAddress)
      .optional(),
  }),
});
export type EmailDesignSave = z.infer<typeof emailDesignSaveSchema>;

/* Contrast ----------------------------------------------------------- */

/** A hex colour as red, green and blue, laid over white when it's see-through. */
function channels(hex: string): [number, number, number] {
  let value = hex.replace("#", "");
  if (value.length <= 4)
    value = [...value].map((digit) => digit + digit).join("");
  const at = (index: number) =>
    Number.parseInt(value.slice(index, index + 2), 16);
  const alpha = value.length === 8 ? at(6) / 255 : 1;
  return [at(0), at(2), at(4)].map((channel) =>
    Math.round(channel * alpha + 255 * (1 - alpha)),
  ) as [number, number, number];
}

const toHex = (rgb: readonly number[]) =>
  `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

/** Any hex colour as six digits, laid over white. */
export function solidHex(hex: string) {
  return hexColorPattern.test(hex) ? toHex(channels(hex)) : "#000000";
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG's contrast ratio between two colours, to two decimals as contrast
 * checkers show it.
 */
export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

/** Text reads at 4.5:1 (WCAG AA). */
export const textContrast = 4.5;

/** A colour part of the way to another. */
function mix(from: string, to: string, amount: number) {
  const a = channels(from);
  const b = channels(to);
  return toHex(
    a.map((channel, index) => channel + ((b[index] ?? 0) - channel) * amount),
  );
}

/** The quietest mix of `text` toward `ground` that still reads on it. */
function quieter(text: string, ground: string) {
  for (let amount = 0.45; amount > 0; amount -= 0.05) {
    const color = mix(text, ground, amount);
    if (contrastRatio(color, ground) >= textContrast + 0.3) return color;
  }
  return text;
}

/** `text` part of the way toward `ground`, or less while it wouldn't read. */
function softer(text: string, ground: string, amount: number) {
  for (let at = amount; at > 0; at -= 0.04) {
    const color = mix(text, ground, at);
    if (contrastRatio(color, ground) >= textContrast + 0.3) return color;
  }
  return text;
}

/** A colour as it is where it reads on `ground`, else lighter or darker until it does. */
function readableOn(color: string, ground: string) {
  if (contrastRatio(color, ground) >= textContrast) return color;
  const toward = luminance(ground) < 0.2 ? "#ffffff" : "#000000";
  for (let at = 0.1; at < 1; at += 0.1) {
    const next = mix(color, toward, at);
    if (contrastRatio(next, ground) >= textContrast) return next;
  }
  return toward;
}

/** Whichever of white or the text colour reads better on the accent. */
function labelOn(accent: string, text: string) {
  return contrastRatio("#ffffff", accent) >= contrastRatio(text, accent)
    ? "#ffffff"
    : text;
}

/**
 * Dark mode's colours, the site's own night: clients that follow the
 * reader's setting get these. The accent and its label stay, so buttons
 * look the same.
 */
const dark = {
  /** Night, around the card. */
  background: "#0b1226",
  /** Deep ink, behind the words. */
  card: "#1c2440",
  text: "#ffffff",
  /** Slate, for rules. */
  border: "#2a3350",
} as const;

/** Every colour an email uses, worked out from the design's own. */
export function emailPalette(design: EmailDesign) {
  const { accent, background, card, text } = design.colors;
  const own = design.colors.link;
  const link =
    own && contrastRatio(own, card) >= textContrast
      ? own
      : contrastRatio(accent, card) >= textContrast
        ? accent
        : text;
  return {
    accent,
    background,
    card,
    text,
    /** The words on a button. */
    label: labelOn(accent, text),
    /**
     * Links: the design's link colour, else the accent where it reads on
     * the card, else the text's colour.
     */
    link,
    /** Links on the background's ground: the link colour, made to read there. */
    backgroundLink: link === text ? text : readableOn(link, background),
    /** Paragraphs: the text a little quieter, as the site's body copy is its ink at 72%. */
    body: softer(text, card, 0.28),
    /** Notes and captions on the card. */
    muted: quieter(text, card),
    /** The footer, on the background. */
    footer: quieter(text, background),
    /** Hairlines: the site's stroke on its ink and white. */
    border: mix(text, card, 0.875),
    /** A tint of the text on the card: quotes, code and boxes set off. */
    tint: mix(text, card, 0.955),
    dark: {
      ...dark,
      body: softer(dark.text, dark.card, 0.2),
      muted: quieter(dark.text, dark.card),
      footer: quieter(dark.text, dark.background),
      link: link === text ? dark.text : readableOn(link, dark.card),
      tint: dark.background,
    },
  };
}
export type EmailPalette = ReturnType<typeof emailPalette>;

export type EmailDesignProblem = {
  field: keyof EmailDesign["colors"];
  message: string;
};

const ratio = (value: number) => `${value.toFixed(2).replace(/\.?0+$/, "")}:1`;

/**
 * Why the design's colours don't read, field by field; empty when they
 * do. Dark mode's colours are the renderer's own and always pass.
 */
export function emailDesignProblems(design: EmailDesign): EmailDesignProblem[] {
  const { accent, background, card, text } = design.colors;
  const problems: EmailDesignProblem[] = [];
  const onCard = contrastRatio(text, card);
  if (onCard < textContrast)
    problems.push({
      field: "text",
      message: `Text on the card is ${ratio(onCard)}; it needs 4.5:1 to read. Pick a text colour further from the card's.`,
    });
  const onBackground = contrastRatio(text, background);
  if (onBackground < textContrast)
    problems.push({
      field: "background",
      message: `The footer's text on the background is ${ratio(onBackground)}; it needs 4.5:1. Pick a background further from the text colour.`,
    });
  if (design.colors.link) {
    const onLink = contrastRatio(design.colors.link, card);
    if (onLink < textContrast)
      problems.push({
        field: "link",
        message: `Links on the card are ${ratio(onLink)}; they need 4.5:1. Pick a link colour further from the card's.`,
      });
  }
  const label = labelOn(accent, text);
  const onAccent = contrastRatio(label, accent);
  if (onAccent < textContrast)
    problems.push({
      field: "accent",
      message: `A button's words on this accent are ${ratio(onAccent)} at best (${label === "#ffffff" ? "white" : "in the text colour"}); they need 4.5:1. Pick a darker or a lighter accent.`,
    });
  return problems;
}

/* From the site's styles --------------------------------------------- */

/**
 * A logo this wide or narrower is a mark (an app icon), drawn with the
 * site's name beside it as the site's header draws its own; a wider one is
 * a wordmark, drawn alone.
 */
export const emailLogoMarkWidth = 28;
export const emailLogoMarkMax = 48;

const categoryFallback: Record<FontCategory, EmailFontFallback> = {
  "sans-serif": "system",
  serif: "serif",
  display: "heavy",
  handwriting: "system",
  monospace: "mono",
};

/**
 * The template's colours (kit/site.css), which pass: the yellow accent its
 * main buttons are filled with, the primary blue that marks its links, its
 * card grey around a white page, and its ink.
 */
const templateColors = {
  accent: "#ffe270",
  link: "#2f6bff",
  background: "#f5f6f8",
  card: "#ffffff",
  text: "#141b33",
} as const;

/** The template's own faces when a role has no font: Tanker and Geist. */
const templateFonts = {
  heading: { family: "Tanker", fallback: "condensed", src: "" },
  body: { family: "Geist", fallback: "system", src: "" },
} satisfies Record<"heading" | "body", EmailFont>;

function fontOf(
  styles: SiteStyles,
  role: "display" | "body",
  template: EmailFont,
): EmailFont {
  const font = styles.fonts.find((each) => each.id === styles.roles[role]);
  if (!font) return template;
  // The regular weight, else the first face: one file is enough for email.
  const face =
    font.faces.find(
      (each) => each.style === "normal" && String(each.weight).startsWith("4"),
    ) ?? font.faces[0];
  // A file the email's stylesheet can't carry is left out: the fallback shows.
  const src = fontFileSchema.safeParse(face?.src ?? "");
  return {
    family: fontFamilyPattern.test(font.family) ? font.family : "",
    fallback: categoryFallback[font.category],
    src: src.success && fontFamilyPattern.test(font.family) ? src.data : "",
  };
}

/**
 * The design a site's styles make: its accent for buttons (pills, as the
 * site's are), its primary colour for links, its ink for text, its page and
 * card colours, its heading and body fonts, and its icon as a mark beside
 * its name. Colours that wouldn't read fall back to the template's, so the
 * starting point always passes.
 */
export function emailDesignFromSite(
  styles: SiteStyles,
  site: { logo?: string; postalAddress?: string } = {},
): EmailDesign {
  const color = (id: string, fallback: string) => {
    const found = styles.colors.find((each) => each.id === id);
    return solidHex(found?.light ?? fallback);
  };
  const colors = {
    accent: color("accent", templateColors.accent),
    link: color("primary", templateColors.link),
    background: color("card", templateColors.background),
    card: color("page", templateColors.card),
    text: color("neutral", templateColors.text),
  };
  const design: EmailDesign = {
    logo: { src: site.logo ?? "", width: emailLogoMarkWidth },
    colors,
    fonts: {
      heading: fontOf(styles, "display", templateFonts.heading),
      body: fontOf(styles, "body", templateFonts.body),
    },
    button: "pill",
    footer: { postalAddress: site.postalAddress ?? "", socials: [] },
  };
  return emailDesignProblems(design).length
    ? { ...design, colors: { ...templateColors } }
    : design;
}

/** The design before anything is known about the site: the template's. */
export const defaultEmailDesign: EmailDesign =
  emailDesignFromSite(defaultSiteStyles);

/** A value as an object's fields, or none. */
const fieldsOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** One part of a stored design, or the default's when it doesn't parse. */
function partOf<T>(schema: z.ZodType<T>, stored: unknown, fallback: T): T {
  const parsed = schema.safeParse(stored);
  return parsed.success ? parsed.data : fallback;
}

/**
 * A stored design over the defaults, field by field: a field that doesn't
 * parse any more is the default's and the rest stay, so an email always
 * renders and one bad field doesn't undo the others. A logo and a font are
 * each one field. Colours that no longer read together are all the
 * default's.
 */
export function resolveEmailDesign(
  stored: unknown,
  defaults: EmailDesign,
): EmailDesign {
  const whole = emailDesignSchema.safeParse(stored);
  if (whole.success) return whole.data;
  const value = fieldsOf(stored);
  const colors = fieldsOf(value.colors);
  // Colours that are there but don't name a link colour were saved before
  // there was one, and keep drawing links as they did.
  const link =
    value.colors && typeof value.colors === "object"
      ? Object.hasOwn(colors, "link")
        ? partOf(solidColor, colors.link, defaults.colors.link ?? "")
        : undefined
      : defaults.colors.link;
  const fonts = fieldsOf(value.fonts);
  const footer = fieldsOf(value.footer);
  const shape = emailDesignSchema.shape;
  const color = (name: "accent" | "background" | "card" | "text") =>
    partOf(solidColor, colors[name], defaults.colors[name]);
  const design: EmailDesign = {
    logo: partOf(shape.logo, value.logo, defaults.logo),
    colors: {
      accent: color("accent"),
      ...(link ? { link } : {}),
      background: color("background"),
      card: color("card"),
      text: color("text"),
    },
    fonts: {
      heading: partOf(emailFontSchema, fonts.heading, defaults.fonts.heading),
      body: partOf(emailFontSchema, fonts.body, defaults.fonts.body),
    },
    button: partOf(shape.button, value.button, defaults.button),
    footer: {
      postalAddress: partOf(
        shape.footer.shape.postalAddress,
        footer.postalAddress,
        defaults.footer.postalAddress,
      ),
      socials: partOf(
        shape.footer.shape.socials,
        footer.socials,
        defaults.footer.socials,
      ),
    },
  };
  return emailDesignProblems(design).length
    ? { ...design, colors: defaults.colors }
    : design;
}

/* The admin's API ---------------------------------------------------- */

export const emailDesignStateSchema = z.object({
  /** What every email is drawn with now. */
  design: emailDesignSchema,
  /** What the site's styles make: the starting point, and Reset's. */
  fromSite: emailDesignSchema,
  /** Whether an admin saved one; false while it follows the site. */
  saved: z.boolean(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export type EmailDesignState = z.infer<typeof emailDesignStateSchema>;

export const emailDesignPreviewSchema = z.object({
  design: emailDesignSchema,
  /** Which email to draw it on; a sign-in link unless told. */
  sample: emailCatalogIdSchema.optional(),
});
