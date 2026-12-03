// Localised site pages (PRD 54). The site has a default language, served at
// today's addresses, and any number of other languages, each served under
// its own prefix: `/fr/pricing` is the French copy of `/pricing`. A
// translation is a copy of a page's content in one language, edited in the
// page editor and published like a page.

import { z } from "zod";
import {
  type PageAlternate,
  pageContentInputSchema,
  pageContentSchema,
  pageLimits,
  pageStatusSchema,
} from "./pages.js";
import { homeSlug, pagePath } from "./site.js";

/**
 * The languages a site can offer. `code` is the address prefix, `tag` the
 * BCP 47 tag for `lang` and `hreflang`, and every tag is a locale Stripe
 * Checkout speaks, so a visitor's language reaches checkout unchanged. `og`
 * is the Open Graph locale (`ll_CC`).
 */
export const siteLanguages = [
  { code: "en", tag: "en", og: "en_US", name: "English", native: "English" },
  {
    code: "en-gb",
    tag: "en-GB",
    og: "en_GB",
    name: "English (UK)",
    native: "English (UK)",
  },
  { code: "fr", tag: "fr", og: "fr_FR", name: "French", native: "Français" },
  {
    code: "fr-ca",
    tag: "fr-CA",
    og: "fr_CA",
    name: "French (Canada)",
    native: "Français (Canada)",
  },
  { code: "de", tag: "de", og: "de_DE", name: "German", native: "Deutsch" },
  { code: "es", tag: "es", og: "es_ES", name: "Spanish", native: "Español" },
  {
    code: "es-419",
    tag: "es-419",
    og: "es_LA",
    name: "Spanish (Latin America)",
    native: "Español (Latinoamérica)",
  },
  { code: "it", tag: "it", og: "it_IT", name: "Italian", native: "Italiano" },
  {
    code: "pt",
    tag: "pt",
    og: "pt_PT",
    name: "Portuguese",
    native: "Português",
  },
  {
    code: "pt-br",
    tag: "pt-BR",
    og: "pt_BR",
    name: "Portuguese (Brazil)",
    native: "Português (Brasil)",
  },
  { code: "nl", tag: "nl", og: "nl_NL", name: "Dutch", native: "Nederlands" },
  { code: "sv", tag: "sv", og: "sv_SE", name: "Swedish", native: "Svenska" },
  { code: "da", tag: "da", og: "da_DK", name: "Danish", native: "Dansk" },
  {
    code: "nb",
    tag: "nb",
    og: "nb_NO",
    name: "Norwegian",
    native: "Norsk bokmål",
  },
  { code: "fi", tag: "fi", og: "fi_FI", name: "Finnish", native: "Suomi" },
  { code: "pl", tag: "pl", og: "pl_PL", name: "Polish", native: "Polski" },
  { code: "cs", tag: "cs", og: "cs_CZ", name: "Czech", native: "Čeština" },
  { code: "ro", tag: "ro", og: "ro_RO", name: "Romanian", native: "Română" },
  { code: "hu", tag: "hu", og: "hu_HU", name: "Hungarian", native: "Magyar" },
  { code: "el", tag: "el", og: "el_GR", name: "Greek", native: "Ελληνικά" },
  { code: "tr", tag: "tr", og: "tr_TR", name: "Turkish", native: "Türkçe" },
  { code: "ru", tag: "ru", og: "ru_RU", name: "Russian", native: "Русский" },
  { code: "ja", tag: "ja", og: "ja_JP", name: "Japanese", native: "日本語" },
  { code: "ko", tag: "ko", og: "ko_KR", name: "Korean", native: "한국어" },
  {
    code: "zh",
    tag: "zh",
    og: "zh_CN",
    name: "Chinese (Simplified)",
    native: "简体中文",
  },
  {
    code: "zh-tw",
    tag: "zh-TW",
    og: "zh_TW",
    name: "Chinese (Traditional)",
    native: "繁體中文",
  },
  {
    code: "id",
    tag: "id",
    og: "id_ID",
    name: "Indonesian",
    native: "Bahasa Indonesia",
  },
  {
    code: "vi",
    tag: "vi",
    og: "vi_VN",
    name: "Vietnamese",
    native: "Tiếng Việt",
  },
  { code: "th", tag: "th", og: "th_TH", name: "Thai", native: "ไทย" },
] as const;
export type SiteLanguage = (typeof siteLanguages)[number];
export type SiteLanguageCode = SiteLanguage["code"];

const languageCodes = siteLanguages.map((language) => language.code) as [
  SiteLanguageCode,
  ...SiteLanguageCode[],
];
export const siteLanguageCodeSchema = z.enum(languageCodes, {
  error: "Choose a language from the list",
});

/** The language a code names, or undefined for a code we don't offer. */
export function siteLanguage(code: string | null | undefined) {
  if (!code) return undefined;
  const lower = code.toLowerCase();
  return siteLanguages.find((language) => language.code === lower);
}

/** The BCP 47 tag for `lang` and `hreflang`; the code itself if unknown. */
export function languageTag(code: string) {
  return siteLanguage(code)?.tag ?? code;
}

/** The Open Graph locale for `og:locale`, such as "fr_FR" or "es_LA". */
export function ogLocale(code: string | null | undefined) {
  return siteLanguage(code)?.og;
}

/**
 * The Stripe Checkout locale for a visitor's language, or undefined so
 * Stripe picks one from the browser ("auto").
 */
export function stripeLocale(code: string | null | undefined) {
  return siteLanguage(code)?.tag;
}

/** The address of a page in a language: `/fr` for home, `/fr/pricing`. */
export function localisedPath(language: string | null, slug: string) {
  if (!language) return pagePath(slug);
  return slug === homeSlug ? `/${language}` : `/${language}/${slug}`;
}

/**
 * Splits a public address into its language prefix and the page address
 * under it, when the prefix is one of the site's other languages.
 */
export function splitLanguage(path: string, languages: readonly string[]) {
  const clean = path.replace(/^\/+/, "");
  const [first = "", ...rest] = clean.split("/");
  const code = first.toLowerCase();
  if (code && languages.includes(code))
    return { language: code, path: `/${rest.join("/")}` };
  return { language: null, path };
}

/**
 * Every language a page is published in, the default first, for the
 * switcher and hreflang. `languages` are the site's other languages the
 * page has a published translation in, in the site's order.
 */
export function pageAlternates(
  slug: string,
  defaultLanguage: string,
  languages: readonly string[],
): PageAlternate[] {
  return [
    { language: defaultLanguage, path: pagePath(slug), isDefault: true },
    ...languages.map((language) => ({
      language,
      path: localisedPath(language, slug),
      isDefault: false,
    })),
  ];
}

/**
 * The `hreflang` links for a page's languages: one per language, then
 * `x-default` (the default language, for visitors in any other), in the
 * same order in the head and the sitemap. None for a single language.
 */
export function hreflangLinks(alternates: readonly PageAlternate[]) {
  if (alternates.length < 2) return [];
  const fallback = alternates.find((alternate) => alternate.isDefault);
  return [
    ...alternates.map((alternate) => ({
      hreflang: languageTag(alternate.language),
      path: alternate.path,
    })),
    ...(fallback ? [{ hreflang: "x-default", path: fallback.path }] : []),
  ];
}

/** Admin → Site settings → Languages. */
export const siteLanguagesInputSchema = z
  .object({
    defaultLanguage: siteLanguageCodeSchema,
    // The site's other languages, in the order the switcher lists them.
    languages: z.array(siteLanguageCodeSchema).max(20),
  })
  .refine((value) => new Set(value.languages).size === value.languages.length, {
    message: "List each language once",
    path: ["languages"],
  })
  .refine((value) => !value.languages.includes(value.defaultLanguage), {
    message: "The default language is already served at your addresses",
    path: ["languages"],
  });
export type SiteLanguagesInput = z.infer<typeof siteLanguagesInputSchema>;
export const siteLanguagesSchema = z.object({
  defaultLanguage: siteLanguageCodeSchema,
  languages: z.array(siteLanguageCodeSchema),
  updatedAt: z.string().nullable(),
});
export type SiteLanguages = z.infer<typeof siteLanguagesSchema>;
export const defaultSiteLanguages: SiteLanguagesInput = {
  defaultLanguage: "en",
  languages: [],
};

/** A page's translation into one language, as the admin list shows it. */
export const pageTranslationSummarySchema = z.object({
  pageId: z.string(),
  language: siteLanguageCodeSchema,
  title: z.string(),
  status: pageStatusSchema,
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type PageTranslationSummary = z.infer<
  typeof pageTranslationSummarySchema
>;
export const pageTranslationSchema = pageTranslationSummarySchema.extend({
  description: z.string(),
  content: pageContentSchema,
});
export type PageTranslation = z.infer<typeof pageTranslationSchema>;
export const pageTranslationListSchema = z.object({
  translations: z.array(pageTranslationSummarySchema),
});
export const pageTranslationCreateSchema = z.object({
  language: siteLanguageCodeSchema,
});
/**
 * A change to a translation's draft. `baseUpdatedAt` works as a page's
 * does: a draft saved elsewhere since is refused with CONFLICT.
 */
export const pageTranslationUpdateSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(pageLimits.title),
    description: z.string().trim().max(pageLimits.description),
    content: pageContentInputSchema,
  })
  .partial()
  .extend({ baseUpdatedAt: z.string().datetime({ offset: true }).optional() })
  .refine(
    ({ baseUpdatedAt: _, ...change }) => Object.keys(change).length > 0,
    "Nothing to change",
  );
export type PageTranslationUpdate = z.infer<typeof pageTranslationUpdateSchema>;

/**
 * A translation's publish. `baseUpdatedAt`, the draft the editor holds: a
 * draft saved elsewhere since is refused with CONFLICT, not published
 * unseen.
 */
export const pageTranslationPublishSchema = z.object({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type PageTranslationPublish = z.infer<
  typeof pageTranslationPublishSchema
>;

/*
 * Translating with an agent. A connected agent (Claude Code, a desktop
 * assistant) reads a page's words with get_page_text and saves its
 * translation with save_page_translation; the server calls no model. Only
 * text moves, keyed by node and prop path (see text-fields.ts), so a
 * translation can't move, add or drop a block, a link or an image.
 */
export const translationLimits = {
  /** Text fields per page, the title and description included. */
  fields: 800,
  /** Characters per field. */
  text: pageLimits.markdown,
} as const;

/** The page's own title and description, as fields under keys no block has. */
export const translationHeadKeys = {
  title: "@title",
  description: "@description",
} as const;

export const pageTextInputSchema = z
  .object({
    pageId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "The page's id; needed for the header, footer and not-found page",
      ),
    path: z
      .string()
      .min(1)
      .max(300)
      .optional()
      .describe('The page\'s address, e.g. "/pricing" (see list_site_pages)'),
    language: siteLanguageCodeSchema
      .optional()
      .describe(
        "The language to translate into, one of the site's other languages; leave it out (or give the default language) to read the page's sections for writing a test",
      ),
  })
  .strict()
  .refine((value) => value.pageId || value.path, {
    message: "Give the page's id or its address",
  });
export type PageTextInput = z.infer<typeof pageTextInputSchema>;

export const pageTranslationSaveSchema = z
  .object({
    pageId: z.string().min(1).max(200).describe("The page's id"),
    language: siteLanguageCodeSchema,
    fields: z
      .array(
        z
          .object({
            key: z.string().min(1).max(300),
            text: z.string().max(translationLimits.text),
          })
          .strict(),
      )
      .min(1)
      .max(translationLimits.fields)
      .describe("The translated fields, by the keys get_page_text returned"),
    baseUpdatedAt: z
      .string()
      .max(40)
      .nullable()
      .describe(
        "The baseUpdatedAt get_page_text returned (null when there was no translation yet)",
      ),
  })
  .strict();
export type PageTranslationSave = z.infer<typeof pageTranslationSaveSchema>;

export const translationInstructions = [
  "Translate each field's text into the target language and send it back with the same key.",
  "Keep every key; leave out fields that need no change.",
  "Keep Markdown link and image addresses exactly as they are: translate the link text, never the URL.",
  'A field with format "markdown" is inline Markdown (**bold**, *italic*, `code`, [words](/address)): keep its marks around the words they belong to. Other fields are plain text.',
  "Keep plan tokens such as {plan.team.price} exactly as they are: the page fills in the plan's price or limit from billing.",
  "Don't translate brand, product or people's names.",
  "Keep the tone and roughly the length; button labels stay short.",
  "Send baseUpdatedAt back unchanged. Saving writes the translation's draft; a person publishes it.",
].join(" ");
