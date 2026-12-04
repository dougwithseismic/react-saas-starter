import { toCsv } from "@repo/contracts";
import { strToU8, zipSync } from "fflate";
import type { ExportTable } from "./collect.js";

const cell = (value: unknown) =>
  value === null || value === undefined
    ? null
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
    ...rows.map((row) => header.map((key) => cell(row[key]))),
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
