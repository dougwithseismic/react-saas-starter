import { z } from "zod";
import { cellOf, columns, headerKey, parseCsv } from "./csv.js";
import {
  keptKey,
  type LinkMove,
  linkOrigin,
  movedTags,
} from "./link-switch.js";
import {
  createShortLinkSchema,
  type LinkUtmKey,
  linkLimits,
  linkUtmKeys,
  linkUtmLabels,
} from "./links.js";
import { currencyDecimals } from "./money.js";
import type { MoneyTotals } from "./newsletter.js";

/*
 * Short links in bulk (PRD 148, part B2): a CSV of links to make, read the
 * same way in the browser (the import's count as you paste) and on the
 * server, and the export with each link's numbers. The export starts with
 * the columns the import reads, so an exported file is a template for the
 * next one. Nothing here logs or keeps a row's contents.
 */

export const linkImportLimits = {
  /** Links in one file. */
  rows: 1000,
  /** Characters in a file: under the API's 1 MB body once JSON-escaped. */
  csv: 300_000,
} as const;

export const linkImportTooLarge =
  "That file is too big. Split it into files of 1,000 links.";
export const linkImportTooManyRows = (rows: number) =>
  `Import up to ${linkImportLimits.rows.toLocaleString("en-GB")} links at a time. This file has ${rows.toLocaleString("en-GB")}.`;
export const linkImportNoDestination =
  "Start the file with a header row that has a Destination (or URL) column. Key, Title, Tags and UTM columns are read too.";

type Field = "key" | "destination" | "title" | "tags" | LinkUtmKey;

/**
 * The names each column takes, as header keys (`headerKey`): this export's
 * own first, then what other link tools call them. A short link's own
 * address ("Short link", "Short URL") is never read as where it goes.
 */
export const linkCsvColumns: Record<Field, readonly string[]> = {
  key: ["key", "shortkey", "slug", "backhalf", "custombackhalf", "alias"],
  destination: [
    "destination",
    "destinationurl",
    "url",
    "longurl",
    "originalurl",
    "target",
    "targeturl",
    "link",
    "redirectto",
  ],
  title: ["title", "name", "label"],
  tags: ["tags", "tag", "labels"],
  source: ["utmsource", "source"],
  medium: ["utmmedium", "medium"],
  campaign: ["utmcampaign", "campaign"],
  term: ["utmterm", "term"],
  content: ["utmcontent", "content"],
};

/**
 * Another tool's export (part C) has no Key column: each row's old short
 * link says where it was, and its key comes from there. A branded link
 * (Bitly's "Custom link") is read before the tool's own. Never the column
 * the destination came from.
 */
export const linkCsvOriginColumns = {
  custom: ["customlink", "custombitlink"],
  short: [
    "oldshortlink",
    "shortlink",
    "shorturl",
    "bitlink",
    "secureshorturl",
    "shortenedurl",
    "link",
  ],
} as const;

function originColumns(header: string[], destination: number) {
  const keys = header.map(headerKey);
  const find = (names: readonly string[]) => {
    for (const name of names) {
      const at = keys.indexOf(name);
      if (at >= 0 && at !== destination) return at;
    }
    return -1;
  };
  const custom = find(linkCsvOriginColumns.custom);
  const short = find(linkCsvOriginColumns.short);
  return custom < 0 && short < 0 ? null : { custom, short };
}

/** The import's columns, in the order the export writes them. */
export const linkCsvHeader = [
  "Key",
  "Destination",
  "Title",
  "Tags",
  ...linkUtmKeys.map((key) => `UTM ${linkUtmLabels[key].toLowerCase()}`),
];

/** What the export adds after them: where the link is and its numbers. */
export const linkCsvNumbersHeader = [
  "Short link",
  "Clicks (30 days)",
  "Scans (30 days)",
  "Revenue (30 days)",
  "Clicks and scans ever",
  "Health",
  "Archived",
  "Created",
];

/** A link the file makes, as `createShortLinkSchema` reads it. */
export type LinkImportRow = {
  /** The line the row starts on, the header being line 1. */
  line: number;
  /** The row as the refusal list shows it. */
  text: string;
  input: z.output<typeof createShortLinkSchema>;
  /** Where it was, for a link from another tool (part C); else null. */
  move: LinkMove | null;
};
export type LinkImportRefusal = { line: number; text: string; reason: string };

export type LinkCsv =
  | { ok: true; rows: LinkImportRow[]; refused: LinkImportRefusal[] }
  | { ok: false; message: string };

const fieldLabels: Record<string, string> = {
  key: "Key",
  destination: "Destination",
  title: "Title",
  tags: "Tags",
  utm: "UTM",
};

/** A cell the export wrote with a ' so spreadsheets don't run it, as typed. */
const unguarded = (cell: string) =>
  /^'[=+\-@]/.test(cell) ? cell.slice(1) : cell;

/** A row as the refusal list shows it: its cells, cut short. */
const rowText = (cells: string[]) => {
  const text = cells
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(", ");
  return text.length > 160 ? `${text.slice(0, 159)}…` : text;
};

/**
 * A CSV of links: a header row naming the columns (Destination at least),
 * then a link a row. Tags in one cell are split at commas, semicolons or |.
 * Rows that can't be links are refused with their line and why; a key two
 * rows share goes to the first. Whether a key is taken is the server's to
 * say.
 *
 * Another tool's export (no Key column, an old short link column) moves
 * links: each keeps its old key where it fits (lowercased), else gets a
 * random one, as does a key another row already took; an http://
 * destination opens over https://; tags are cleaned to fit and titles cut.
 */
export function parseLinkCsv(text: string): LinkCsv {
  if (text.length > linkImportLimits.csv)
    return { ok: false, message: linkImportTooLarge };
  const { header, rows } = parseCsv(text);
  const at = columns(header, linkCsvColumns);
  if (at.destination < 0)
    return { ok: false, message: linkImportNoDestination };
  const origins = at.key < 0 ? originColumns(header, at.destination) : null;
  const kept: LinkImportRow[] = [];
  const refused: LinkImportRefusal[] = [];
  const keys = new Map<string, number>();
  for (const row of rows) {
    const cell = (field: Field) => unguarded(cellOf(row, at[field]));
    const origin = origins
      ? linkOrigin(cellOf(row, origins.custom) || cellOf(row, origins.short))
      : null;
    const tags = cell("tags")
      .split(/[,;|]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    let destination = cell("destination");
    const upgraded = origin !== null && /^http:\/\//i.test(destination);
    if (upgraded) destination = `https://${destination.slice(7)}`;
    let movedKey = origin ? keptKey(origin) : "";
    if (keys.has(movedKey)) movedKey = "";
    const parsed = createShortLinkSchema.safeParse({
      key: origin ? movedKey : cell("key"),
      destination,
      title: origin ? cell("title").slice(0, linkLimits.title) : cell("title"),
      tags: origin ? movedTags(tags) : tags,
      utm: Object.fromEntries(linkUtmKeys.map((key) => [key, cell(key)])),
    });
    const text = rowText(row.cells);
    const refuse = (reason: string) =>
      refused.push({ line: row.line, text, reason });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = fieldLabels[String(issue?.path[0])] ?? "This row";
      refuse(`${field}: ${issue?.message ?? "can't be read"}`);
      continue;
    }
    const key = parsed.data.key;
    const first = key ? keys.get(key) : undefined;
    if (first !== undefined) {
      refuse(`Line ${first} has the key "${key}" already`);
      continue;
    }
    if (key) keys.set(key, row.line);
    kept.push({
      line: row.line,
      text,
      input: parsed.data,
      move: origin ? { origin, keyKept: key !== "", upgraded } : null,
    });
  }
  return { ok: true, rows: kept, refused };
}

export const linkImportSchema = z.object({
  csv: z.string().min(1).max(linkImportLimits.csv),
});
export const linkImportResultSchema = z.object({
  /** Links made. */
  added: z.number().int(),
  /** Rows not made, with why, in the file's order. */
  refused: z.array(
    z.object({ line: z.number().int(), text: z.string(), reason: z.string() }),
  ),
  /**
   * Links moved from another tool (part C) that got a new key because
   * theirs was taken here.
   */
  newKeys: z.number().int().optional(),
});
export type LinkImportResult = z.infer<typeof linkImportResultSchema>;

/** Revenue in one cell: "12.50 GBP; 3.00 USD", or blank for none. */
export function moneyCell(totals: MoneyTotals) {
  return totals
    .filter((total) => total.amount !== 0)
    .map((total) => {
      const decimals = currencyDecimals(total.currency);
      return `${(total.amount / 10 ** decimals).toFixed(decimals)} ${total.currency.toUpperCase()}`;
    })
    .join("; ");
}
