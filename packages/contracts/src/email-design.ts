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
    /** Buttons, and links where it reads on the card. */
    accent: solidColor,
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

/** Whichever of white or the text colour reads better on the accent. */
function labelOn(accent: string, text: string) {
  return contrastRatio("#ffffff", accent) >= contrastRatio(text, accent)
    ? "#ffffff"
    : text;
}

/**
 * Dark mode's colours: clients that follow the reader's setting get these.
 * The accent and its label stay, so buttons look the same.
 */
const dark = {
  background: "#111318",
  card: "#1c1f26",
  text: "#eceef2",
  border: "#2e333d",
} as const;

/** Every colour an email uses, worked out from the design's four. */
export function emailPalette(design: EmailDesign) {
  const { accent, background, card, text } = design.colors;
  const darkLink =
    contrastRatio(accent, dark.card) >= textContrast ? accent : dark.text;
  return {
    accent,
    background,
    card,
    text,
    /** The words on a button. */
    label: labelOn(accent, text),
    /** Links: the accent where it reads on the card, else the text's colour. */
    link: contrastRatio(accent, card) >= textContrast ? accent : text,
    /** Notes and captions on the card. */
    muted: quieter(text, card),
    /** The footer, on the background. */
    footer: quieter(text, background),
    border: mix(text, card, 0.85),
    dark: {
      ...dark,
      muted: quieter(dark.text, dark.card),
      footer: quieter(dark.text, dark.background),
      link: darkLink,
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

const categoryFallback: Record<FontCategory, EmailFontFallback> = {
  "sans-serif": "system",
  serif: "serif",
  display: "heavy",
  handwriting: "system",
  monospace: "mono",
};

/** The template's colours (kit/site.css), which pass. */
const templateColors = {
  accent: "#2f6bff",
  background: "#f5f6f8",
  card: "#ffffff",
  text: "#141b33",
} as const;

/** The template's own faces when a role has no font: Tanker and Geist. */
const templateFonts = {
  heading: { family: "Tanker", fallback: "heavy", src: "" },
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
 * The design a site's styles make: its primary colour for buttons, its ink
 * for text, its page and card colours, its heading and body fonts. Colours
 * that wouldn't read fall back to the template's, so the starting point
 * always passes.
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
    accent: color("primary", templateColors.accent),
    background: color("card", templateColors.background),
    card: color("page", templateColors.card),
    text: color("neutral", templateColors.text),
  };
  const design: EmailDesign = {
    logo: { src: site.logo ?? "", width: 120 },
    colors,
    fonts: {
      heading: fontOf(styles, "display", templateFonts.heading),
      body: fontOf(styles, "body", templateFonts.body),
    },
    button: "rounded",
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
  const fonts = fieldsOf(value.fonts);
  const footer = fieldsOf(value.footer);
  const shape = emailDesignSchema.shape;
  const color = (name: keyof EmailDesign["colors"]) =>
    partOf(solidColor, colors[name], defaults.colors[name]);
  const design: EmailDesign = {
    logo: partOf(shape.logo, value.logo, defaults.logo),
    colors: {
      accent: color("accent"),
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
