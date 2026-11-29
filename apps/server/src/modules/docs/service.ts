/*
 * Public product docs (PRD 40): Markdown files in `docs/public/NN-slug.md`
 * with `title`, `summary`, `section` and an optional `updated` date in their
 * frontmatter. They ship with the code and read like the handbook's pages,
 * but anyone may read them at /docs.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type Doc,
  type DocSearchResult,
  type DocSection,
  type DocSummary,
  handbookSlugSchema,
  reservedDocSlugs,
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
    source: `docs/public/${file}`,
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
};

export function createPublicDocs(options: PublicDocsOptions = {}) {
  const dir =
    options.dir === null
      ? null
      : findDocsFolder("public", options.dir ?? undefined);
  let cache: Promise<Doc[]> | null = null;
  let warned = false;

  async function load(): Promise<Doc[]> {
    if (!dir || !existsSync(dir)) {
      if (!warned) {
        options.logger?.warn({ dir }, "Public docs folder not found");
        warned = true;
      }
      return [];
    }
    const files = (await readdir(dir)).filter((file) => fileName.test(file));
    const docs = await Promise.all(
      files.map(async (file) => {
        const path = join(dir, file);
        const [source, info] = await Promise.all([
          readFile(path, "utf8"),
          stat(path),
        ]);
        return parseDoc(file, source, info.mtime);
      }),
    );
    return docs
      .filter((doc): doc is Doc => doc !== null)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }

  async function all() {
    if (options.reload) return load();
    cache ??= load().catch((error: unknown) => {
      cache = null;
      throw error;
    });
    return cache;
  }

  return {
    dir,
    all,
    async index() {
      return { sections: sectionsOf(await all()) };
    },
    /** A doc with the sidebar and the docs before and after it. */
    async page(slug: string) {
      const docs = await all();
      const at = docs.findIndex((doc) => doc.slug === slug);
      const doc = docs[at];
      if (!doc) return null;
      const near = (index: number) => {
        const other = docs[index];
        return other ? summaryOf(other) : null;
      };
      return {
        doc,
        sections: sectionsOf(docs),
        previous: near(at - 1),
        next: near(at + 1),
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
