import type { Database } from "@repo/db";
import { createAnswers, type SeoEntry } from "./service.js";

export type { SeoEntry };

/**
 * The answers library for the sitemap and the llms files (PRD 33's
 * `seoSources`): the library, every published answer, and the topics and
 * authors that have published answers. Drafts never appear. Paths are
 * site-relative; the seo module adds the origin.
 */
export function answersSeoSource(db: Database): Promise<SeoEntry[]> {
  // The origin only feeds API responses, never these entries.
  return createAnswers(db, { appOrigin: "" }).seoEntries();
}
