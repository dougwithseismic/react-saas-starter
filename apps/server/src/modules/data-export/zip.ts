import { toCsv } from "@repo/contracts";
import { strToU8, Zip, ZipDeflate, zipSync } from "fflate";
import type { ExportTable } from "./collect.js";

/**
 * A value as a CSV cell holds it: dates as ISO strings, other objects as
 * JSON, numbers as they are.
 */
export const cellOf = (value: unknown) =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? JSON.stringify(value)
        : typeof value === "number"
          ? value
          : String(value);

/** A table's rows as CSV, with every column any row has. */
function csvOf(rows: Record<string, unknown>[]) {
  const header = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return toCsv([
    header,
    ...rows.map((row) => header.map((key) => cellOf(row[key]))),
  ]);
}

/**
 * The export's zip (PRD 71): a README, a manifest of every table read with
 * its row count, and each table that has rows as JSON and as CSV.
 */
export function zipExport(input: {
  tables: ExportTable[];
  readme: string;
  manifest: Record<string, unknown>;
  at: Date;
}) {
  const files: Record<string, Uint8Array> = {
    "README.txt": strToU8(input.readme),
    "manifest.json": strToU8(
      JSON.stringify(
        {
          ...input.manifest,
          tables: input.tables.map((table) => ({
            name: table.name,
            rows: table.rows.length,
          })),
        },
        null,
        2,
      ),
    ),
  };
  for (const table of input.tables) {
    if (!table.rows.length) continue;
    files[`json/${table.name}.json`] = strToU8(
      JSON.stringify(table.rows, null, 2),
    );
    files[`csv/${table.name}.csv`] = strToU8(csvOf(table.rows));
  }
  return zipSync(files, { level: 6, mtime: input.at });
}

/** One file in a `zipWriter`, written a piece at a time. */
export type ZipFile = { write: (text: string) => void; close: () => void };

/** A zip that grew past its writer's `limit`: it's given up, not kept. */
export class ZipTooBig extends Error {
  constructor(readonly limit: number) {
    super(`The zip passed ${limit} bytes`);
    this.name = "ZipTooBig";
  }
}

/**
 * A zip written a file at a time, each piece compressed as it's written, so
 * only the compressed bytes are held, never a whole table's text (PRD 134,
 * part B: the site's zip). Files come out in the order they're opened; one
 * opened while another is still being written waits, compressed, for it.
 * Past `limit` compressed bytes, the next write throws `ZipTooBig`.
 */
export function zipWriter(
  at: Date,
  { limit = Number.POSITIVE_INFINITY }: { limit?: number } = {},
) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  let failure: Error | null = null;
  let done = false;
  const zip = new Zip((error, chunk, final) => {
    if (error) failure = error;
    else {
      chunks.push(chunk);
      size += chunk.length;
    }
    if (final) done = true;
  });
  const check = () => {
    if (failure) throw failure;
    if (size > limit) throw new ZipTooBig(limit);
  };
  return {
    open(name: string): ZipFile {
      const file = new ZipDeflate(name, { level: 6 });
      file.mtime = at;
      zip.add(file);
      return {
        write: (text) => {
          if (text) file.push(strToU8(text));
          check();
        },
        close: () => {
          file.push(new Uint8Array(0), true);
          check();
        },
      };
    },
    /** A whole file at once. */
    add(name: string, text: string) {
      const file = this.open(name);
      file.write(text);
      file.close();
    },
    /** The finished zip, once every file opened is closed. */
    finish() {
      zip.end();
      check();
      if (!done) throw new Error("A file in the zip was left open");
      return Buffer.concat(chunks);
    },
  };
}

export type ZipWriter = ReturnType<typeof zipWriter>;
