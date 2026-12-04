/*
 * The public docs routes' loaders and head tags (PRD 40). Each loader fetches
 * the docs and the site's header and footer through the API, so the server
 * renders the page whole.
 */
import {
  absoluteUrl,
  docPath,
  docStructuredData,
  docsChangesCopy,
  docsChangesFeedPath,
  docsChangesPath,
  docsCopy,
  docsPath,
  headFor,
  hreflangLinks,
  ogLocale,
  snippetOf,
} from "@repo/contracts";
import { routeHead } from "../../lib/head";
import { queryClient } from "../../lib/query-client";
import { siteOrigin } from "../../lib/ssr";
import { loadAnswers } from "../answers/queries";
import {
  docOptions,
  docsChangesOptions,
  docsIndexOptions,
  docsSearchOptions,
} from "./queries";
import type { DocsSearch } from "./search";

// The docs' pages point feed readers at what changed in them (PRD 117).
const head = (input: Parameters<typeof headFor>[0]) => {
  const tags = headFor(input);
  return routeHead({
    ...tags,
    links: [
      ...tags.links,
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: docsChangesCopy.title,
        href: absoluteUrl(input.origin, docsChangesFeedPath),
      },
    ],
  });
};

// A search of fewer than two characters isn't sent; the index shows instead.
export const searchable = (q?: string) =>
  q && q.trim().length >= 2 ? q.trim() : undefined;

export async function loadDocs({ q }: DocsSearch) {
  const term = searchable(q);
  const [index] = await Promise.all([
    loadAnswers(queryClient.ensureQueryData(docsIndexOptions())),
    term ? queryClient.ensureQueryData(docsSearchOptions(term)) : null,
  ]);
  return { index, q: term };
}
export function docsHead(data?: Awaited<ReturnType<typeof loadDocs>>) {
  if (!data) return {};
  return head({
    origin: siteOrigin(),
    path: docsPath,
    title: docsCopy.title,
    description: docsCopy.lead,
    // A search's results are a view of the docs, not a page of their own.
    noindex: Boolean(data.q),
  });
}

/** What changed in the docs, newest first (PRD 117). */
export const loadDocsChanges = () =>
  loadAnswers(queryClient.ensureQueryData(docsChangesOptions()));
export function docsChangesHead(
  data?: Awaited<ReturnType<typeof loadDocsChanges>>,
) {
  if (!data) return {};
  return head({
    origin: siteOrigin(),
    path: docsChangesPath,
    title: docsChangesCopy.title,
    description: docsChangesCopy.lead,
  });
}

/**
 * A doc, or with a language its translation from `docs/public/<code>/`
 * (PRD 60): a 404 when there's none.
 */
export const loadDoc = (slug: string, language: string | null = null) =>
  loadAnswers(
    queryClient.ensureQueryData(docOptions(slug, language)),
    language,
    docPath(slug),
  );
export function docHead(data?: Awaited<ReturnType<typeof loadDoc>>) {
  if (!data) return {};
  const origin = siteOrigin();
  const { doc } = data;
  return head({
    origin,
    path: data.path ?? docPath(doc.slug),
    alternates: hreflangLinks(data.alternates ?? []),
    locale: data.language ? ogLocale(data.language) : undefined,
    title: doc.title,
    description: snippetOf(doc.summary),
    type: "article",
    structuredData: docStructuredData(origin, data),
  });
}
