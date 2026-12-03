/*
 * The glossary's pages as router link props (part B): in a language, the
 * translation under its prefix; otherwise the original. Kept apart from the
 * components so the site-wide term link doesn't load the index's pieces.
 */

/** A term's page: /<code>/glossary/<slug> in a language, else the original. */
export const termLink = (slug: string, language?: string | null) =>
  language
    ? ({
        to: "/$lang/glossary/$slug",
        params: { lang: language, slug },
      } as const)
    : ({ to: "/glossary/$slug", params: { slug } } as const);

/** The index, in a language or the original. */
export const glossaryLink = (language?: string | null) =>
  language
    ? ({ to: "/$lang/glossary", params: { lang: language } } as const)
    : ({ to: "/glossary" } as const);
