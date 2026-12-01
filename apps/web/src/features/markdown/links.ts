/*
 * Where a Markdown field's links can go (PRD 97): the link box searches the
 * site's own pages (drafts too, marked), the glossary's published terms
 * (PRD 96), then the site's search, which finds answers, guides, tools,
 * products and categories. Each is a list the app already has; nothing here
 * is a new request on the server.
 */
import {
  answersPath,
  decodedPath,
  glossaryTermPath,
  type PageSummary,
  pagePath,
  reservedPaths,
  siteLanguages,
  sitePartSlugs,
  siteSearchKinds,
  slugFromPath,
  splitLanguage,
} from "@repo/contracts";
import type { LinkSuggestion } from "../../components/rich-text";
import { queryClient } from "../../lib/query-client";
import { pagesOptions } from "../admin/queries";
import { glossaryLinksOptions } from "../glossary/queries";
import { siteSearchOptions } from "../site/search/queries";

/**
 * Somewhere to look for links: the site's pages, the glossary's terms, the
 * site's search. Results come back best first.
 */
export type LinkSource = (
  query: string,
  signal: AbortSignal,
) => Promise<LinkSuggestion[]>;

/** How many places the link box lists from all its sources together. */
const shown = 8;

const pages = () =>
  queryClient.fetchQuery({ ...pagesOptions, staleTime: 30_000 });

const sitePages = (list: PageSummary[]) =>
  list.filter((page) => !sitePartSlugs.includes(page.slug));

/** The site's pages whose title or address has the words, titles first. */
const pageLinks: LinkSource = async (query) => {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const { pages: list } = await pages();
  const scored = sitePages(list)
    .map((page) => {
      const title = page.title.toLowerCase();
      const path = pagePath(page.slug).toLowerCase();
      const inTitle = words.every((word) => title.includes(word));
      const inPath = words.every((word) => path.includes(word));
      const score = inTitle ? (title.startsWith(words[0] ?? "") ? 0 : 1) : 2;
      return { page, score, found: inTitle || inPath };
    })
    .filter((entry) => entry.found)
    .sort((a, b) => a.score - b.score);
  return scored.slice(0, shown).map(({ page }) => ({
    href: pagePath(page.slug),
    title: page.title || pagePath(page.slug),
    kind: "Page",
    detail:
      page.status === "draft"
        ? `${pagePath(page.slug)} · Not published yet`
        : pagePath(page.slug),
  }));
};

/** Published glossary terms whose name or an alias has the words, names first. */
const termLinks: LinkSource = async (query) => {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const { terms } = await queryClient.fetchQuery(glossaryLinksOptions);
  return terms
    .map((term) => {
      const name = term.name.toLowerCase();
      const alias = term.aliases.find((each) =>
        words.every((word) => each.toLowerCase().includes(word)),
      );
      const inName = words.every((word) => name.includes(word));
      const score = inName ? (name.startsWith(words[0] ?? "") ? 0 : 1) : 2;
      return { term, alias, score, found: inName || alias !== undefined };
    })
    .filter((entry) => entry.found)
    .sort((a, b) => a.score - b.score)
    .slice(0, shown)
    .map(({ term, alias }) => ({
      href: glossaryTermPath(term.slug),
      title: term.name,
      kind: "Term",
      detail: alias
        ? `${alias} · ${glossaryTermPath(term.slug)}`
        : glossaryTermPath(term.slug),
    }));
};

/**
 * What a search result is, as a word. The answers' source also lists its
 * topics, authors and the answers' own index, each under its own name.
 */
function resultKind(kind: string, path: string) {
  const under = withoutLanguage(path);
  if (kind === "answers") {
    if (under.startsWith("/topics/")) return "Topic";
    if (under.startsWith("/authors/")) return "Author";
    if (under === answersPath) return "All answers";
  }
  return siteSearchKinds[kind] ?? "Page";
}

/** The site's search: answers, guides, tools, products and categories too. */
const siteLinks: LinkSource = async (query, signal) => {
  const options = siteSearchOptions(query);
  // A newer search stops this one's request.
  const cancel = () =>
    void queryClient.cancelQueries({ queryKey: options.queryKey, exact: true });
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const { results } = await queryClient.fetchQuery(options);
    return results.map((result) => ({
      href: result.path,
      title: result.title.map((segment) => segment.text).join(""),
      kind: resultKind(result.kind, result.path),
      detail: result.path,
    }));
  } finally {
    signal.removeEventListener("abort", cancel);
  }
};

const languageCodes = siteLanguages.map((language) => language.code);

/** A site path without its language prefix: `/fr/answers/a` is `/answers/a`. */
const withoutLanguage = (path: string) =>
  path.startsWith("/") ? splitLanguage(path, languageCodes).path : path;

/** A path as the link box compares it: no trailing slash, no query or anchor. */
const bare = (href: string) =>
  href.replace(/[?#].*$/, "").replace(/\/+$/, "") || "/";

/** The sources every Markdown field searches, in order. */
export const defaultLinkSources: readonly LinkSource[] = [
  pageLinks,
  termLinks,
  siteLinks,
];

/**
 * Searches each source at once and lists what they find, the first source's
 * first, once per address, up to the link box's length. A source that fails
 * is left out rather than failing the rest. `self` is the address of what's
 * being edited (an answer, a page, a product), which is never offered, in
 * any language.
 */
export function searchLinkSources(
  sources: readonly LinkSource[],
  self?: string,
): LinkSource {
  const own = self ? bare(withoutLanguage(self)) : null;
  return async (query, signal) => {
    const lists = await Promise.all(
      sources.map((source) => source(query, signal).catch(() => [])),
    );
    const seen = new Set<string>();
    const out: LinkSuggestion[] = [];
    for (const list of lists)
      for (const item of list) {
        const key = bare(item.href);
        if (seen.has(key)) continue;
        seen.add(key);
        if (own && bare(withoutLanguage(item.href)) === own) continue;
        out.push(item);
      }
    return out.slice(0, shown);
  };
}

/**
 * What's wrong with a link to one of the site's pages, or null: a page that
 * isn't there or isn't published yet. Links elsewhere and anchors aren't
 * checked.
 */
export async function checkSiteLink(href: string): Promise<string | null> {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const slug = slugFromPath(decodedPath(href.replace(/[?#].*$/, "")));
  // Answers, guides, the store, media and the app's own screens are
  // addressed by their sections, which aren't checked here.
  if ((reservedPaths as readonly string[]).includes(slug.split("/")[0] ?? ""))
    return null;
  const { pages: list } = await pages();
  const page = list.find((entry) => entry.slug === slug);
  if (!page)
    return "No page has this address, so visitors would get a missing page.";
  if (page.status === "draft")
    return "This page isn't published yet, so visitors would get a missing page until it is.";
  return null;
}
