import { z } from "zod";
import { countWords, markdownText } from "./answers.js";
import { docVideosIn } from "./doc-video.js";
import { handbookHeadingSchema, handbookSlugSchema } from "./handbook.js";
import { languageTag } from "./languages.js";
import { linkTermSchema } from "./link-term.js";
import { mediaManifestSchema } from "./media.js";
import { pageAlternateSchema } from "./pages.js";
import { absoluteUrl, breadcrumbs, videoStructuredData } from "./seo.js";

// Public product docs (PRD 40): Markdown files in `docs/public/NN-slug.md`,
// served to everyone at /docs. The handbook (`docs/handbook`) stays internal.

export const docsPath = "/docs";
export const docPath = (slug: string) => `${docsPath}/${slug}`;
/** The interactive API reference (Scalar), under the docs. */
export const apiReferencePath = "/docs/api";

/** Slugs a doc can't take: they're addresses of their own under /docs. */
export const reservedDocSlugs = ["api", "search"] as const;

export const docsCopy = {
  kicker: "Docs",
  title: "How the starter works",
  lead: "Set it up, change it and run it: accounts, billing, the page editor, tests, affiliates and deploys, explained without a sign-in.",
} as const;

export const docSummarySchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  summary: z.string(),
  section: z.string(),
  order: z.number(),
  /** ISO date of the last change. */
  updatedAt: z.string(),
});
export type DocSummary = z.infer<typeof docSummarySchema>;

export const docSectionSchema = z.object({
  name: z.string(),
  docs: z.array(docSummarySchema),
});
export type DocSection = z.infer<typeof docSectionSchema>;

export const docsIndexSchema = z.object({
  sections: z.array(docSectionSchema),
});
export type DocsIndex = z.infer<typeof docsIndexSchema>;

export const docSchema = docSummarySchema.extend({
  markdown: z.string(),
  headings: z.array(handbookHeadingSchema),
  /** The file in the repo, e.g. `docs/public/10-billing.md`. */
  source: z.string(),
});
export type Doc = z.infer<typeof docSchema>;

export const docPageSchema = z.object({
  doc: docSchema,
  /** Every doc by section, for the sidebar. */
  sections: z.array(docSectionSchema),
  previous: docSummarySchema.nullable(),
  next: docSummarySchema.nullable(),
  // Translated docs (PRD 60): the language the doc is in, its address in
  // that language, and every language it's in when there's more than one.
  // A translation's sidebar and neighbours are the docs in its language.
  language: z.string().optional(),
  path: z.string().optional(),
  alternates: z.array(pageAlternateSchema).optional(),
  // The library videos the doc plays (PRD 89), with their posters, by id.
  // Its `::video` lines name them as src="media:<id>" by then.
  media: mediaManifestSchema.optional(),
  // The glossary terms it mentions or links (PRD 96), for its term links
  // and their cards. None on a translation.
  terms: z.array(linkTermSchema).optional(),
});
export type DocPage = z.infer<typeof docPageSchema>;

export const docsSearchQuerySchema = z.object({
  q: z.string().trim().min(2, "Search for at least two characters").max(100),
});
export const docSearchResultSchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  section: z.string(),
  /** The nearest heading above the first match, for linking into the page. */
  heading: handbookHeadingSchema.nullable(),
  /** The first matching line, without its Markdown. */
  excerpt: z.string(),
  matches: z.number().int().nonnegative(),
});
export type DocSearchResult = z.infer<typeof docSearchResultSchema>;
export const docsSearchSchema = z.object({
  results: z.array(docSearchResultSchema),
});

/** A doc's JSON-LD: a TechArticle, its breadcrumbs and any videos it plays. */
export function docStructuredData(origin: string, page: DocPage) {
  const { doc } = page;
  const path = page.path ?? docPath(doc.slug);
  const url = absoluteUrl(origin, path);
  return [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      ...(page.language ? { inLanguage: languageTag(page.language) } : {}),
      headline: doc.title.slice(0, 110),
      description: doc.summary,
      url,
      mainEntityOfPage: url,
      dateModified: doc.updatedAt,
      articleSection: doc.section,
      wordCount: countWords(markdownText(doc.markdown)),
    },
    breadcrumbs(origin, [
      { name: docsCopy.kicker, path: docsPath },
      { name: doc.title, path },
    ]),
    ...videoStructuredData(
      origin,
      docVideosIn(doc.markdown).videos.flatMap((video) =>
        video.id
          ? [{ id: video.id, ...(video.title ? { title: video.title } : {}) }]
          : [],
      ),
      page.media,
      { title: doc.title, description: doc.summary },
    ),
  ];
}
