import type { SeoSource } from "../seo/files.js";
import type { Answers } from "./service.js";

/**
 * The answers library for the sitemap and the llms files (PRD 33): the
 * library, every published answer, and the topics and authors that have
 * published answers. Drafts never appear. Paths are site-relative; the seo
 * module adds the origin.
 */
export function answersSource(answers: Answers): SeoSource {
  return { name: "answers", entries: () => answers.seoEntries() };
}
