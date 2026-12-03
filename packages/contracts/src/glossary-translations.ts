// Translated glossary terms (PRD 96, part B), following PRD 60's answers. A
// term's translation sits beside the original: its own name, aliases, short
// definition and explanation in one of the site's other languages, a draft
// until a person publishes it, served at `/<language>/glossary/<slug>`. The
// address, topics, author, sources, related answers and next step stay the
// original's. Mentions on a page in that language link to the terms
// translated into it. Agents translate through get_glossary_term_text and
// save_glossary_term_translation; the server calls no model.

import { z } from "zod";
import { answerStatusSchema } from "./answers.js";
import {
  glossaryAliasesSchema,
  glossaryLimits,
  glossaryPublishIssues,
  termKey,
} from "./glossary.js";
import { siteLanguageCodeSchema } from "./languages.js";
import { checkMarkdownLinks } from "./markdown.js";

/** The words a translation carries, in the order an agent reads them. */
export const glossaryTextKeys = [
  "name",
  "aliases",
  "shortDefinition",
  "body",
] as const;
export const glossaryTextKeySchema = z.enum(glossaryTextKeys);
export type GlossaryTextKey = z.infer<typeof glossaryTextKeySchema>;
export const glossaryTextLabels: Record<GlossaryTextKey, string> = {
  name: "Name (the page's title)",
  aliases: "Also known as (abbreviations and synonyms, one per item)",
  shortDefinition:
    "Short definition (search results, assistants and the hover card quote it)",
  body: "Explanation (Markdown)",
};

export const glossaryWordsSchema = z.object({
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  body: z.string(),
});
export type GlossaryWords = z.infer<typeof glossaryWordsSchema>;

/** Whether one field reads the same in both. */
export const sameGlossaryField = (
  a: GlossaryWords,
  b: GlossaryWords,
  key: GlossaryTextKey,
) =>
  key === "aliases"
    ? a.aliases.length === b.aliases.length &&
      a.aliases.every((alias, index) => alias === b.aliases[index])
    : a[key] === b[key];

/** The original's words that changed since a translation was made. */
export function glossaryOutdatedKeys(
  source: GlossaryWords,
  original: GlossaryWords,
) {
  return glossaryTextKeys.filter(
    (key) => !sameGlossaryField(source, original, key),
  );
}

/** Whether a translation still reads exactly like the original. */
export const sameGlossaryWords = (a: GlossaryWords, b: GlossaryWords) =>
  glossaryTextKeys.every((key) => sameGlossaryField(a, b, key));

/**
 * What a translation needs before it can go live: a name and a short
 * definition, as the original does, and aliases that aren't its own name.
 */
export function glossaryTranslationIssues(words: GlossaryWords) {
  const issues = glossaryPublishIssues(words);
  const name = termKey(words.name);
  if (name && words.aliases.some((alias) => termKey(alias) === name))
    issues.push("An alias repeats the name");
  return issues;
}

/** A term's translation into one language, as the admin lists it. */
export const glossaryTranslationSummarySchema = z.object({
  termId: z.string(),
  language: siteLanguageCodeSchema,
  name: z.string(),
  status: answerStatusSchema,
  hasUnpublishedChanges: z.boolean(),
  // The original's fields edited since this was translated.
  outdated: z.array(glossaryTextKeySchema),
  draftedByAgent: z.boolean(),
  /** The public address once published. */
  path: z.string(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type GlossaryTranslationSummary = z.infer<
  typeof glossaryTranslationSummarySchema
>;
export const glossaryTranslationSchema =
  glossaryTranslationSummarySchema.extend({
    aliases: z.array(z.string()),
    shortDefinition: z.string(),
    body: z.string(),
    // The original's words this was translated from.
    source: glossaryWordsSchema,
    // The original's words as they are now, for the editor's side by side.
    original: glossaryWordsSchema.extend({
      slug: z.string(),
      status: answerStatusSchema,
    }),
  });
export type GlossaryTranslation = z.infer<typeof glossaryTranslationSchema>;
export const glossaryTranslationListSchema = z.object({
  defaultLanguage: siteLanguageCodeSchema,
  // The site's other languages, in the switcher's order.
  languages: z.array(siteLanguageCodeSchema),
  translations: z.array(glossaryTranslationSummarySchema),
});
export type GlossaryTranslationList = z.infer<
  typeof glossaryTranslationListSchema
>;
export const glossaryTranslationCreateSchema = z.object({
  language: siteLanguageCodeSchema,
});

const translatedName = z
  .string()
  .trim()
  .min(1, "Name the term")
  .max(glossaryLimits.name);
const translatedDefinition = z
  .string()
  .trim()
  .max(glossaryLimits.shortDefinition);
const translatedBody = z
  .string()
  .max(glossaryLimits.body)
  .superRefine(checkMarkdownLinks);

export const glossaryTranslationUpdateSchema = z
  .object({
    name: translatedName,
    aliases: glossaryAliasesSchema,
    shortDefinition: translatedDefinition,
    body: translatedBody,
    // The translation now matches the original as it is.
    upToDate: z.literal(true),
    // The version on screen: refused with CONFLICT when an agent saved
    // since.
    baseUpdatedAt: z.string().datetime({ offset: true }),
  })
  .partial()
  .refine(
    ({ baseUpdatedAt: _, ...change }) => Object.keys(change).length > 0,
    "Nothing to change",
  );
export type GlossaryTranslationUpdate = z.infer<
  typeof glossaryTranslationUpdateSchema
>;

/* Translating with an agent ------------------------------------------- */

export const glossaryTextInputSchema = z
  .object({
    termId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe("The term's id (from list_glossary_terms)"),
    path: z
      .string()
      .min(1)
      .max(300)
      .optional()
      .describe('The term\'s address, e.g. "/glossary/churn-rate"'),
    language: siteLanguageCodeSchema.describe(
      "The language to translate into, one of the site's other languages",
    ),
  })
  .strict()
  .refine((value) => value.termId || value.path, {
    message: "Give the term's id or its address",
  });
export type GlossaryTextInput = z.infer<typeof glossaryTextInputSchema>;

export const glossaryTranslationSaveSchema = z
  .object({
    termId: z.string().min(1).max(200).describe("The term's id"),
    language: siteLanguageCodeSchema,
    name: translatedName.optional().describe("The translated name"),
    aliases: glossaryAliasesSchema
      .optional()
      .describe(
        "The translated abbreviations and synonyms, the whole list (an empty list clears them)",
      ),
    shortDefinition: translatedDefinition
      .optional()
      .describe("The translated short definition"),
    body: translatedBody
      .optional()
      .describe("The translated explanation, in Markdown"),
    baseUpdatedAt: z
      .string()
      .max(40)
      .nullable()
      .describe(
        "The baseUpdatedAt get_glossary_term_text returned (null when there was no translation yet)",
      ),
  })
  .strict()
  .refine((value) => glossaryTextKeys.some((key) => value[key] !== undefined), {
    message: "Send at least one translated field",
  });
export type GlossaryTranslationSave = z.infer<
  typeof glossaryTranslationSaveSchema
>;

export const glossaryTranslationInstructions = [
  "Translate each field into the target language and send it back under the same name: name, aliases, shortDefinition and body.",
  "Name the term as people who speak the language say it. Keep an abbreviation (MRR, NPS) as an alias when it's used in that language too. A name or alias another term already has in that language is refused: each one links to a single term.",
  "The body is Markdown: keep its headings, lists, tables and every link and image address exactly as they are; translate the link text, never the URL. The one exception is an in-page link (#…): point it at the translated heading's id, its words in lowercase joined by hyphens.",
  "Don't translate brand, product or people's names.",
  "The short definition is what search results and the hover card quote: keep it direct and roughly as long.",
  "Send baseUpdatedAt back unchanged. Saving writes the translation's draft; a person reviews and publishes it in Admin → Glossary.",
].join(" ");
