/*
 * The files machines read (PRD 33): robots.txt, sitemap.xml, llms.txt and
 * llms-full.txt, built from published content only. Each content type adds a
 * source; pages are the first.
 */
import {
  absoluteUrl,
  appPaths,
  escapeHtml,
  siteDefaults,
  welcomedBots,
} from "@repo/contracts";

export type SeoEntry = {
  path: string;
  title: string;
  description: string;
  /** ISO time of the last published change. */
  lastmod: string;
  /** The entry's words, for llms-full.txt. */
  text?: string;
  /**
   * The same page in every language it's published in, this one included
   * (PRD 54). `hreflang` is a BCP 47 tag or "x-default".
   */
  alternates?: { hreflang: string; path: string }[];
  /** Kept out of the sitemap and llms files, still a page (PRD 80). */
  noindex?: boolean;
  /** Kept out of the site's own search (PRD 80, part F). */
  unsearched?: boolean;
  /**
   * Lists other entries (an index, a topic, an author): the site's search
   * finds it by its title and address, not by their words.
   */
  hub?: boolean;
  /**
   * Behind a password (PRD 80, part C): its title and words stay off share
   * cards too. Always noindex.
   */
  private?: boolean;
  /**
   * When what this entry says next changes on its own (ISO): an
   * early-access lock lifting (PRD 94, part B). The site's search is
   * built again from then.
   */
  until?: string;
};
/** A kind of public content that belongs in the sitemap and llms files. */
export type SeoSource = { name: string; entries: () => Promise<SeoEntry[]> };

export type SiteIdentity = { name: string; summary: string; robots?: string };
export const defaultIdentity: SiteIdentity = {
  name: siteDefaults.name,
  summary: siteDefaults.summary,
};

export async function collect(sources: SeoSource[]) {
  const lists = await Promise.all(sources.map((source) => source.entries()));
  const seen = new Set<string>();
  return lists.flat().filter((entry) => {
    if (seen.has(entry.path)) return false;
    seen.add(entry.path);
    return true;
  });
}

/** What the sitemap and llms files list: pages search engines may index. */
export async function listed(sources: SeoSource[]) {
  return (await collect(sources)).filter((entry) => !entry.noindex);
}

/** Every address the sources answer at. */
export async function pathsOf(sources: SeoSource[]) {
  return new Set((await collect(sources)).map((entry) => entry.path));
}

export function robotsTxt(origin: string, identity: SiteIdentity) {
  const lines = [
    `# ${identity.name}. Search engines and assistants are welcome:`,
    `# ${welcomedBots.join(", ")}.`,
    "User-agent: *",
    "Allow: /",
    ...appPaths.map((path) => `Disallow: /${path}/`),
    ...appPaths.map((path) => `Disallow: /${path}$`),
    // With a query too: a feature page's Try it is /sign-in?demo=1 (PRD 106).
    ...appPaths.map((path) => `Disallow: /${path}?`),
  ];
  if (identity.robots?.trim()) lines.push("", identity.robots.trim());
  lines.push("", `Sitemap: ${absoluteUrl(origin, "/sitemap.xml")}`, "");
  return lines.join("\n");
}

export function sitemapXml(origin: string, entries: SeoEntry[]) {
  const url = (path: string) => escapeHtml(absoluteUrl(origin, path));
  const urls = entries
    .map((entry) => {
      // Each language of a page lists every language, itself included.
      const links = (entry.alternates ?? [])
        .map(
          (alternate) =>
            `<xhtml:link rel="alternate" hreflang="${escapeHtml(alternate.hreflang)}" href="${url(alternate.path)}"/>`,
        )
        .join("");
      return `  <url><loc>${url(entry.path)}</loc><lastmod>${entry.lastmod.slice(0, 10)}</lastmod>${links}</url>`;
    })
    .join("\n");
  const xhtml = entries.some((entry) => entry.alternates?.length)
    ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xhtml}>\n${urls}\n</urlset>\n`;
}

/** The llmstxt.org format: name, summary, then a linked list of pages. */
export function llmsTxt(
  origin: string,
  identity: SiteIdentity,
  entries: SeoEntry[],
) {
  const list = entries
    .map(
      (entry) =>
        `- [${entry.title}](${absoluteUrl(origin, entry.path)})${entry.description ? `: ${entry.description}` : ""}`,
    )
    .join("\n");
  return `# ${identity.name}\n\n> ${identity.summary}\n\nThe full text of every page is at ${absoluteUrl(origin, "/llms-full.txt")}.\n\n## Pages\n\n${list}\n`;
}

export function llmsFullTxt(
  origin: string,
  identity: SiteIdentity,
  entries: SeoEntry[],
) {
  const pages = entries.map((entry) =>
    [
      `## ${entry.title}`,
      "",
      `URL: ${absoluteUrl(origin, entry.path)}`,
      entry.description ? `\n${entry.description}` : "",
      entry.text ? `\n${entry.text}` : "",
    ].join("\n"),
  );
  return `# ${identity.name}\n\n> ${identity.summary}\n\n${pages.join("\n\n---\n\n")}\n`;
}
