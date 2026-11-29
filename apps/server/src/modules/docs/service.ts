/*
 * Public product docs (PRD 40): Markdown files in `docs/public/NN-slug.md`
 * with `title`, `summary`, `section` and an optional `updated` date in their
 * frontmatter. They ship with the code and read like the handbook's pages,
 * but anyone may read them at /docs. A translation (PRD 60) is the same
 * file name in a folder named for one of the site's languages
 * (`docs/public/fr/NN-slug.md`), served at /fr/docs/<slug> while that
 * language is on and the original exists.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type Doc,
  type DocSearchResult,
  type DocSection,
  type DocSummary,
  defaultSiteLanguages,
  docPath,
  handbookSlugSchema,
  localisedDocPath,
  type PageAlternate,
  reservedDocSlugs,
  type SiteLanguagesInput,
  siteLanguage,
} from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";
import {
  extractHeadings,
  findDocsFolder,
  parseFrontmatter,
  rankMatches,
} from "../handbook/service.js";

const fileName = /^(\d+)-([a-z0-9-]+)\.md$/;
const reserved = new Set<string>(reservedDocSlugs);

export function parseDoc(
  file: string,
  source: string,
  modified: Date,
  /** The language folder a translation is in (PRD 60), like "fr/". */
  folder = "",
): Doc | null {
  const name = fileName.exec(file);
  if (!name?.[1] || !name[2] || reserved.has(name[2])) return null;
  const slug = handbookSlugSchema.safeParse(name[2]);
  if (!slug.success) return null;
  const { data, body } = parseFrontmatter(source);
  const order = Number(data.order ?? name[1]);
  const updated = new Date(data.updated ?? "");
  // The title shows from the frontmatter, so a leading H1 would repeat it.
  const markdown = body.trim().replace(/^#\s+[^\n]*\n+/, "");
  return {
    slug: slug.data,
    title: data.title || slug.data,
    summary: data.summary ?? "",
    section: data.section || "Docs",
    order: Number.isFinite(order) ? order : Number(name[1]),
    updatedAt: (Number.isNaN(updated.getTime())
      ? modified
      : updated
    ).toISOString(),
    source: `docs/public/${folder}${file}`,
    markdown,
    headings: extractHeadings(markdown),
  };
}

const summaryOf = ({
  markdown: _m,
  headings: _h,
  source: _s,
  ...summary
}: Doc): DocSummary => summary;

/** Docs grouped by section, sections in the order their first doc comes. */
export function sectionsOf(docs: Doc[]): DocSection[] {
  const sections = new Map<string, DocSummary[]>();
  for (const doc of docs) {
    const list = sections.get(doc.section) ?? [];
    list.push(summaryOf(doc));
    sections.set(doc.section, list);
  }
  return [...sections].map(([name, list]) => ({ name, docs: list }));
}

export type PublicDocsOptions = {
  dir?: string | null;
  /** Re-read the files on every request (development), or once. */
  reload?: boolean;
  logger?: Logger;
  /**
   * The site's languages (PRD 60), from Site settings: a translation in
   * `docs/public/<code>/` is served only while the site offers its language.
   */
  languages?: () => Promise<SiteLanguagesInput>;
};

/** Every doc and its translations, by language and then slug. */
type Library = { docs: Doc[]; translations: Map<string, Map<string, Doc>> };

const byOrder = (a: Doc, b: Doc) =>
  a.order - b.order || a.title.localeCompare(b.title);

export function createPublicDocs(options: PublicDocsOptions = {}) {
  const dir =
    options.dir === null
      ? null
      : findDocsFolder("public", options.dir ?? undefined);
  const languages = options.languages ?? (async () => defaultSiteLanguages);
  let cache: Promise<Library> | null = null;
  let warned = false;

  async function readFolder(folder: string, prefix: string) {
    const files = (await readdir(folder)).filter((file) => fileName.test(file));
    const docs = await Promise.all(
      files.map(async (file) => {
        const path = join(folder, file);
        const [source, info] = await Promise.all([
          readFile(path, "utf8"),
          stat(path),
        ]);
        return parseDoc(file, source, info.mtime, prefix);
      }),
    );
    return docs.filter((doc): doc is Doc => doc !== null);
  }

  async function load(): Promise<Library> {
    if (!dir || !existsSync(dir)) {
      if (!warned) {
        options.logger?.warn({ dir }, "Public docs folder not found");
        warned = true;
      }
      return { docs: [], translations: new Map() };
    }
    const entries = await readdir(dir, { withFileTypes: true });
    const docs = (await readFolder(dir, "")).sort(byOrder);
    const originals = new Map(docs.map((doc) => [doc.slug, doc]));
    // A folder named for a language holds that language's copies, each
    // named like the doc it translates (PRD 60). Others are ignored.
    const translations = new Map<string, Map<string, Doc>>();
    for (const entry of entries) {
      const code = siteLanguage(entry.name)?.code;
      if (!entry.isDirectory() || code !== entry.name) continue;
      const copies = new Map<string, Doc>();
      for (const copy of await readFolder(join(dir, code), `${code}/`)) {
        const original = originals.get(copy.slug);
        if (!original) continue;
        // In the original's place in the reading order.
        copies.set(copy.slug, { ...copy, order: original.order });
      }
      if (copies.size > 0) translations.set(code, copies);
    }
    return { docs, translations };
  }

  async function library() {
    if (options.reload) return load();
    cache ??= load().catch((error: unknown) => {
      cache = null;
      throw error;
    });
    return cache;
  }
  async function all() {
    return (await library()).docs;
  }
  /**
   * The languages the site offers that a doc is translated into, in the
   * site's order, with the site's default language.
   */
  async function languagesOf(slug: string) {
    const [{ translations }, site] = await Promise.all([
      library(),
      languages(),
    ]);
    return {
      site,
      codes: site.languages.filter((code) => translations.get(code)?.has(slug)),
    };
  }
  /** Every language a doc is in, when there's more than one. */
  function alternatesOf(
    slug: string,
    defaultLanguage: string,
    codes: string[],
  ): PageAlternate[] {
    if (codes.length === 0) return [];
    return [
      { language: defaultLanguage, path: docPath(slug), isDefault: true },
      ...codes.map((language) => ({
        language,
        path: localisedDocPath(language, slug),
        isDefault: false,
      })),
    ];
  }

  return {
    dir,
    all,
    /**
     * Every translated doc in the languages the site offers, by language
     * in the site's order, each with the languages it's in.
     */
    async translated() {
      const [{ translations }, site] = await Promise.all([
        library(),
        languages(),
      ]);
      return {
        defaultLanguage: site.defaultLanguage,
        languages: site.languages.flatMap((code) => {
          const copies = translations.get(code);
          return copies ? [{ code, docs: [...copies.values()] }] : [];
        }),
        languagesOf: (slug: string) =>
          site.languages.filter((code) => translations.get(code)?.has(slug)),
      };
    },
    async index() {
      return { sections: sectionsOf(await all()) };
    },
    /**
     * A doc with the sidebar and the docs before and after it. With a
     * language (PRD 60), its translation, beside the other docs translated
     * into it; null when there's none or the site doesn't offer it.
     */
    async page(
      slug: string,
      { language = null }: { language?: string | null } = {},
    ) {
      const [{ docs: originals, translations }, { site, codes }] =
        await Promise.all([library(), languagesOf(slug)]);
      if (language && !codes.includes(language as never)) return null;
      const docs = language
        ? [...(translations.get(language)?.values() ?? [])].sort(byOrder)
        : originals;
      const at = docs.findIndex((doc) => doc.slug === slug);
      const doc = docs[at];
      if (!doc) return null;
      const near = (index: number) => {
        const other = docs[index];
        return other ? summaryOf(other) : null;
      };
      const alternates = alternatesOf(slug, site.defaultLanguage, codes);
      return {
        doc,
        sections: sectionsOf(docs),
        previous: near(at - 1),
        next: near(at + 1),
        language: language ?? site.defaultLanguage,
        path: localisedDocPath(language, slug),
        ...(alternates.length > 1 ? { alternates } : {}),
      };
    },
    async search(query: string): Promise<DocSearchResult[]> {
      return rankMatches(await all(), query).map(({ page, found }) => ({
        slug: page.slug,
        title: page.title,
        section: page.section,
        heading: found.heading,
        excerpt: found.excerpt || page.summary,
        matches: found.matches,
      }));
    },
  };
}
export type PublicDocs = ReturnType<typeof createPublicDocs>;
