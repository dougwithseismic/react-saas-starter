/*
 * Agents draft answers and articles (PRD 59). A connected agent researches
 * and writes; the server calls no model. Drafts never publish: a person
 * reviews them in the admin, where they carry "Drafted by an agent" until
 * someone edits or publishes them. Their links may point only at the site's
 * own pages or at the sources the draft lists.
 */
import { z } from "zod";
import {
  answerLimits,
  answerSlugSchema,
  answerSourcesSchema,
} from "./answers.js";
import { checkMarkdownLinks } from "./markdown.js";
import { pageLimits, pageSlugSchema } from "./pages.js";
import { articlePresetIds, articlePresets } from "./site-template/index.js";

const sources = answerSourcesSchema
  .default([])
  .describe(
    "What you read to write it: [{ title, url }]. Links to other sites must be one of these, and the page lists them.",
  );

export const answerDraftInputSchema = z
  .object({
    answerId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "To redraft an existing answer: its id from list_answers. Leave out to start a new one.",
      ),
    updatedAt: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        "Required with answerId: the updatedAt get_answer returned, so a person's newer edit isn't overwritten.",
      ),
    question: z
      .string()
      .trim()
      .min(1)
      .max(answerLimits.question)
      .describe("The question as a buyer would type it, ending in ?"),
    slug: answerSlugSchema
      .optional()
      .describe(
        "New answers only: the address after /answers/. Made from the question when left out.",
      ),
    shortAnswer: z
      .string()
      .trim()
      .min(1)
      .max(answerLimits.shortAnswer)
      .describe(
        "The direct answer in 40 to 60 words. Search results and assistants quote it.",
      ),
    body: z
      .string()
      .max(answerLimits.body)
      .superRefine(checkMarkdownLinks)
      .describe(
        "The full answer in Markdown, with ## sections. No raw HTML (it isn't shown).",
      ),
    topics: z
      .array(z.string().trim().min(1).max(60))
      .max(answerLimits.topicsPerAnswer)
      .optional()
      .describe(
        "Topic names or slugs, the main one first. A new name adds a topic. Left out on a redraft, the topics stay.",
      ),
    sources,
    note: z
      .string()
      .trim()
      .max(500)
      .default("")
      .describe("For the reviewer: what you changed and why, in a sentence."),
  })
  .strict();
export type AnswerDraftInput = z.infer<typeof answerDraftInputSchema>;

export const articleDraftInputSchema = z
  .object({
    title: z.string().trim().min(1).max(pageLimits.title),
    slug: pageSlugSchema.describe(
      'The new page\'s address without the leading slash, e.g. "guides/choose-a-plan". It must be free.',
    ),
    description: z
      .string()
      .trim()
      .max(pageLimits.description)
      .default("")
      .describe("The search result description, around 150 characters."),
    preset: z
      .enum(articlePresetIds)
      .default("guide")
      .describe(
        `The page's layout: ${Object.entries(articlePresets)
          .map(([id, preset]) => `${id} (${preset.about})`)
          .join("; ")}.`,
      ),
    kicker: z
      .string()
      .trim()
      .max(60)
      .optional()
      .describe("The small label above the title; the preset's by default."),
    lead: z
      .string()
      .trim()
      .max(600)
      .default("")
      .describe("A sentence or two under the title."),
    markdown: z
      .string()
      .trim()
      .min(1)
      .max(pageLimits.markdown)
      .describe(
        "The article in Markdown, with ## sections (they make its contents list). No raw HTML.",
      ),
    sources,
  })
  .strict();
export type ArticleDraftInput = z.infer<typeof articleDraftInputSchema>;

export const answerDraftInstructions = [
  "Write for a buyer: the short answer first (40 to 60 words), then the detail in Markdown with ## sections.",
  "Check facts against the sources you list, and link only to addresses from list_site_pages and list_answers, or to those sources.",
  "To redraft an answer, read it with get_answer and send its id and updatedAt to draft_answer.",
  "Nothing is published: a person reviews the draft in Admin → Answers.",
].join(" ");

/** The Markdown the page shows under an article: its sources, linked. */
export function sourcesMarkdown(list: { title: string; url: string }[]) {
  if (list.length === 0) return "";
  const lines = list.map((source) => {
    // Escape what could end the link early, so a crafted address can't
    // smuggle in a second link.
    const url = source.url.replace(
      /[()<>\s\\]/g,
      (char) =>
        `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
    );
    return `- [${source.title.replace(/[[\]\\]/g, "")}](<${url}>)`;
  });
  return `## Sources\n\n${lines.join("\n")}`;
}

/** The refusal an agent reads, naming the links to fix. */
export function refusedLinksMessage(refused: string[]) {
  const shown = refused.slice(0, 10).join(", ");
  return `These links don't point to a published page on this site or to one of the draft's sources: ${shown}${refused.length > 10 ? ", …" : ""}. Link to addresses from list_site_pages or list_answers, or add the page you mean to sources.`;
}
