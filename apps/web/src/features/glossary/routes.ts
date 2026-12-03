/*
 * The glossary's public routes (PRD 96): loaders and head tags. Each loader
 * fetches the page with the site's header and footer and the linker's
 * terms, so the server renders it whole; `head` describes it from the data.
 */
import {
  glossaryDescription,
  glossaryIndexPath,
  glossaryIndexStructuredData,
  glossaryTermPath,
  glossaryTermStructuredData,
  headFor,
  hreflangLinks,
  ogLocale,
} from "@repo/contracts";
import { routeHead } from "../../lib/head";
import { queryClient } from "../../lib/query-client";
import { siteOrigin } from "../../lib/ssr";
import { loadAnswers } from "../answers/queries";
import { glossaryCopy, glossaryLead } from "./copy";
import { glossaryIndexOptions, glossaryTermOptions } from "./queries";
import type { GlossarySearch } from "./search";

// The whole glossary: search and topics filter it in the page, as you type.
// With a language (part B), the terms translated into it and its chrome.
export async function loadGlossary(
  { q, topic }: GlossarySearch,
  language: string | null = null,
) {
  const index = await loadAnswers(
    queryClient.ensureQueryData(glossaryIndexOptions({}, language)),
    language,
  );
  return { index, q, topic };
}
export function glossaryIndexHead(
  data?: Awaited<ReturnType<typeof loadGlossary>>,
) {
  if (!data) return {};
  const origin = siteOrigin();
  const { language } = data.index;
  return routeHead(
    headFor({
      origin,
      path: glossaryIndexPath(language),
      // Every language the glossary has terms in.
      alternates: hreflangLinks(data.index.alternates ?? []),
      locale: language ? ogLocale(language) : undefined,
      title: glossaryCopy.title,
      description: glossaryLead(data.index.total),
      structuredData: glossaryIndexStructuredData(
        origin,
        data.index,
        glossaryCopy.title,
      ),
      // A search is a view of the index, not a page of its own.
      noindex: Boolean(data.q),
    }),
  );
}

/** A term, or with a language its published translation (part B). */
export const loadGlossaryTerm = (
  slug: string,
  language: string | null = null,
) =>
  loadAnswers(
    queryClient.ensureQueryData(glossaryTermOptions(slug, language)),
    language,
  );
export function glossaryTermHead(
  data?: Awaited<ReturnType<typeof loadGlossaryTerm>>,
) {
  if (!data) return {};
  const origin = siteOrigin();
  return routeHead(
    headFor({
      origin,
      path: glossaryTermPath(data.term.slug, data.language),
      // Every language the term is published in.
      alternates: hreflangLinks(data.alternates ?? []),
      locale: data.language ? ogLocale(data.language) : undefined,
      title: data.term.name,
      description: glossaryDescription(data.term),
      type: "article",
      structuredData: glossaryTermStructuredData(
        origin,
        data,
        glossaryCopy.title,
      ),
    }),
  );
}
