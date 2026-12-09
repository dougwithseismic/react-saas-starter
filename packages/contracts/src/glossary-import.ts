// Glossary import and export (PRD 96, part B): terms from a CSV, or from a
// Framer or Webflow CMS export, checked in a preview and then imported; and
// every term as a CSV in the same columns, so an export imports back as it
// was. Everything here is pure: the browser and the server read a file the
// same way. Rich text from a CMS (HTML) comes over as Markdown through the
// course import's converter, never as HTML. Nothing here logs a row.

import { z } from "zod";
import { answerSlugSchema, markdownText, slugFrom } from "./answers.js";
import { toCsv } from "./audience.js";
import { htmlToMarkdown, readList, readYes } from "./course-import.js";
import { type CsvRow, headerKey, parseCsv } from "./csv.js";
import { glossaryLimits, termKey } from "./glossary.js";
import { unsafeMarkdownLink } from "./markdown.js";

export const glossaryImportSources = ["csv", "framer", "webflow"] as const;
export const glossaryImportSourceSchema = z.enum(glossaryImportSources);
export type GlossaryImportSource = z.infer<typeof glossaryImportSourceSchema>;
export const glossaryImportSourceNames: Record<GlossaryImportSource, string> = {
  csv: "CSV",
  framer: "Framer",
  webflow: "Webflow",
};

export const glossaryImportLimits = {
  /** A file's size in bytes (UTF-8). */
  bytes: 2 * 1024 * 1024,
  /** Terms in one file. */
  rows: 2000,
  /** Rows a preview or result lists; the rest are counted. */
  listed: 500,
  /** A topic's name. */
  topic: 60,
} as const;

/** Said of a file over the byte limit, wherever it's caught. */
export const glossaryImportTooLarge = `That file is over ${glossaryImportLimits.bytes / 1024 / 1024} MB: split it in two`;
export const glossaryImportTooManyRows = `That file has more than ${glossaryImportLimits.rows.toLocaleString("en-GB")} terms: split it in two`;

/** A text's size as the limit counts it: UTF-8 bytes. */
export const importBytes = (text: string) =>
  new TextEncoder().encode(text).length;

/* Columns ----------------------------------------------------------------- */

type Field =
  | "name"
  | "slug"
  | "aliases"
  | "shortDefinition"
  | "body"
  | "topics"
  | "status"
  | "draft"
  | "archived";

const shared = {
  slug: ["slug", "termslug"],
  aliases: [
    "aliases",
    "alias",
    "alsoknownas",
    "aka",
    "synonyms",
    "synonym",
    "abbreviations",
    "abbreviation",
    "acronym",
    "othernames",
  ],
  // "Description" is the short definition when there's nothing better, and
  // the explanation when a definition column is there too.
  shortDefinition: [
    "shortdefinition",
    "definition",
    "shortdescription",
    "summary",
    "excerpt",
    "meaning",
    "description",
  ],
  body: [
    "body",
    "explanation",
    "content",
    "longdefinition",
    "fulldefinition",
    "details",
    "richtext",
    "postbody",
    "article",
    "description",
  ],
  topics: ["topics", "topic", "categories", "category", "tags", "tag"],
  status: ["status", "state"],
  draft: ["draft", "isdraft"],
  archived: ["archived", "isarchived"],
} as const;

/**
 * The names each field takes, as header keys (`headerKey`), the source's
 * own first. Webflow: Name, Slug, Archived, Draft, then the collection's
 * fields (Collection ID, Item ID and the dates are ignored). Framer: Title,
 * Slug, then the collection's fields. A CSV: this glossary's own export
 * (Name, Slug, Aliases, Short definition, Body, Topics, Status), or a sheet
 * laid out like it.
 */
export const glossaryImportColumns = {
  csv: { name: ["name", "term", "title", "word"], ...shared },
  framer: { name: ["title", "name", "term"], ...shared },
  webflow: { name: ["name", "title", "term"], ...shared },
} as const satisfies Record<
  GlossaryImportSource,
  Record<Field, readonly string[]>
>;

/** Which column each field reads, -1 for none. A column serves one field. */
export function glossaryImportFields(
  source: GlossaryImportSource,
  header: string[],
): Record<Field, number> {
  const keys = header.map(headerKey);
  const names = glossaryImportColumns[source];
  const taken = new Set<number>();
  const out = {} as Record<Field, number>;
  for (const field of Object.keys(names) as Field[]) {
    out[field] = -1;
    for (const name of names[field]) {
      const at = keys.indexOf(name);
      if (at >= 0 && !taken.has(at)) {
        out[field] = at;
        taken.add(at);
        break;
      }
    }
  }
  return out;
}

/**
 * A cell's text. The export defuses spreadsheet formulas by putting a `'`
 * before a value that starts with =, +, -, @ or a tab, so that `'` comes
 * off again here.
 */
function cellOf(row: CsvRow, at: number) {
  if (at < 0) return "";
  const raw = row.cells[at] ?? "";
  return (/^'[=+\-@\t\r]/.test(raw) ? raw.slice(1) : raw).trim();
}

/** A list in one cell: split on ; | or new lines, or on commas when none. */
export function readNames(value: string) {
  return readList(value, !/[;|\n]/.test(value));
}

/** Each once, ignoring case, in the file's order. */
function unique(items: string[], except: string[] = []) {
  const seen = new Set(except.map(termKey));
  return items.filter((item) => {
    const key = termKey(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const htmlTag =
  /<!--|<\/?(p|div|span|h[1-6]|ul|ol|li|a|strong|em|b|i|u|s|br|hr|img|blockquote|figure|figcaption|table|thead|tbody|tr|td|th|pre|code|section|article|script|style|iframe|noscript|svg)\b[^>]*>/i;

/** Whether a cell is HTML (a CMS's rich text), going by its content. */
export const looksLikeHtml = (text: string) => htmlTag.test(text);

/** An explanation as Markdown: rich text converted, Markdown kept. */
export function importedBody(text: string) {
  return looksLikeHtml(text)
    ? htmlToMarkdown(text)
    : text.replace(/\r\n?/g, "\n").trim();
}

/** A short definition as plain text, rich text's tags dropped. */
export function importedDefinition(text: string) {
  return (looksLikeHtml(text) ? markdownText(htmlToMarkdown(text)) : text)
    .replace(/\s+/g, " ")
    .trim();
}

/** "growth-marketing" (a Webflow reference's slug) as "Growth marketing". */
function topicName(value: string, source: GlossaryImportSource) {
  if (source !== "webflow" || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(value))
    return value;
  const words = value.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/* Rows -------------------------------------------------------------------- */

/**
 * A row of the file as a term. A field is null when the file doesn't say:
 * no column for it, or a blank cell. An update leaves those as they are.
 */
export type GlossaryImportRow = {
  /** The line the row starts on, the header being line 1. */
  line: number;
  name: string;
  slug: string;
  /** The file named the address, so it can match a term by it. */
  slugGiven: boolean;
  aliases: string[] | null;
  shortDefinition: string | null;
  body: string | null;
  topics: string[] | null;
  /** A draft in the file: it stays a draft here. */
  draft: boolean;
  /** Why the row can't be imported, or null. */
  skip: string | null;
};

export type GlossaryImportFile =
  | { ok: true; rows: GlossaryImportRow[] }
  | { ok: false; status: 400 | 413; message: string };

/** Where a row came from, in a reason: "the file", or the CMS's name. */
export const glossaryImportOrigin = (source: GlossaryImportSource) =>
  source === "csv" ? "the file" : glossaryImportSourceNames[source];

/** Why a row can't come over, or null: limits, links and the file's flags. */
function rowProblem(
  row: Omit<GlossaryImportRow, "skip">,
  slugCell: string,
  archived: boolean,
  source: GlossaryImportSource,
) {
  if (archived)
    return `Archived in ${glossaryImportOrigin(source)}, so it was left out.`;
  if (!row.name) return "No name, so this row was skipped.";
  if (row.name.length > glossaryLimits.name)
    return `The name is over ${glossaryLimits.name} characters.`;
  if (!row.slug)
    return slugCell
      ? `"${slugCell}" can't be an address: use letters, numbers and hyphens.`
      : `"${row.name}" doesn't make an address: add a Slug column with one.`;
  if (!answerSlugSchema.safeParse(row.slug).success)
    return `"${row.slug}" can't be an address: use letters, numbers and hyphens.`;
  const aliases = row.aliases ?? [];
  if (aliases.length > glossaryLimits.aliases)
    return `Up to ${glossaryLimits.aliases} aliases a term: this row has ${aliases.length}.`;
  const long = aliases.find((alias) => alias.length > glossaryLimits.alias);
  if (long)
    return `The alias "${long.slice(0, 40)}…" is over ${glossaryLimits.alias} characters.`;
  if ((row.shortDefinition ?? "").length > glossaryLimits.shortDefinition)
    return `The short definition is over ${glossaryLimits.shortDefinition} characters.`;
  if ((row.body ?? "").length > glossaryLimits.body)
    return `The explanation is over ${glossaryLimits.body.toLocaleString("en-GB")} characters.`;
  const unsafe = row.body ? unsafeMarkdownLink(row.body) : null;
  if (unsafe) return unsafe;
  const topics = row.topics ?? [];
  if (topics.length > glossaryLimits.topicsPerTerm)
    return `Up to ${glossaryLimits.topicsPerTerm} topics a term: this row has ${topics.length}.`;
  const longTopic = topics.find(
    (topic) => topic.length > glossaryImportLimits.topic,
  );
  if (longTopic)
    return `The topic "${longTopic.slice(0, 40)}…" is over ${glossaryImportLimits.topic} characters.`;
  return null;
}

/**
 * A file as terms, each with its line, or why the file can't be read: too
 * large (413), too many rows, no name column or no rows (400). A row that
 * can't come over carries its reason (`skip`): archived, a limit, an unsafe
 * link, or a name, alias or address an earlier row already has.
 */
export function parseGlossaryFile(
  source: GlossaryImportSource,
  text: string,
): GlossaryImportFile {
  if (importBytes(text) > glossaryImportLimits.bytes)
    return { ok: false, status: 413, message: glossaryImportTooLarge };
  const { header, rows } = parseCsv(text);
  const at = glossaryImportFields(source, header);
  if (at.name < 0) {
    const wanted = source === "framer" ? "Title" : "Name";
    return {
      ok: false,
      status: 400,
      message: `That file has no ${wanted} column, so its terms can't be read. Export it as CSV with the header row.`,
    };
  }
  if (rows.length === 0)
    return { ok: false, status: 400, message: "That file has no terms in it." };
  if (rows.length > glossaryImportLimits.rows)
    return { ok: false, status: 400, message: glossaryImportTooManyRows };

  // Names, aliases and addresses already taken by an earlier row.
  const nameLines = new Map<string, number>();
  const slugLines = new Map<string, number>();
  const out = rows.map((cells): GlossaryImportRow => {
    const read = (field: Field) => cellOf(cells, at[field]);
    const name = read("name").replace(/\s+/g, " ");
    const slugCell = read("slug");
    // The editor's own address for a name, when the file gives none.
    const slug = slugCell ? slugFrom(slugCell, 100) : slugFrom(name);
    const aliasCell = read("aliases");
    const short = read("shortDefinition");
    const body = read("body");
    const topicCell = read("topics");
    const status = read("status").toLowerCase();
    const row = {
      line: cells.line,
      name,
      slug,
      slugGiven: Boolean(slugCell),
      aliases: aliasCell
        ? unique(
            readNames(aliasCell).map((alias) => alias.replace(/\s+/g, " ")),
            [name],
          )
        : null,
      shortDefinition: short ? importedDefinition(short) || null : null,
      body: body ? importedBody(body) || null : null,
      topics: topicCell
        ? unique(
            readNames(topicCell)
              .map((topic) => topicName(topic, source))
              .filter((topic) => slugFrom(topic, glossaryImportLimits.topic)),
          )
        : null,
      draft: readYes(read("draft")) || status === "draft",
    };
    const archived = readYes(read("archived")) || status === "archived";
    let skip = rowProblem(row, slugCell, archived, source);
    if (!skip) {
      const slugLine = slugLines.get(row.slug);
      if (slugLine)
        skip = `Line ${slugLine} has the same address (${row.slug}).`;
    }
    if (!skip)
      for (const text of [row.name, ...(row.aliases ?? [])]) {
        const line = nameLines.get(termKey(text));
        if (line) {
          skip = `"${text}" is also on line ${line}: each name and alias belongs to one term.`;
          break;
        }
      }
    if (!skip) {
      slugLines.set(row.slug, row.line);
      for (const text of [row.name, ...(row.aliases ?? [])])
        nameLines.set(termKey(text), row.line);
    }
    return { ...row, skip };
  });
  return { ok: true, rows: out };
}

/* The API ----------------------------------------------------------------- */

export const glossaryImportInputSchema = z.object({
  source: glossaryImportSourceSchema,
  /** The file's name, for the result. */
  fileName: z.string().trim().max(200).optional(),
  /** The file's text, read in the browser; over the byte limit is a 413. */
  text: z
    .string()
    .min(1, "Choose a file")
    .max(glossaryImportLimits.bytes * 2, glossaryImportTooLarge),
  /**
   * New terms go live when they have what publishing needs; the rest, and
   * any the file marks as drafts, arrive as drafts. Off: every new term is
   * a draft. Updated terms keep their status either way.
   */
  publish: z.boolean().default(false),
});
export type GlossaryImportInput = z.input<typeof glossaryImportInputSchema>;

export const glossaryImportActions = [
  "create",
  "update",
  "unchanged",
  "skip",
] as const;
export type GlossaryImportAction = (typeof glossaryImportActions)[number];

/** One row of a preview or result: what it is and what happens to it. */
export const glossaryImportRowSchema = z.object({
  line: z.number().int(),
  name: z.string(),
  slug: z.string(),
  action: z.enum(glossaryImportActions),
  /** Why it's skipped, or a note: added as a draft, and why. */
  reason: z.string().optional(),
  /** An update's changed fields: "short definition", "aliases"… */
  changes: z.array(z.string()).optional(),
});
export type GlossaryImportResultRow = z.infer<typeof glossaryImportRowSchema>;

export const glossaryImportCountsSchema = z.object({
  create: z.number().int(),
  update: z.number().int(),
  unchanged: z.number().int(),
  skip: z.number().int(),
  /** New terms that go (or went) live. */
  published: z.number().int(),
});
export type GlossaryImportCounts = z.infer<typeof glossaryImportCountsSchema>;

/** A preview (`applied` false: nothing written) or what an import did. */
export const glossaryImportResultSchema = z.object({
  source: glossaryImportSourceSchema,
  applied: z.boolean(),
  /** Rows read. */
  total: z.number().int(),
  counts: glossaryImportCountsSchema,
  /** Up to `glossaryImportLimits.listed`, in the file's order. */
  rows: z.array(glossaryImportRowSchema),
  /** Rows past the list's cap. */
  moreRows: z.number().int(),
});
export type GlossaryImportResult = z.infer<typeof glossaryImportResultSchema>;

const listOrder: Record<GlossaryImportAction, number> = {
  skip: 0,
  update: 1,
  create: 2,
  unchanged: 3,
};

/**
 * The rows a preview lists: all of them up to the cap; past it, skipped
 * rows first, then updates and additions, then unchanged ones, shown in the
 * file's order.
 */
export function listedImportRows(rows: GlossaryImportResultRow[]) {
  const cap = glossaryImportLimits.listed;
  const kept =
    rows.length <= cap
      ? rows
      : [...rows]
          .sort(
            (a, b) =>
              listOrder[a.action] - listOrder[b.action] || a.line - b.line,
          )
          .slice(0, cap)
          .sort((a, b) => a.line - b.line);
  return { rows: kept, moreRows: rows.length - kept.length };
}

/* Export ------------------------------------------------------------------ */

/** The export's columns, which a CSV import reads back. */
export const glossaryCsvHeader = [
  "Name",
  "Slug",
  "Aliases",
  "Short definition",
  "Body",
  "Topics",
  "Status",
] as const;

/**
 * Terms as CSV in the import's columns: aliases and topics joined with
 * "; ", the explanation as Markdown. A value that would run as a formula
 * in a spreadsheet gets a `'` in front (`toCsv`), which the import drops.
 */
export function glossaryCsv(
  terms: readonly {
    name: string;
    slug: string;
    aliases: string[];
    shortDefinition: string;
    body: string;
    topics: string[];
    status: string;
  }[],
) {
  return toCsv([
    [...glossaryCsvHeader],
    ...terms.map((term) => [
      term.name,
      term.slug,
      term.aliases.join("; "),
      term.shortDefinition,
      term.body,
      term.topics.join("; "),
      term.status,
    ]),
  ]);
}
