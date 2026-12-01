/*
 * Site search (PRD 80, part F): the Search block and ⌘K on the live site,
 * over its published pages, answers, guides and tools in the visitor's
 * language. The server keeps the index; these rules rank and mark results,
 * the same for any caller.
 */
import { z } from "zod";

export const siteSearchLimits = {
  /** Characters in a query. */
  query: 100,
  /** Words of a query that count. */
  terms: 8,
  /** Results by default, and at most. */
  results: 8,
  maxResults: 20,
  /** Characters of text shown under a result. */
  snippet: 160,
};

/** What each kind of result is called on screen, by the source it came from. */
export const siteSearchKinds: Record<string, string> = {
  pages: "Page",
  answers: "Answer",
  docs: "Guide",
  tools: "Tool",
  // The store (PRD 93).
  products: "Product",
  categories: "Category",
};

export const siteSearchQuerySchema = z.object({
  q: z.string().max(siteSearchLimits.query).default(""),
  /** The language of the page searched from; the site's default when left out. */
  language: z.string().max(20).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(siteSearchLimits.maxResults)
    .default(siteSearchLimits.results),
});

/** A run of text, marked where it matched the query. */
const segmentSchema = z.object({
  text: z.string(),
  match: z.literal(true).optional(),
});
export type SearchSegment = z.infer<typeof segmentSchema>;

export const siteSearchResultSchema = z.object({
  path: z.string(),
  /** The source: pages, answers, docs or tools. */
  kind: z.string(),
  title: z.array(segmentSchema),
  /** Where the words matched in the text, or the description. */
  snippet: z.array(segmentSchema),
});
export type SiteSearchResult = z.infer<typeof siteSearchResultSchema>;

export const siteSearchResultsSchema = z.object({
  query: z.string(),
  results: z.array(siteSearchResultSchema),
});
export type SiteSearchResults = z.infer<typeof siteSearchResultsSchema>;

/** Something search can find. */
export type SearchEntry = {
  path: string;
  title: string;
  description: string;
  text?: string;
  kind: string;
  /**
   * A list of other entries (a topic, an index): found by its title and
   * address only, and after an entry with the same score.
   */
  hub?: boolean;
};

/** One field, as shown and as compared: the same length, so places carry over. */
type Field = { shown: string; folded: string };
/** An entry ready to search. */
export type SearchDoc = {
  path: string;
  kind: string;
  hub: boolean;
  /** The last part of its address, folded: "how-pricing-works". */
  slug: string;
  title: Field;
  description: Field;
  text: Field;
};

/**
 * Lower case without accents, one character for each: "Café" compares as
 * "cafe", and a Greek final sigma as any other. A character that would fold
 * into more than one (a ligature) is kept as it is, so a place in the
 * folded text is the same place in the text shown.
 */
function field(value: string): Field {
  const shown = value.normalize("NFC").replace(/\s/g, " ");
  let folded = "";
  for (const char of shown) {
    const plain = char.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    const one = plain.length === char.length ? plain : char.toLowerCase();
    folded += one.length !== char.length ? char : one === "ς" ? "σ" : one;
  }
  return { shown, folded };
}

/**
 * An entry ready to search. `language` is the site language its address
 * starts with, if any, so "/fr" isn't found by "fr".
 */
export function indexEntry(
  entry: SearchEntry,
  language?: string | null,
): SearchDoc {
  const parts = entry.path.split("/").filter(Boolean);
  if (language && parts[0] === language) parts.shift();
  return {
    path: entry.path,
    kind: entry.kind,
    hub: entry.hub ?? false,
    slug: field(parts.at(-1) ?? "").folded,
    title: field(entry.title),
    description: field(entry.description),
    text: field(entry.text ?? ""),
  };
}

/** The words of a query that count, folded like the text. */
export function searchTerms(query: string): string[] {
  const words = field(query.slice(0, siteSearchLimits.query))
    .folded.split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  return [...new Set(words)].slice(0, siteSearchLimits.terms);
}

const wordChar = /[\p{L}\p{M}\p{N}]/u;
/** Scripts written without spaces between words, where a word is found anywhere. */
const unspaced =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
type Hit = { at: number; start: boolean; whole: boolean };

/**
 * Where `term` is in `text`: at the start of a word if it's anywhere, else
 * inside one (for three letters or more, so "a" doesn't match everything,
 * or any length in a script without spaces, like Japanese).
 */
function find(text: string, term: string, from = 0, to = text.length): Hit[] {
  const hits: Hit[] = [];
  const inside = term.length >= 3 || unspaced.test(term);
  let at = text.indexOf(term, from);
  while (at !== -1 && at + term.length <= to) {
    const start = at === 0 || !wordChar.test(text[at - 1] ?? "");
    const end = at + term.length;
    if (start || inside)
      hits.push({
        at,
        start,
        whole:
          start && (end === text.length || !wordChar.test(text[end] ?? "")),
      });
    at = text.indexOf(term, at + 1);
  }
  return hits;
}
const best = (hits: Hit[]) =>
  hits.find((hit) => hit.whole) ?? hits.find((hit) => hit.start) ?? hits[0];

/** How well one field matches one term: whole words most, then word starts. */
function weigh(hit: Hit | undefined, weights: [number, number, number]) {
  if (!hit) return 0;
  return hit.whole ? weights[0] : hit.start ? weights[1] : weights[2];
}

/** The field's text in runs, marked where any term matches between from and to. */
function mark(
  { shown, folded }: Field,
  terms: string[],
  from = 0,
  to = shown.length,
): SearchSegment[] {
  const ranges = terms
    .flatMap((term) =>
      find(folded, term, from, to).map(
        (hit) => [hit.at, hit.at + term.length] as const,
      ),
    )
    .sort((a, b) => a[0] - b[0]);
  const segments: SearchSegment[] = [];
  let at = from;
  for (const [start, end] of ranges) {
    if (end <= at) continue;
    if (start > at) segments.push({ text: shown.slice(at, start) });
    segments.push({ text: shown.slice(Math.max(start, at), end), match: true });
    at = end;
  }
  if (at < to) segments.push({ text: shown.slice(at, to) });
  return segments
    .map((segment) => ({
      ...segment,
      text: segment.text.replace(/ {2,}/g, " "),
    }))
    .filter((segment) => segment.text);
}

/** A window of the text around its first match, cut at spaces. */
function excerpt(text: Field, terms: string[], at: number): SearchSegment[] {
  const length = siteSearchLimits.snippet;
  let from = Math.max(0, at - Math.floor(length / 3));
  if (from > 0) {
    const space = text.shown.indexOf(" ", from);
    from = space !== -1 && space < at ? space + 1 : from;
  }
  let to = Math.min(text.shown.length, from + length);
  if (to < text.shown.length) {
    const space = text.shown.lastIndexOf(" ", to);
    if (space > at) to = space;
  }
  // Never cut an emoji (or any pair of halves) in two.
  const half = (index: number) =>
    /[\uDC00-\uDFFF]/.test(text.shown[index] ?? "");
  if (half(from)) from -= 1;
  if (half(to)) to += 1;
  const segments = mark(text, terms, from, to);
  if (from > 0) segments.unshift({ text: "…" });
  if (to < text.shown.length) segments.push({ text: "…" });
  return segments;
}

/**
 * The entries that match every word of the query, best first: a word in
 * the title counts most, then in the description, then in the text; the
 * whole query in the title more again. A list of other entries counts half.
 */
export function searchDocs(
  docs: SearchDoc[],
  query: string,
  limit: number = siteSearchLimits.results,
): SiteSearchResult[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const phrase = terms.join(" ");
  const scored: {
    doc: SearchDoc;
    score: number;
    at: number | null;
    described: boolean;
  }[] = [];
  for (const doc of docs) {
    let score = 0;
    let first: number | null = null;
    let described = false;
    let all = true;
    for (const term of terms) {
      const title = best(find(doc.title.folded, term));
      // A list's description repeats its name ("Answers about pricing"),
      // so it would count the name twice.
      const description = doc.hub
        ? undefined
        : best(find(doc.description.folded, term));
      const inText = find(doc.text.folded, term);
      const text = best(inText);
      const path = find(doc.slug, term).length > 0;
      if (!title && !description && !text && !path) {
        all = false;
        break;
      }
      score +=
        weigh(title, [16, 10, 3]) +
        weigh(description, [5, 3, 1]) +
        weigh(text, [2, 1.5, 0.5]) +
        Math.min(inText.length, 5) * 0.2 +
        (path ? 1 : 0);
      if (text && (first === null || text.at < first)) first = text.at;
      if (description) described = true;
    }
    if (!all) continue;
    const words = doc.title.folded.split(/[^\p{L}\p{M}\p{N}]+/u);
    // Named exactly what was searched for, then starting with it.
    if (words.filter(Boolean).join(" ") === phrase) score += 24;
    else if (doc.title.folded.includes(phrase))
      score += doc.title.folded.startsWith(phrase) ? 12 : 8;
    else if (terms.length > 1 && doc.text.folded.includes(phrase)) score += 3;
    scored.push({ doc, score, at: first, described });
  }
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        // A list of entries comes after the entry it's named for.
        Number(a.doc.hub) - Number(b.doc.hub) ||
        a.doc.title.shown.length - b.doc.title.shown.length ||
        a.doc.path.localeCompare(b.doc.path),
    )
    .slice(0, limit)
    .map(({ doc, at, described }) => ({
      path: doc.path,
      kind: doc.kind,
      title: mark(doc.title, terms),
      snippet:
        described || at === null
          ? excerpt(doc.description, terms, 0)
          : excerpt(doc.text, terms, at),
    }));
}
