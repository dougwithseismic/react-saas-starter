/*
 * The public site side of Answers and Glossary (PRD 159, part A): their
 * system page slugs (`answers/answer`, `glossary/term`), address parsers,
 * site-page payloads and editor preview payloads. Kept free of `pages.ts`,
 * `answers.ts` and `glossary.ts` (which import this file or `pages.ts`),
 * so there are no circular schema imports.
 */
import { z } from "zod";
import { siteLanguage } from "./languages.js";
import { linkTermSchema } from "./link-term.js";
import { mediaManifestSchema } from "./media.js";
import { pageMeterSchema, sealedAnswerSchema } from "./paywalls.js";
import { textFormatSchema } from "./short-text.js";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/* System page slugs ----------------------------------------------------- */

/** The Answers library's system page (PRD 159, part A). */
export const answerPageSlugs = { answer: "answers/answer" } as const;
export const isAnswerPageSlug = (slug: string) =>
  slug === answerPageSlugs.answer ||
  slug.startsWith(`${answerPageSlugs.answer}/`);

/** The Glossary's system page (PRD 159, part A). */
export const glossaryPageSlugs = { term: "glossary/term" } as const;
export const isGlossaryPageSlug = (slug: string) =>
  slug === glossaryPageSlugs.term ||
  slug.startsWith(`${glossaryPageSlugs.term}/`);

/** Pure path helpers kept here so `data-fields.ts` stays cycle-free. */
export const glossarySiteIndexPath = (language?: string | null) =>
  `${language ? `/${language}` : ""}/glossary`;
export const glossarySiteTermPath = (slug: string, language?: string | null) =>
  `${glossarySiteIndexPath(language)}/${slug}`;

/**
 * Splits a public address into its optional language prefix and remaining
 * path segments, matching `/answers/<slug>`, `/<lang>/answers/<slug>`,
 * `/glossary/<slug>`, `/<lang>/glossary/<slug>`.
 */
function parseItemAddress(
  path: string,
  section: "answers" | "glossary",
): { slug: string; language: string | null } | null {
  const clean = path.replace(/^\/+|\/+$/g, "");
  const parts = clean ? clean.split("/") : [];
  if (parts.length === 2 && parts[0] === section) {
    const slug = parts[1]?.toLowerCase() ?? "";
    return slugPattern.test(slug) ? { slug, language: null } : null;
  }
  if (parts.length === 3 && parts[1] === section) {
    const lang = parts[0]?.toLowerCase() ?? "";
    const slug = parts[2]?.toLowerCase() ?? "";
    if (siteLanguage(lang)?.code === lang && slugPattern.test(slug))
      return { slug, language: lang };
  }
  return null;
}

/**
 * Parses `/answers/<slug>` or `/<lang>/answers/<slug>` into its slug and
 * optional language. Returns null for `/answers`, `/answers/rss.xml` or any
 * other address.
 */
export const answerAddress = (path: string) =>
  parseItemAddress(path, "answers");

/**
 * Parses `/glossary/<slug>` or `/<lang>/glossary/<slug>` into its slug and
 * optional language. Returns null for `/glossary` or any other address.
 */
export const glossaryTermAddress = (path: string) =>
  parseItemAddress(path, "glossary");

/* Shared leaf DTOs (matching answers.ts / glossary.ts) ------------------ */

const siteTopicRefSchema = z.object({ slug: z.string(), name: z.string() });
const siteAuthorLinkSchema = z.object({
  label: z.string(),
  href: z.string(),
});
const siteAuthorRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: z.string(),
  photoUrl: z.string(),
});
const siteAuthorSchema = siteAuthorRefSchema.extend({
  bio: z.string(),
  bioFormat: textFormatSchema.optional(),
  links: z.array(siteAuthorLinkSchema),
});
const siteNextStepSchema = z.object({
  label: z.string(),
  href: z.string(),
  text: z.string(),
});
const siteAnswerSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
});
const siteAnswerCardSchema = z.object({
  slug: z.string(),
  question: z.string(),
  shortAnswer: z.string(),
  topics: z.array(siteTopicRefSchema),
  author: siteAuthorRefSchema.nullable(),
  publishedAt: z.string(),
  updatedAt: z.string(),
  readingMinutes: z.number().int(),
});
const siteGlossaryCardSchema = z.object({
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  topics: z.array(siteTopicRefSchema),
  publishedAt: z.string(),
  updatedAt: z.string(),
});
const siteTermRefSchema = z.object({ slug: z.string(), name: z.string() });
const siteContentStatusSchema = z.enum(["draft", "published"]);

/* Site page payloads ---------------------------------------------------- */

/**
 * On `/answers/<slug>` (or `/<lang>/answers/<slug>`) drawn from the
 * `answers/answer` system page (PRD 159, part A): the answer, related
 * answers, lock/meter metadata and optional preview flag (draft in editor).
 * Paywalls, alternates, media and glossary terms live on the enclosing
 * `SitePage` (or directly here in editor previews).
 */
export const siteAnswerSchema = z.object({
  answer: siteAnswerCardSchema.extend({
    body: z.string(),
    author: siteAuthorSchema.nullable(),
    nextStep: siteNextStepSchema,
    sources: z.array(siteAnswerSourceSchema).default([]),
    termLinks: z.boolean().default(true),
    termLinkSkips: z.array(z.string()).default([]),
  }),
  related: z.array(siteAnswerCardSchema),
  language: z.string().optional(),
  path: z.string().optional(),
  terms: z.array(linkTermSchema).optional(),
  paywalled: z.boolean().optional(),
  signedIn: z.boolean().optional(),
  sealed: sealedAnswerSchema.optional(),
  meter: pageMeterSchema.optional(),
  timeZone: z.string().optional(),
  media: mediaManifestSchema.optional(),
  /** A draft previewed by an admin in the editor, never live for visitors. */
  preview: z.boolean().optional(),
});
export type SiteAnswer = z.infer<typeof siteAnswerSchema>;

/**
 * What the page editor previews the Answer page with (PRD 159, part A):
 * published answers (plus drafts for admins) and the one shown (null:
 * none, so the sample).
 */
export const answerPagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      question: z.string(),
      status: siteContentStatusSchema,
    }),
  ),
  shown: siteAnswerSchema.nullable(),
});
export type AnswerPagePreview = z.infer<typeof answerPagePreviewSchema>;

/**
 * On `/glossary/<slug>` (or `/<lang>/glossary/<slug>`) drawn from the
 * `glossary/term` system page (PRD 159, part A): the term, related terms
 * and answers, A–Z neighbours and optional preview flag (draft in editor).
 */
export const siteTermSchema = z.object({
  term: siteGlossaryCardSchema.extend({
    id: z.string(),
    body: z.string(),
    author: siteAuthorSchema.nullable(),
    nextStep: siteNextStepSchema,
    sources: z.array(siteAnswerSourceSchema),
    publishedAt: z.string(),
    linkSkips: z.array(z.string()),
  }),
  related: z.array(siteGlossaryCardSchema),
  answers: z.array(siteAnswerCardSchema),
  previous: siteTermRefSchema.nullable(),
  next: siteTermRefSchema.nullable(),
  terms: z.array(linkTermSchema).optional(),
  language: z.string().optional(),
  /** A draft previewed by an admin in the editor, never live for visitors. */
  preview: z.boolean().optional(),
});
export type SiteTerm = z.infer<typeof siteTermSchema>;

/**
 * What the page editor previews the Glossary term page with (PRD 159,
 * part A): published terms (plus drafts for admins) and the one shown
 * (null: none, so the sample).
 */
export const glossaryPagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      status: siteContentStatusSchema,
    }),
  ),
  shown: siteTermSchema.nullable(),
});
export type GlossaryPagePreview = z.infer<typeof glossaryPagePreviewSchema>;
