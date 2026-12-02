// Translated answers and docs (PRD 60). An answer's translation sits beside
// the original: its own question, short answer and body in one of the
// site's other languages, a draft until a person publishes it, served at
// `/<language>/answers/<slug>`. Topics, author, sources and the next step
// stay the original's. Public docs translate as files in the repo
// (`docs/public/<language>/NN-slug.md`), served at `/<language>/docs/<slug>`.
// Agents translate through get_answer_text and save_answer_translation; the
// server calls no model.

import { z } from "zod";
import { answerLimits, answerPath, answerStatusSchema } from "./answers.js";
import { docPath } from "./docs.js";
import { siteLanguageCodeSchema } from "./languages.js";
import { checkMarkdownLinks } from "./markdown.js";

/** A path under a language's prefix: `/fr/answers/how-much`. */
export function inLanguage(language: string | null, path: string) {
  return language ? `/${language}${path}` : path;
}
export const localisedAnswerPath = (language: string | null, slug: string) =>
  inLanguage(language, answerPath(slug));
export const localisedDocPath = (language: string | null, slug: string) =>
  inLanguage(language, docPath(slug));

/** The words a translation carries, in the order an agent reads them. */
export const answerTextKeys = ["question", "shortAnswer", "body"] as const;
export const answerTextKeySchema = z.enum(answerTextKeys);
export type AnswerTextKey = z.infer<typeof answerTextKeySchema>;
export const answerTextLabels: Record<AnswerTextKey, string> = {
  question: "Question (the page's title)",
  shortAnswer: "Short answer (search results and assistants quote it)",
  body: "Body (Markdown)",
};

export const answerWordsSchema = z.object({
  question: z.string(),
  shortAnswer: z.string(),
  body: z.string(),
});
export type AnswerWords = z.infer<typeof answerWordsSchema>;

/** The original's words that changed since a translation was made. */
export function outdatedKeys(source: AnswerWords, original: AnswerWords) {
  return answerTextKeys.filter((key) => source[key] !== original[key]);
}

/** An answer's translation into one language, as the admin lists it. */
export const answerTranslationSummarySchema = z.object({
  answerId: z.string(),
  language: siteLanguageCodeSchema,
  question: z.string(),
  status: answerStatusSchema,
  hasUnpublishedChanges: z.boolean(),
  // The original's fields edited since this was translated.
  outdated: z.array(answerTextKeySchema),
  draftedByAgent: z.boolean(),
  /** The public address once published. */
  path: z.string(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type AnswerTranslationSummary = z.infer<
  typeof answerTranslationSummarySchema
>;
export const answerTranslationSchema = answerTranslationSummarySchema.extend({
  shortAnswer: z.string(),
  body: z.string(),
  // The original's words this was translated from.
  source: answerWordsSchema,
});
export type AnswerTranslation = z.infer<typeof answerTranslationSchema>;
export const answerTranslationListSchema = z.object({
  defaultLanguage: siteLanguageCodeSchema,
  // The site's other languages, in the switcher's order.
  languages: z.array(siteLanguageCodeSchema),
  translations: z.array(answerTranslationSummarySchema),
});
export type AnswerTranslationList = z.infer<typeof answerTranslationListSchema>;
export const answerTranslationCreateSchema = z.object({
  language: siteLanguageCodeSchema,
});
export const answerTranslationUpdateSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, "Type the question")
      .max(answerLimits.question),
    shortAnswer: z.string().trim().max(answerLimits.shortAnswer),
    body: z.string().max(answerLimits.body).superRefine(checkMarkdownLinks),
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
export type AnswerTranslationUpdate = z.infer<
  typeof answerTranslationUpdateSchema
>;

/* Translating with an agent ------------------------------------------- */

export const answerTextInputSchema = z
  .object({
    answerId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe("The answer's id (from list_answers)"),
    path: z
      .string()
      .min(1)
      .max(300)
      .optional()
      .describe('The answer\'s address, e.g. "/answers/how-much"'),
    language: siteLanguageCodeSchema.describe(
      "The language to translate into, one of the site's other languages",
    ),
  })
  .strict()
  .refine((value) => value.answerId || value.path, {
    message: "Give the answer's id or its address",
  });
export type AnswerTextInput = z.infer<typeof answerTextInputSchema>;

export const answerTranslationSaveSchema = z
  .object({
    answerId: z.string().min(1).max(200).describe("The answer's id"),
    language: siteLanguageCodeSchema,
    fields: z
      .array(
        z
          .object({
            key: answerTextKeySchema,
            text: z
              .string()
              .max(answerLimits.body)
              .superRefine(checkMarkdownLinks),
          })
          .strict(),
      )
      .min(1)
      .max(answerTextKeys.length)
      .describe("The translated fields, by the keys get_answer_text returned"),
    baseUpdatedAt: z
      .string()
      .max(40)
      .nullable()
      .describe(
        "The baseUpdatedAt get_answer_text returned (null when there was no translation yet)",
      ),
  })
  .strict();
export type AnswerTranslationSave = z.infer<typeof answerTranslationSaveSchema>;

export const answerTranslationInstructions = [
  "Translate each field's text into the target language and send it back with the same key.",
  "The body is Markdown: keep its headings, lists, tables and every link and image address exactly as they are; translate the link text, never the URL. The one exception is an in-page link (#…): point it at the translated heading's id, its words in lowercase joined by hyphens.",
  "Don't translate brand, product or people's names.",
  "The short answer is what search results quote: keep it direct and roughly as long.",
  "Send baseUpdatedAt back unchanged. Saving writes the translation's draft; a person reviews and publishes it in Admin → Answers.",
].join(" ");
