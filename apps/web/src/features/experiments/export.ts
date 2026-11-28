// A test's daily numbers as CSV, for a spreadsheet or another stats tool.
import type { ExperimentResults } from "@repo/contracts";

/** Every UTC day from the first with data to the last, gaps included. */
export function dayRange(daily: ExperimentResults["daily"]) {
  const known = [...new Set(daily.map((row) => row.date))].sort();
  const first = known[0];
  const last = known[known.length - 1];
  if (!first || !last) return [];
  const days: string[] = [];
  const end = new Date(`${last}T00:00:00Z`).getTime();
  for (
    let at = new Date(`${first}T00:00:00Z`).getTime();
    at <= end;
    at += 864e5
  )
    days.push(new Date(at).toISOString().slice(0, 10));
  return days;
}

// Quotes a field when it needs it, and defuses text a spreadsheet would run
// as a formula (a variant named "=HYPERLINK(...)").
function field(value: string | number) {
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const rate = (conversions: number, visitors: number) =>
  visitors ? (conversions / visitors).toFixed(6) : "";

export const resultsCsvColumns = [
  "date",
  "variant_key",
  "variant",
  "visitors",
  "conversions",
  "conversion_rate",
  "cumulative_visitors",
  "cumulative_conversions",
  "cumulative_conversion_rate",
] as const;

/**
 * One row per variant per day, oldest first, with days without visitors as
 * zeros so every variant has the same dates. Rates are fractions (0.034).
 */
export function resultsCsv(results: ExperimentResults) {
  const days = dayRange(results.daily);
  const lines: string[] = [resultsCsvColumns.join(",")];
  const totals = new Map(
    results.variants.map((variant) => [
      variant.variantId,
      { visitors: 0, conversions: 0 },
    ]),
  );
  const byKey = new Map(
    results.daily.map((row) => [`${row.date}|${row.variantId}`, row]),
  );
  for (const date of days)
    for (const variant of results.variants) {
      const row = byKey.get(`${date}|${variant.variantId}`);
      const visitors = row?.visitors ?? 0;
      const conversions = row?.conversions ?? 0;
      const total = totals.get(variant.variantId) ?? {
        visitors: 0,
        conversions: 0,
      };
      total.visitors += visitors;
      total.conversions += conversions;
      lines.push(
        [
          date,
          variant.key,
          variant.name,
          visitors,
          conversions,
          rate(conversions, visitors),
          total.visitors,
          total.conversions,
          rate(total.conversions, total.visitors),
        ]
          .map(field)
          .join(","),
      );
    }
  return `${lines.join("\r\n")}\r\n`;
}

/** A file name from the experiment's name: "hero-headline-daily.csv". */
export function resultsCsvName(name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "experiment"}-daily.csv`;
}

/** Hands the browser a file to save. */
export function downloadText(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
