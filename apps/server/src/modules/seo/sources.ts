import { homeSlug, pagePath, pageText, siteDefaults } from "@repo/contracts";
import type { Pages } from "../pages/service.js";
import type { SeoSource, SiteIdentity } from "./files.js";

/**
 * Published pages, read once for every file and request within ten seconds,
 * so a crawler fetching the files back to back doesn't reload every page.
 */
export function publishedPages(pages: Pages, ttl = 10_000) {
  let last: { at: number; list: ReturnType<Pages["publishedPages"]> } | null =
    null;
  return () => {
    if (!last || Date.now() - last.at > ttl)
      last = { at: Date.now(), list: pages.publishedPages() };
    const current = last;
    current.list.catch(() => {
      if (last === current) last = null;
    });
    return current.list;
  };
}
type Published = ReturnType<typeof publishedPages>;

/** Published site pages, for the sitemap and llms files. */
export function pagesSource(published: Published): SeoSource {
  return {
    name: "pages",
    async entries() {
      const list = await published();
      return list.map((page) => ({
        path: pagePath(page.slug),
        title: page.title,
        description: page.description,
        lastmod: page.updatedAt,
        text: pageText(page.content),
      }));
    },
  };
}

/**
 * The site's name and summary: the published home page's title and
 * description, or the starter's defaults before the template is installed.
 */
export function pagesIdentity(published: Published) {
  return async (): Promise<SiteIdentity> => {
    const home = (await published()).find((page) => page.slug === homeSlug);
    return {
      name: home?.title || siteDefaults.name,
      summary: home?.description || siteDefaults.summary,
    };
  };
}
