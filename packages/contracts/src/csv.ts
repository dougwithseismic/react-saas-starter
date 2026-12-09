// Reading a CSV file, shared by every import: courses and students (PRD 99),
// newsletter lists (PRD 100), glossary terms (PRD 96) and past support
// conversations (PRD 143). Pure, so the browser and the server read a file
// the same way. Nothing here logs or keeps a row's contents.

export type CsvRow = { line: number; cells: string[] };

/**
 * A CSV file as its header and rows (RFC 4180): quoted fields may hold the
 * delimiter, doubled quotes and line breaks; a byte-order mark is dropped;
 * the delimiter is a comma, semicolon or tab, whichever the header uses
 * most. `line` is the line a row starts on, counting the header as 1, so a
 * report can point at it. Blank rows are skipped.
 */
export function parseCsv(text: string): { header: string[]; rows: CsvRow[] } {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = [",", ";", "\t"].reduce((best, candidate) =>
    count(firstLine, candidate) > count(firstLine, best) ? candidate : best,
  );
  const records: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  let touched = false;
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (touched || cells.some((value) => value.trim() !== ""))
      records.push({ line: start, cells });
    cells = [];
    touched = false;
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string;
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (char === "\n") line++;
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
      touched = true;
    } else if (char === delimiter) {
      endCell();
      touched = true;
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      endRow();
      line++;
      start = line;
    } else cell += char;
  }
  if (cell !== "" || cells.length) endRow();
  const [head, ...rows] = records;
  return {
    header: (head?.cells ?? []).map((value) => value.trim()),
    rows: rows.filter((row) => row.cells.some((value) => value.trim() !== "")),
  };
}

/** A header as a key: lowercase letters and digits, "%" as "percent". */
export const headerKey = (header: string) =>
  header
    .toLowerCase()
    .replace(/%/g, "percent")
    .replace(/\(utc\)|\butc\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/**
 * Which column holds each field: the first header that matches one of the
 * field's names, in the names' order. -1 when none does.
 */
export function columns<Field extends string>(
  header: string[],
  names: Record<Field, readonly string[]>,
): Record<Field, number> {
  const keys = header.map(headerKey);
  const out = {} as Record<Field, number>;
  for (const field of Object.keys(names) as Field[]) {
    out[field] = -1;
    for (const name of names[field]) {
      const at = keys.indexOf(name);
      if (at >= 0) {
        out[field] = at;
        break;
      }
    }
  }
  return out;
}

export const cellOf = (row: CsvRow, at: number) =>
  at < 0 ? "" : (row.cells[at] ?? "").trim();

function count(text: string, char: string) {
  let n = 0;
  for (const c of text) if (c === char) n++;
  return n;
}
