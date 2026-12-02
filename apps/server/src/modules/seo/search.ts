/*
 * Site search (PRD 80, part F): an index of what the site publishes, built
 * from the same sources as the sitemap and llms files, at most once every
 * ten seconds and again after any admin change, or when an early-access
 * lock on something in it lifts (PRD 94, part B). Password-protected pages
 * and pages an admin leaves out are never in it.
 */
import {
  indexEntry,
  markdownText,
  type SearchDoc,
  type SiteSearchResult,
  searchDocs,
} from "@repo/contracts";
import type { SeoSource } from "./files.js";

/** The language an address is in: its first segment when that's one of the site's other languages. */
function languageOf(path: string, languages: string[]) {
  const first = path.split("/")[1] ?? "";
  return languages.includes(first) ? first : null;
}

export function createSiteSearch({
  sources,
  languages,
  ttl = 10_000,
}: {
  sources: SeoSource[];
  /** The site's languages besides its default. */
  languages: () => Promise<string[]>;
  ttl?: number;
}) {
  let last: {
    at: number;
    // When it must be built again: the first lift in it.
    until: number;
    index: Promise<{
      languages: string[];
      docs: Map<string | null, SearchDoc[]>;
      until: number;
    }>;
  } | null = null;
  async function build() {
    const [lists, codes] = await Promise.all([
      Promise.all(
        sources.map(async (source) =>
          (await source.entries()).map((entry) => ({
            ...entry,
            kind: source.name,
          })),
        ),
      ),
      languages(),
    ]);
    const docs = new Map<string | null, SearchDoc[]>();
    const seen = new Set<string>();
    let lifts = Number.POSITIVE_INFINITY;
    for (const entry of lists.flat()) {
      const at = entry.until ? Date.parse(entry.until) : Number.NaN;
      if (at < lifts) lifts = at;
      if (seen.has(entry.path)) continue;
      seen.add(entry.path);
      if (entry.private || entry.unsearched) continue;
      const language = languageOf(entry.path, codes);
      let bucket = docs.get(language);
      if (!bucket) {
        bucket = [];
        docs.set(language, bucket);
      }
      // A list of other entries is found by what it's called, not their
      // words; a guide's markdown is searched and shown as plain words.
      const text = entry.hub || !entry.text ? "" : markdownText(entry.text);
      bucket.push(indexEntry({ ...entry, text }, language));
    }
    return { languages: codes, docs, until: lifts };
  }
  function current() {
    const now = Date.now();
    if (!last || now - last.at > ttl || now >= last.until) {
      const entry = {
        at: now,
        until: Number.POSITIVE_INFINITY,
        index: build(),
      };
      void entry.index.then(
        (index) => {
          entry.until = index.until;
        },
        () => undefined,
      );
      entry.index.catch(() => {
        if (last === entry) last = null;
      });
      last = entry;
    }
    return last.index;
  }
  return {
    /** The best matches in one language: the site's default unless it offers `language`. */
    async search(
      query: string,
      { language, limit }: { language?: string; limit?: number } = {},
    ): Promise<SiteSearchResult[]> {
      const index = await current();
      const docs =
        index.docs.get(
          language && index.languages.includes(language) ? language : null,
        ) ?? [];
      return searchDocs(docs, query, limit);
    },
    /** Forgets the index, after an admin change. */
    clear() {
      last = null;
    },
  };
}
export type SiteSearch = ReturnType<typeof createSiteSearch>;
