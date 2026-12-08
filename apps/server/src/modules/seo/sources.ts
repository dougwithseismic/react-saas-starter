import {
  decodedPath,
  homeSlug,
  hreflangLinks,
  localisedPath,
  type PublicSite,
  pagePath,
  pageText,
  type SiteConsentInput,
  type SiteSettingsInput,
  type SiteStyles,
  type SupportPlacement,
  siteDefaults,
  toolPagePath,
  toolPages,
  toolsIndex,
  toolsUpdatedAt,
} from "@repo/contracts";
import type { Pages } from "../pages/service.js";
import type { SeoSource, SiteIdentity } from "./files.js";

/**
 * Published pages, read once for every file and request within ten seconds,
 * so a crawler fetching the files back to back doesn't reload every page.
 * Read again sooner when an early-access lock on one lifts (PRD 94, part
 * B): from that moment, search and the llms files have what it opened.
 */
export function publishedPages(pages: Pages, ttl = 10_000) {
  let last: {
    at: number;
    until: number;
    list: ReturnType<Pages["publishedPages"]>;
  } | null = null;
  const read = () => {
    const now = Date.now();
    if (!last || now - last.at > ttl || now >= last.until) {
      const entry = {
        at: now,
        until: Number.POSITIVE_INFINITY,
        list: pages.publishedPages(),
      };
      void entry.list.then(
        (list) => {
          for (const page of list)
            if (page.lifts)
              entry.until = Math.min(entry.until, Date.parse(page.lifts));
        },
        () => undefined,
      );
      last = entry;
    }
    const current = last;
    current.list.catch(() => {
      if (last === current) last = null;
    });
    return current.list;
  };
  /** Forgets the list, after an admin change. */
  const clear = () => {
    last = null;
  };
  return Object.assign(read, { clear });
}
type Published = ReturnType<typeof publishedPages>;

/**
 * Old addresses of published pages and answers (with their topics and
 * authors) and where each now lives, read at most
 * once every ten seconds.
 */
export function publishedRedirects(
  sources: Pick<Pages, "redirectMap">[],
  ttl = 10_000,
) {
  let last: { at: number; map: Promise<Map<string, string>> } | null = null;
  const find = async (path: string) => {
    if (!last || Date.now() - last.at > ttl)
      last = {
        at: Date.now(),
        map: Promise.all(sources.map((source) => source.redirectMap())).then(
          (maps) => new Map(maps.flatMap((map) => [...map])),
        ),
      };
    const current = last;
    current.map.catch(() => {
      if (last === current) last = null;
    });
    // Hono decodes the server's paths; the app's /api/pages/moved may not.
    return (await current.map).get(decodedPath(path)) ?? null;
  };
  /** Forgets the redirects, after an admin change. */
  const clear = () => {
    last = null;
  };
  return Object.assign(find, { clear });
}

/**
 * Published site pages, for the sitemap and llms files, with each page's
 * published translations into the site's languages (PRD 54) as entries of
 * their own, every language listing the others for hreflang.
 */
export function pagesSource(published: Published): SeoSource {
  return {
    name: "pages",
    async entries() {
      const list = await published();
      return list.flatMap((page) => {
        const links = hreflangLinks(page.alternates);
        const alternates = links.length > 0 ? links : undefined;
        return [
          {
            path: pagePath(page.slug),
            title: page.title,
            description: page.description,
            lastmod: page.updatedAt,
            text: pageText(page.content),
            alternates,
            noindex: page.noindex,
            private: page.asksForPassword || undefined,
            unsearched: !page.inSiteSearch || undefined,
            until: page.lifts ?? undefined,
          },
          ...(page.translations ?? []).map((copy) => ({
            path: localisedPath(copy.language, page.slug),
            title: copy.title,
            description: copy.description,
            lastmod: copy.updatedAt,
            text: pageText(copy.content),
            alternates,
            noindex: page.noindex,
            private: page.asksForPassword || undefined,
            unsearched: !page.inSiteSearch || undefined,
            until: page.lifts ?? undefined,
          })),
        ];
      });
    },
  };
}

/** The free tools at /tools (PRD 36): code pages, the same for everyone. */
export function toolsSource(): SeoSource {
  return {
    name: "tools",
    async entries() {
      return [
        toolsIndex,
        ...toolPages.map((tool) => ({
          ...tool,
          path: toolPagePath(tool.slug),
        })),
      ].map(({ path, title, description }) => ({
        path,
        title,
        description,
        lastmod: toolsUpdatedAt,
        text: description,
      }));
    },
  };
}

/** The published home page, unless it asks for a password (PRD 80). */
const openHome = (list: Awaited<ReturnType<Published>>) =>
  list.find((page) => page.slug === homeSlug && !page.asksForPassword);

/**
 * The site's name, summary and the rest of what Site settings holds, with
 * empty settings falling back to the published home page's title and
 * description, then the starter's defaults.
 */
export function siteInfo(
  published: () => ReturnType<Published>,
  settings?: {
    current(): Promise<SiteSettingsInput & { consent?: SiteConsentInput }>;
  },
  /** Site styles (PRD 77): null while they're the template's own. */
  styles?: { published(): Promise<SiteStyles | null> },
  /** Where the support bubble shows (PRD 140). */
  support?: () => Promise<SupportPlacement>,
) {
  async function resolve() {
    const [list, saved] = await Promise.all([published(), settings?.current()]);
    const home = openHome(list);
    return {
      name: saved?.name || home?.title || siteDefaults.name,
      summary: saved?.summary || home?.description || siteDefaults.summary,
      robots: saved?.robots ?? "",
      shareImage: saved?.shareImage ?? "",
      googleVerification: saved?.googleVerification ?? "",
      consent: saved?.consent,
    };
  }
  return {
    /** For robots, llms files and share cards. */
    async identity(): Promise<SiteIdentity> {
      const { name, summary, robots } = await resolve();
      return { name, summary, robots };
    },
    /** For every public page's head. */
    async publicSite(): Promise<PublicSite> {
      const [{ name, shareImage, googleVerification, consent }, look, chat] =
        await Promise.all([resolve(), styles?.published(), support?.()]);
      return {
        name,
        shareImage,
        googleVerification,
        // The banner's words and link, only when it shows.
        ...(consent && consent.mode !== "off" ? { consent } : {}),
        // The site's styles, only once they differ from the template's.
        ...(look ? { styles: look } : {}),
        // Only what decides whether the page loads the bubble: the rest is
        // the bubble's own (`/api/support/me`).
        ...(chat
          ? {
              support: {
                siteChat: chat.siteChat,
                appChat: chat.appChat,
                pages: chat.pages,
              },
            }
          : {}),
      };
    },
    /** What empty settings fall back to, for the admin form. */
    async defaults() {
      const home = openHome(await published());
      return {
        name: home?.title || siteDefaults.name,
        summary: home?.description || siteDefaults.summary,
      };
    },
  };
}
export type SiteInfo = ReturnType<typeof siteInfo>;
