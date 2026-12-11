/*
 * The glossary's public routes (PRD 96): loaders and head tags. Each loader
 * fetches the page with the site's header and footer and the linker's
 * terms, so the server renders it whole; `head` describes it from the data.
 */
import {
  type GlossaryTermPage,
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
import { siteHead } from "../site/head";
import { ensureSiteOrNull, loadSite, type SiteResult } from "../site/queries";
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
    queryClient.ensureQueryData(glossaryIndexOptions(language)),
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

export type GlossaryTermRouteData =
  | { kind: "site"; site: NonNullable<SiteResult>; pathname: string }
  | { kind: "term"; page: GlossaryTermPage };

/**
 * A term, or with a language its published translation (part B): drawn from
 * the published Glossary term system page (`glossary/term`, PRD 159 part A)
 * when live, falling back cleanly to `TermView` when unpublished.
 */
export async function loadGlossaryTerm(
  slug: string,
  language: string | null = null,
  location?: { pathname: string; searchStr: string },
  preload = false,
): Promise<GlossaryTermRouteData> {
  const pathname = location?.pathname ?? glossaryTermPath(slug, language);
  const site = await ensureSiteOrNull(pathname, preload).catch(() => null);
  if (site?.term) {
    const drawn = preload
      ? site
      : await loadSite(pathname, location?.searchStr ?? "");
    if (drawn?.term) return { kind: "site", site: drawn, pathname };
  }
  const page = await loadAnswers(
    queryClient.ensureQueryData(glossaryTermOptions(slug, language)),
    language,
  );
  return { kind: "term", page };
}
export function glossaryTermHead(data?: GlossaryTermRouteData) {
  if (!data) return {};
  if (data.kind === "site") return siteHead(data.site, data.pathname);
  const { page } = data;
  const origin = siteOrigin();
  return routeHead(
    headFor({
      origin,
      path: glossaryTermPath(page.term.slug, page.language),
      // Every language the term is published in.
      alternates: hreflangLinks(page.alternates ?? []),
      locale: page.language ? ogLocale(page.language) : undefined,
      title: page.term.name,
      description: glossaryDescription(page.term),
      type: "article",
      structuredData: glossaryTermStructuredData(
        origin,
        page,
        glossaryCopy.title,
      ),
    }),
  );
}
