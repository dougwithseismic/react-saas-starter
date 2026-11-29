/*
 * The handbook: Markdown files in `docs/handbook/NN-slug.md`, each with a
 * small frontmatter block, plus a generated reference page. Coding agents read
 * the files from the repo; admins and browser agents read them here.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type HandbookArea,
  type HandbookHeading,
  type HandbookPage,
  type HandbookPageSummary,
  type HandbookSearchResult,
  handbookAreaSchema,
  handbookSlugSchema,
  headingId,
} from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";

const fileName = /^(\d+)-([a-z0-9-]+)\.md$/;

// Splits `---\nkey: value\n---\n` off the top. Values are plain strings, as
// the handbook's frontmatter only holds title, summary, area and order.
export function parseFrontmatter(source: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {} as Record<string, string>, body: source };
  const data: Record<string, string> = {};
  for (const line of match[1]?.split(/\r?\n/) ?? []) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair?.[1]) continue;
    data[pair[1]] = (pair[2] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { data, body: source.slice(match[0].length) };
}

// Lines outside fenced code blocks, with their index.
export function proseLines(markdown: string) {
  const lines: { text: string; index: number }[] = [];
  let fence: string | null = null;
  markdown.split(/\r?\n/).forEach((text, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (marker) {
      if (!fence) fence = marker[0] ?? null;
      else if (marker[0] === fence) fence = null;
      return;
    }
    if (!fence) lines.push({ text, index });
  });
  return lines;
}

export function extractHeadings(markdown: string): HandbookHeading[] {
  const seen = new Map<string, number>();
  const headings: HandbookHeading[] = [];
  for (const { text } of proseLines(markdown)) {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(text);
    if (!match?.[1] || !match[2]) continue;
    const depth = match[1].length;
    const label = match[2].trim();
    // Every heading takes an id, so ids agree with the rendered page.
    const id = headingId(label, seen);
    if (depth === 2 || depth === 3)
      headings.push({ depth, text: label.replace(/`/g, ""), id });
  }
  return headings;
}

// A matching line as readable text: no heading marks, list bullets, links'
// targets or emphasis.
function plainLine(line: string) {
  return (
    line
      .replace(/^\s*(#{1,6}|[-*+]|\d+\.|>|\|)\s*/, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // A table row's cells, apart.
      .replace(/\s*\|\s*$/, "")
      .replace(/\s*\|\s*/g, " · ")
      .replace(/[*`]/g, "")
      // Underscores that mark emphasis go; ones inside a name (STRIPE_SECRET_KEY) stay.
      .replace(/(^|[^\w])_+|_+(?=[^\w]|$)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function excerptAround(line: string, query: string) {
  const text = plainLine(line);
  if (text.length <= 160) return text;
  const at = Math.max(0, text.toLowerCase().indexOf(query) - 60);
  const cut = text.slice(at, at + 160);
  return `${at > 0 ? "…" : ""}${cut}${at + 160 < text.length ? "…" : ""}`;
}

/**
 * Where `needle` (lower case) first appears in a page's Markdown: how many
 * lines match, the readable line and the nearest heading above it.
 */
export function findMatches(markdown: string, needle: string) {
  const lines = markdown.split(/\r?\n/);
  let matches = 0;
  let first: number | null = null;
  lines.forEach((line, index) => {
    if (!line.toLowerCase().includes(needle)) return;
    matches += 1;
    first ??= index;
  });
  let heading: HandbookHeading | null = null;
  if (first !== null) {
    const seen = new Map<string, number>();
    for (const { text, index } of proseLines(markdown)) {
      if (index > first) break;
      const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(text);
      if (!match?.[1] || !match[2]) continue;
      const label = match[2].trim();
      const id = headingId(label, seen);
      const depth = match[1].length;
      if (depth === 2 || depth === 3)
        heading = { depth, text: label.replace(/`/g, ""), id };
    }
  }
  const excerpt =
    first === null ? "" : excerptAround(lines[first] ?? "", needle);
  return { matches, heading, excerpt };
}

/** Pages matching a query, title matches first, then by matching lines. */
export function rankMatches<P extends { title: string; markdown: string }>(
  pages: P[],
  query: string,
) {
  const needle = query.toLowerCase();
  const found: { page: P; found: ReturnType<typeof findMatches> }[] = [];
  const scores = new Map<P, number>();
  for (const page of pages) {
    const result = findMatches(page.markdown, needle);
    const inTitle = page.title.toLowerCase().includes(needle);
    if (!result.matches && !inTitle) continue;
    found.push({ page, found: result });
    scores.set(page, (inTitle ? 1000 : 0) + result.matches);
  }
  return found
    .sort((a, b) => (scores.get(b.page) ?? 0) - (scores.get(a.page) ?? 0))
    .slice(0, 20);
}

export function searchPages(
  pages: HandbookPage[],
  query: string,
): HandbookSearchResult[] {
  return rankMatches(pages, query).map(({ page, found }) => ({
    slug: page.slug,
    title: page.title,
    area: page.area,
    heading: found.heading,
    excerpt: found.excerpt || page.summary,
    matches: found.matches,
  }));
}

export function parsePage(file: string, source: string): HandbookPage | null {
  const name = fileName.exec(file);
  if (!name?.[1] || !name[2]) return null;
  const slug = handbookSlugSchema.safeParse(name[2]);
  if (!slug.success) return null;
  const { data, body } = parseFrontmatter(source);
  const area = handbookAreaSchema.safeParse(data.area);
  const order = Number(data.order ?? name[1]);
  // The page title is shown from the frontmatter, so a leading H1 repeats it.
  const markdown = body.trim().replace(/^#\s+[^\n]*\n+/, "");
  return {
    slug: slug.data,
    title: data.title || slug.data,
    summary: data.summary ?? "",
    area: area.success ? area.data : "Platform",
    order: Number.isFinite(order) ? order : Number(name[1]),
    generated: false,
    source: `docs/handbook/${file}`,
    markdown,
    headings: extractHeadings(markdown),
  };
}

// The folder is found from the server's own location and the working
// directory, so it works from source (`apps/server/src`), from the build
// (`apps/server/dist`) and in the container (`/workspace`).
export function findHandbookDir(given?: string) {
  return findDocsFolder("handbook", given);
}

/** `docs/<name>` in the repo or the container, or the given path. */
export function findDocsFolder(name: string, given?: string) {
  if (given) return resolve(given);
  const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (let depth = 0; depth < 8; depth += 1) {
      const candidate = join(dir, "docs", name);
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export type GeneratedPage = {
  slug: string;
  title: string;
  summary: string;
  area: HandbookArea;
  order: number;
  build: () => Promise<string>;
};

export type HandbookOptions = {
  dir?: string | null;
  // Reload the files on every request (development), or read them once.
  reload?: boolean;
  generated?: GeneratedPage[];
  logger?: Logger;
};

export function createHandbook(options: HandbookOptions = {}) {
  const dir =
    options.dir === null ? null : findHandbookDir(options.dir ?? undefined);
  const generated = options.generated ?? [];
  let cache: Promise<HandbookPage[]> | null = null;
  let warned = false;

  async function loadFiles(): Promise<HandbookPage[]> {
    if (!dir || !existsSync(dir)) {
      if (!warned) {
        options.logger?.warn(
          { dir },
          "Handbook folder not found; Admin → Docs will be empty",
        );
        warned = true;
      }
      return [];
    }
    const files = (await readdir(dir)).filter((file) => fileName.test(file));
    const pages = await Promise.all(
      files.map(async (file) =>
        parsePage(file, await readFile(join(dir, file), "utf8")),
      ),
    );
    return pages.filter((page): page is HandbookPage => page !== null);
  }

  async function files() {
    if (options.reload) return loadFiles();
    cache ??= loadFiles().catch((error: unknown) => {
      cache = null;
      throw error;
    });
    return cache;
  }

  async function buildGenerated(page: GeneratedPage): Promise<HandbookPage> {
    const markdown = (await page.build()).trim();
    return {
      slug: page.slug,
      title: page.title,
      summary: page.summary,
      area: page.area,
      order: page.order,
      generated: true,
      source: null,
      markdown,
      headings: extractHeadings(markdown),
    };
  }

  const byOrder = (a: HandbookPageSummary, b: HandbookPageSummary) =>
    a.order - b.order || a.title.localeCompare(b.title);

  async function summaries(): Promise<HandbookPageSummary[]> {
    const written = (await files()).map(
      ({ markdown: _m, headings: _h, ...summary }) => summary,
    );
    const slugs = new Set(written.map((page) => page.slug));
    const virtual = generated
      .filter((page) => !slugs.has(page.slug))
      .map(({ build: _build, ...summary }) => ({
        ...summary,
        generated: true,
        source: null,
      }));
    return [...written, ...virtual].sort(byOrder);
  }

  async function page(slug: string): Promise<HandbookPage | null> {
    const written = (await files()).find((item) => item.slug === slug);
    if (written) return written;
    const virtual = generated.find((item) => item.slug === slug);
    return virtual ? buildGenerated(virtual) : null;
  }

  async function all(): Promise<HandbookPage[]> {
    const list = await summaries();
    const pages = await Promise.all(list.map((item) => page(item.slug)));
    return pages.filter((item): item is HandbookPage => item !== null);
  }

  return {
    dir,
    list: summaries,
    page,
    all,
    async search(query: string) {
      return searchPages(await all(), query);
    },
    // Every page as one Markdown document, for pasting into an agent.
    async markdown() {
      const pages = await all();
      const toc = pages
        .map((item) => `- ${item.title} (${item.slug}): ${item.summary}`)
        .join("\n");
      const body = pages
        .map(
          (item) =>
            `<!-- handbook: ${item.slug} -->\n# ${item.title}\n\n${item.markdown}`,
        )
        .join("\n\n---\n\n");
      return `# Handbook\n\nEvery page of this product's handbook, in order.\n\n${toc}\n\n---\n\n${body}\n`;
    },
  };
}
export type Handbook = ReturnType<typeof createHandbook>;
