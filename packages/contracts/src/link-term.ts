import { z } from "zod";

// The glossary's terms as the linker and the definition card read them
// (PRD 96). Apart from glossary.ts, so the answers, docs and pages that
// carry the terms they mention can say so without importing the glossary.

/** A published term as the linker and the definition card need it. */
export const linkTermSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  // Off for terms that are also everyday words: only Term links show them.
  autoLink: z.boolean(),
  // A translation's language (part B): its words are the translation's and
  // its links go to /<language>/glossary/<slug>. None for the original.
  language: z.string().optional(),
});
export type LinkTerm = z.infer<typeof linkTermSchema>;

/**
 * Whether a page is a translation, by the languages it lists. A
 * translation links the terms translated into its language (PRD 96,
 * part B), never the original's.
 */
export const isTranslation = (page: {
  language?: string;
  alternates?: readonly { language: string; isDefault: boolean }[];
}) =>
  page.alternates?.some(
    (alternate) => alternate.isDefault && alternate.language !== page.language,
  ) === true;
