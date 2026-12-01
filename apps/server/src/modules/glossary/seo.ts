import type { SeoSource } from "../seo/files.js";
import type { Glossary } from "./service.js";

/**
 * The glossary for the sitemap, the llms files, share cards and the site's
 * search (PRD 96): the A–Z index and every published term. Drafts never
 * appear. Paths are site-relative; the seo module adds the origin.
 */
export function glossarySource(glossary: Glossary): SeoSource {
  return { name: "glossary", entries: () => glossary.seoEntries() };
}
