// Translated newsletter posts (PRD 100, part C2), through PRD 54's
// languages. A post's own words (title, subtitle, the body, the part below
// the paywall break, the search title and description) get a translation
// per site language, a draft until a person publishes it, served at
// `/<language>/newsletter/<slug>`. The cover, authors, topics, the break's
// lock and the date stay the original's, and the part below the break goes
// only to a reader who passes the lock, in every language. Emails go out
// in the default language: subscribers have no language yet. Agents
// translate through get_post_text and save_post_translation; the server
// calls no model.

import { z } from "zod";
import { inLanguage } from "./answer-translations.js";
import { plainEmailMarkdown } from "./email-cards.js";
import { siteLanguageCodeSchema } from "./languages.js";
import { unsafeMarkdownLink } from "./markdown.js";
import { newsletterLimits } from "./newsletter.js";
import { type PostCard, type PublicPost, postPath } from "./newsletter-site.js";
import type { PageAlternate } from "./pages.js";

/** A post's address in a language: `/fr/newsletter/launch-notes`. */
export const localisedPostPath = (language: string | null, slug: string) =>
  inLanguage(language, postPath(slug));

/**
 * A newsletter address in each of its languages, the default first, for
 * hreflang and the switcher; none when it's only in the default.
 */
export function newsletterAlternates(
  path: string,
  defaultLanguage: string,
  languages: readonly string[],
): PageAlternate[] | undefined {
  if (!languages.length) return undefined;
  return [
    { language: defaultLanguage, path, isDefault: true },
    ...languages.map((language) => ({
      language,
      path: inLanguage(language, path),
      isDefault: false,
    })),
  ];
}

/* The post's own words ----------------------------------------------------- */

/** The words a translation carries, in the order the post shows them. */
export const postTextKeys = [
  "title",
  "subtitle",
  "body",
  "paidBody",
  "seoTitle",
  "seoDescription",
] as const;
export type PostTextKey = (typeof postTextKeys)[number];

export const postTextLabels: Record<PostTextKey, string> = {
  title: "Title",
  subtitle: "Subtitle",
  body: "Body (Markdown)",
  paidBody: "Below the paywall break (Markdown)",
  seoTitle: "Search title",
  seoDescription: "Search description",
};

const markdownKeys: ReadonlySet<string> = new Set(["body", "paidBody"]);

export type PostTextField = { key: PostTextKey; label: string; text: string };

/** A post's words as fields to translate; an empty one has nothing to translate. */
export function postTextFields(post: {
  title: string;
  subtitle: string;
  body: string;
  paidBody: string;
  seoTitle: string;
  seoDescription: string;
}): PostTextField[] {
  return postTextKeys
    .map((key) => ({ key, label: postTextLabels[key], text: post[key] }))
    .filter((field) => field.text !== "");
}

const originalLimits: Record<PostTextKey, number> = {
  title: newsletterLimits.title,
  subtitle: newsletterLimits.subtitle,
  body: newsletterLimits.body,
  paidBody: newsletterLimits.body,
  seoTitle: newsletterLimits.seoTitle,
  seoDescription: newsletterLimits.seoDescription,
};

/** Each field's longest translation: its original's limit, a little over for longer languages. */
export function postTextLimit(key: string) {
  const limit =
    originalLimits[key as PostTextKey] ?? newsletterLimits.seoDescription;
  return Math.ceil(limit * 1.5);
}

export type PostTranslationFields = Partial<Record<string, string>>;

const picker =
  (fields: PostTranslationFields) => (key: PostTextKey, original: string) => {
    const text = fields[key];
    return typeof text === "string" && text.trim() ? text : original;
  };

/**
 * The post in a language: each field its translation has, the original's
 * where it has none. The part below the break is translated only when the
 * reader already has it: a sealed post stays sealed, with nothing of the
 * translation's paid part in it.
 */
export function translatePost(
  post: PublicPost,
  fields: PostTranslationFields,
  language: string,
): PublicPost {
  const pick = picker(fields);
  return {
    ...post,
    title: pick("title", post.title),
    subtitle: pick("subtitle", post.subtitle),
    // A translation keeps the email's blocks; the site reads them as links.
    body: plainEmailMarkdown(pick("body", post.body)),
    paidBody:
      post.paidBody === null
        ? null
        : plainEmailMarkdown(pick("paidBody", post.paidBody)),
    seoTitle: pick("seoTitle", post.seoTitle),
    seoDescription: pick("seoDescription", post.seoDescription),
    path: localisedPostPath(language, post.slug),
    // A designed post's (PRD 146, part C) translated words are Markdown:
    // its translation reads them rather than the design's own language.
    ...(post.design && fields.body?.trim() ? { design: null } : {}),
  };
}

/** An archive card in a language: its title, subtitle and address. */
export function translatePostCard(
  card: PostCard,
  fields: PostTranslationFields,
  language: string,
): PostCard {
  const pick = picker(fields);
  return {
    ...card,
    title: pick("title", card.title),
    subtitle: pick("subtitle", card.subtitle),
    path: localisedPostPath(language, card.slug),
  };
}

/** The original's fields that changed since the translation was made. */
export function outdatedPostKeys(
  source: PostTranslationFields,
  original: readonly PostTextField[],
) {
  return original
    .filter((field) => field.key in source && source[field.key] !== field.text)
    .map((field) => field.key);
}

/**
 * A field's text, refused when it's too long or a Markdown field links
 * somewhere unsafe (a script, a data address).
 */
export function postTranslationIssue(key: string, text: string) {
  if (!(postTextKeys as readonly string[]).includes(key))
    return `"${key}" isn't one of the post's fields. Read them with get_post_text.`;
  if (text.length > postTextLimit(key))
    return `"${key}" is longer than ${postTextLimit(key)} characters.`;
  const unsafe = markdownKeys.has(key) ? unsafeMarkdownLink(text) : null;
  return unsafe ? `"${key}": ${unsafe}` : null;
}

/* The API ----------------------------------------------------------------- */

export const postTranslationSummarySchema = z.object({
  language: siteLanguageCodeSchema,
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  /** Fields with a translation, of the post's fields. */
  translated: z.number().int(),
  total: z.number().int(),
  outdated: z.array(z.string()),
  draftedByAgent: z.boolean(),
  path: z.string(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type PostTranslationSummary = z.infer<
  typeof postTranslationSummarySchema
>;

export const postTranslationListSchema = z.object({
  defaultLanguage: z.string(),
  languages: z.array(siteLanguageCodeSchema),
  translations: z.array(postTranslationSummarySchema),
});
export type PostTranslationList = z.infer<typeof postTranslationListSchema>;

export const postTranslationSchema = postTranslationSummarySchema.extend({
  postId: z.string(),
  /** The post's words now, each with its translation's. */
  fields: z.array(
    z.object({
      key: z.enum(postTextKeys),
      label: z.string(),
      original: z.string(),
      text: z.string(),
      max: z.number().int(),
    }),
  ),
  baseUpdatedAt: z.string(),
});
export type PostTranslation = z.infer<typeof postTranslationSchema>;

export const postTranslationSaveSchema = z.object({
  fields: z.record(z.string(), z.string()),
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type PostTranslationSave = z.infer<typeof postTranslationSaveSchema>;

export const postTranslationPublishSchema = z.object({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

/** The archive in a language, for its Load more. */
export const translatedArchiveParamsSchema = z.object({
  language: siteLanguageCodeSchema,
});

/* Translating with an agent ------------------------------------------- */

export const postTextInputSchema = z.object({
  postId: z
    .string()
    .min(1)
    .max(200)
    .describe("The post's id, from draft_post or Admin → Newsletter"),
  language: siteLanguageCodeSchema.describe(
    "The language to translate into: one of the site's other languages.",
  ),
});
export const postTranslationToolSchema = z.object({
  postId: postTextInputSchema.shape.postId,
  language: postTextInputSchema.shape.language,
  fields: z
    .array(
      z
        .object({
          key: z.enum(postTextKeys),
          text: z.string().max(postTextLimit("body")),
        })
        .strict(),
    )
    .min(1)
    .max(postTextKeys.length)
    .describe("Each field's key from get_post_text, with its translation."),
  baseUpdatedAt: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe("From get_post_text, unchanged."),
});

export const postTranslationInstructions = [
  "Translate each field's text into the target language and send it back with the same key.",
  "Leave out fields that need no change; keys you don't send keep their translation.",
  "The body and the part below the paywall break are Markdown: keep link and image addresses exactly as they are, and add no links the original doesn't have.",
  "Don't translate brand, product or people's names.",
  "Send baseUpdatedAt back unchanged. Saving writes the translation's draft; a person publishes it. Emails still go out in the site's default language.",
].join(" ");
