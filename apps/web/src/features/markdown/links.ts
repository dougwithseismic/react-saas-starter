/*
 * Where a Markdown field's links can go (PRD 97): the link box searches the
 * site's own pages (drafts too, marked) and then the site's search, which
 * finds answers, guides, tools, products and categories. Both are lists the
 * app already has; nothing here is a new request on the server.
 */
import {
  type PageSummary,
  pagePath,
  reservedPaths,
  sitePartSlugs,
  siteSearchKinds,
  slugFromPath,
} from "@repo/contracts";
import type { LinkSuggestion } from "../../components/rich-text";
import { queryClient } from "../../lib/query-client";
import { pagesOptions } from "../admin/queries";
import { siteSearchOptions } from "../site/search/queries";

/**
 * Somewhere to look for links: the site's pages, its search, and (when it
 * lands) the glossary's terms. Results come back best first.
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
export const pageLinks: LinkSource = async (query) => {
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

/** The site's search: answers, guides, tools, products and categories too. */
export const siteLinks: LinkSource = async (query) => {
  const { results } = await queryClient.fetchQuery(siteSearchOptions(query));
  return results.map((result) => ({
    href: result.path,
    title: result.title.map((segment) => segment.text).join(""),
    kind: siteSearchKinds[result.kind] ?? "Page",
    detail: result.path,
  }));
};

/** The sources every Markdown field searches, in order. */
export const defaultLinkSources: readonly LinkSource[] = [pageLinks, siteLinks];

/**
 * Searches each source at once and lists what they find, the first source's
 * first, once per address, up to the link box's length. A source that fails
 * is left out rather than failing the rest.
 */
export function searchLinkSources(sources: readonly LinkSource[]): LinkSource {
  return async (query, signal) => {
    const lists = await Promise.all(
      sources.map((source) => source(query, signal).catch(() => [])),
    );
    const seen = new Set<string>();
    const out: LinkSuggestion[] = [];
    for (const list of lists)
      for (const item of list) {
        const key = item.href.replace(/\/+$/, "") || "/";
        if (seen.has(key)) continue;
        seen.add(key);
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
  const path = href.replace(/[?#].*$/, "");
  let slug: string;
  try {
    slug = slugFromPath(decodeURI(path));
  } catch {
    return null;
  }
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
