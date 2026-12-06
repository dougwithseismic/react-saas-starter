/*
 * Public product docs (PRD 40): Markdown files in `docs/public/NN-slug.md`
 * with `title`, `summary` and `section` in their frontmatter. Each doc's
 * date is its last commit on main, from the committed docs history (PRD
 * 117, history.ts). Its `covers-<kind>` and `sources` lines declare what it
 * documents, for the coverage report (coverage.ts), and never leave the
 * server. They ship with the code and read like the handbook's pages, but
 * anyone may read them at /docs. A translation (PRD 60) is the same
 * file name in a folder named for one of the site's languages
 * (`docs/public/fr/NN-slug.md`), served at /fr/docs/<slug> while that
 * language is on and the original exists.
 *
 * A line like `::video{demo="affiliates"}` plays a library video (PRD 89):
 * a page resolves each to its media id, with the video's player in
 * `media`. One that doesn't parse or isn't in the library is left out and
 * logged as an error; the docs check (tests/unit/public-docs.test.ts)
 * keeps that from shipping.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type Doc,
  type DocChange,
  type DocDeclarations,
  type DocSearchResult,
  type DocSection,
  type DocSummary,
  defaultSiteLanguages,
  docDeclarations,
  docPath,
  docVideosIn,
  formatDocVideo,
  handbookSlugSchema,
  localisedDocPath,
  type MediaManifest,
  type PageAlternate,
  replaceDocVideos,
  reservedDocSlugs,
  type SiteLanguagesInput,
  siteLanguage,
  withoutDocVideos,
} from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";
import { docVideoId } from "../demo/clips.js";
import {
  extractHeadings,
  findDocsFolder,
  parseFrontmatter,
  rankMatches,
} from "../handbook/service.js";
import { idsNamedIn } from "../media/usage-index.js";
import { type DocsHistory, docsHistory } from "./history.js";

/** A doc's file name: its place in the order, then its slug. */
export const docFileName = /^(\d+)-([a-z0-9-]+)\.md$/;
/** Whether a folder in the docs holds a site language's copies (PRD 60). */
export const isLanguageFolder = (name: string) =>
  siteLanguage(name)?.code === name;
const reserved = new Set<string>(reservedDocSlugs);

export function parseDoc(
  file: string,
  source: string,
  modified: Date,
  /** The language folder a translation is in (PRD 60), like "fr/". */
  folder = "",
): Doc | null {
  const name = docFileName.exec(file);
  if (!name?.[1] || !name[2] || reserved.has(name[2])) return null;
  const slug = handbookSlugSchema.safeParse(name[2]);
  if (!slug.success) return null;
  const { data, body } = parseFrontmatter(source);
  const order = Number(data.order ?? name[1]);
  // The title shows from the frontmatter, so a leading H1 would repeat it.
  const markdown = body.trim().replace(/^#\s+[^\n]*\n+/, "");
  return {
    slug: slug.data,
    title: data.title || slug.data,
    summary: data.summary ?? "",
    section: data.section || "Docs",
    order: Number.isFinite(order) ? order : Number(name[1]),
    updatedAt: modified.toISOString(),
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
  /** The media library, for the videos docs play (PRD 89). */
  media?: { manifestOf(ids: string[]): Promise<MediaManifest> };
  /** Each doc's date and the docs' changes (PRD 117); the committed one. */
  history?: DocsHistory;
};

/**
 * Every doc and its translations, by language and then slug, and what each
 * original declares it covers (PRD 117).
 */
type Library = {
  docs: Doc[];
  translations: Map<string, Map<string, Doc>>;
  declared: { doc: Doc; declares: DocDeclarations }[];
};

/** When the docs as a whole last changed: the newest doc's date. */
export const latestOf = (docs: Pick<Doc, "updatedAt">[]) =>
  docs.reduce<string | null>(
    (max, doc) => (!max || doc.updatedAt > max ? doc.updatedAt : max),
    null,
  );

const byOrder = (a: Doc, b: Doc) =>
  a.order - b.order || a.title.localeCompare(b.title);

export function createPublicDocs(options: PublicDocsOptions = {}) {
  const dir =
    options.dir === null
      ? null
      : findDocsFolder("public", options.dir ?? undefined);
  // Whether this install has public docs, decided once, at start.
  const hadDocs = Boolean(dir && existsSync(dir));
  const languages = options.languages ?? (async () => defaultSiteLanguages);
  const history = options.history ?? docsHistory;
  let cache: Promise<Library> | null = null;
  let warned = false;

  async function readFolder(folder: string, prefix: string) {
    const files = (await readdir(folder)).filter((file) =>
      docFileName.test(file),
    );
    const docs = await Promise.all(
      files.map(async (file) => {
        const path = join(folder, file);
        const [source, info] = await Promise.all([
          readFile(path, "utf8"),
          stat(path),
        ]);
        // Its last commit on main; the file's own time when the history
        // doesn't have it (a folder outside the repo).
        const dated = history.pages[`docs/public/${prefix}${file}`]?.date;
        const doc = parseDoc(
          file,
          source,
          dated ? new Date(dated) : info.mtime,
          prefix,
        );
        return doc && { doc, source };
      }),
    );
    return docs.filter((each) => each !== null);
  }

  async function load(): Promise<Library> {
    if (!dir || !existsSync(dir)) {
      if (!warned) {
        options.logger?.warn({ dir }, "Public docs folder not found");
        warned = true;
      }
      return { docs: [], translations: new Map(), declared: [] };
    }
    const entries = await readdir(dir, { withFileTypes: true });
    const declared = (await readFolder(dir, ""))
      .map(({ doc, source }) => ({
        doc,
        declares: docDeclarations(parseFrontmatter(source).data),
      }))
      .sort((a, b) => byOrder(a.doc, b.doc));
    const docs = declared.map(({ doc }) => doc);
    const originals = new Map(docs.map((doc) => [doc.slug, doc]));
    // A folder named for a language holds that language's copies, each
    // named like the doc it translates (PRD 60). Others are ignored.
    const translations = new Map<string, Map<string, Doc>>();
    for (const entry of entries) {
      const code = entry.name;
      if (!entry.isDirectory() || !isLanguageFolder(code)) continue;
      const copies = new Map<string, Doc>();
      for (const { doc: copy } of await readFolder(
        join(dir, code),
        `${code}/`,
      )) {
        const original = originals.get(copy.slug);
        if (!original) continue;
        // In the original's place in the reading order.
        copies.set(copy.slug, { ...copy, order: original.order });
      }
      if (copies.size > 0) translations.set(code, copies);
    }
    return { docs, translations, declared };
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

  /**
   * A doc with each `::video` line resolved (PRD 89): in canonical form
   * (`src="media:<id>"`) when the library has the video, with its player
   * in `media`; left out, and logged, when it doesn't parse or isn't there
   * (quietly for a feature's clip that isn't published yet).
   */
  async function withVideos(doc: Doc): Promise<{
    doc: Doc;
    media?: MediaManifest;
  }> {
    const { videos, problems } = docVideosIn(doc.markdown);
    if (!videos.length && !problems.length) return { doc };
    const ids = [...new Set(videos.map(docVideoId))];
    // The doc still shows when the library can't be read: without its
    // videos, as when they aren't published.
    let media: MediaManifest = {};
    let unread = false;
    try {
      media = (await options.media?.manifestOf(ids)) ?? {};
    } catch (error) {
      unread = true;
      options.logger?.error(
        {
          doc: doc.source,
          errorName: error instanceof Error ? error.name : "Error",
          detail: error instanceof Error ? error.message : String(error),
        },
        "Reading a doc's videos from the media library failed; it shows without them",
      );
    }
    // The line as written, since the body's line numbers aren't the file's.
    const lines = doc.markdown.split(/\r\n|\r|\n/);
    const markdown = replaceDocVideos(doc.markdown, (video, line) => {
      const directive = lines[line - 1];
      if (!video) {
        options.logger?.error(
          {
            doc: doc.source,
            directive,
            problem: problems.find((each) => each.line === line)?.problem,
          },
          "A doc's video line doesn't parse; it's left out",
        );
        return null;
      }
      const id = docVideoId(video);
      if (!media[id]?.video) {
        // A feature's clip that isn't recorded yet is left out quietly
        // (PRD 91): the doc is ready for it, and it shows once published.
        if (unread || video.demo) return null;
        options.logger?.error(
          { doc: doc.source, directive, video: `media:${id}` },
          "A doc's video isn't in the media library; it's left out.",
        );
        return null;
      }
      // On a block of its own, whatever was written around it.
      return `\n${formatDocVideo({ ...video, id, demo: undefined })}\n`;
    });
    return { doc: { ...doc, markdown }, media };
  }

  return {
    dir,
    all,
    /**
     * The library videos each doc and translation plays (PRD 89), for the
     * media library's "Used on".
     */
    /**
     * `strict` is the media library about to delete: if the docs folder
     * was here when the server started and can't be found now, that's an
     * error, not "no docs". An install that never had one (the buyer
     * removed `docs/public`, or `dir` is null) has no docs to ask.
     */
    async videoUses({ strict = false }: { strict?: boolean } = {}) {
      if (strict && hadDocs && !(dir && existsSync(dir)))
        throw new Error("The public docs folder was here and can't be found");
      const { docs, translations } = await library();
      const uses = (doc: Doc, path: string) => {
        // The videos it plays, and any library file its Markdown names,
        // read as the database's sources are (idsNamedIn): an image or a
        // PDF by its /media address, or by its place in a bucket.
        const ids = [
          ...new Set([
            ...docVideosIn(doc.markdown).videos.map(docVideoId),
            ...idsNamedIn(doc.markdown),
          ]),
        ];
        return ids.length ? [{ slug: path, title: doc.title, path, ids }] : [];
      };
      return [
        ...docs.flatMap((doc) => uses(doc, docPath(doc.slug))),
        ...[...translations].flatMap(([code, copies]) =>
          [...copies.values()].flatMap((doc) =>
            uses(doc, localisedDocPath(code, doc.slug)),
          ),
        ),
      ];
    },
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
      const docs = await all();
      return { sections: sectionsOf(docs), updatedAt: latestOf(docs) };
    },
    /**
     * What changed in the docs, newest first (PRD 117): each commit on main
     * that changed a doc still there, in the original language.
     */
    async changes(): Promise<{
      updatedAt: string | null;
      changes: DocChange[];
    }> {
      const docs = await all();
      const bySource = new Map(docs.map((doc) => [doc.source, doc]));
      return {
        updatedAt: latestOf(docs),
        changes: history.changes.flatMap((change) => {
          const doc = bySource.get(change.file);
          return doc
            ? [
                {
                  slug: doc.slug,
                  title: doc.title,
                  section: doc.section,
                  date: change.date,
                  line: change.line,
                  added: change.added,
                },
              ]
            : [];
        }),
      };
    },
    /** Each original doc with what it declares it covers (PRD 117). */
    async declared() {
      return (await library()).declared;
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
      const found = docs[at];
      if (!found) return null;
      const { doc, media } = await withVideos(found);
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
        ...(media ? { media } : {}),
      };
    },
    async search(query: string): Promise<DocSearchResult[]> {
      // A video line is a player, not words to match (PRD 89).
      const docs = (await all()).map((doc) => ({
        ...doc,
        markdown: withoutDocVideos(doc.markdown),
      }));
      return rankMatches(docs, query).map(({ page, found }) => ({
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
