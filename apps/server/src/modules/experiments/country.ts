/*
 * Country targeting (PRD 61): the visitor's country, from the request header
 * the site's proxy adds (named in Admin → Site settings). Read on the server
 * only; there's no IP database and no third-party call. Without a header
 * named, or without the header on the request, the country is unknown.
 */
import {
  type CountryCode,
  countryBreakdown,
  normaliseCountry,
} from "@repo/contracts";

/** The saved header's name; empty when country targeting is off. */
export type CountryHeader = () => Promise<string>;

export async function visitorCountry(
  headers: Headers,
  header: CountryHeader | undefined,
): Promise<CountryCode | null> {
  if (!header) return null;
  const name = await header().catch(() => "");
  if (!name) return null;
  try {
    return normaliseCountry(headers.get(name));
  } catch {
    // A name the Fetch API refuses (only possible if written by hand).
    return null;
  }
}

type Counts = {
  visitors: number;
  conversions: number;
  payers: number;
  revenue: number;
};

/** A group's visitors, across its variants. */
const visitorsIn =
  (totals: Map<string, Map<string, Counts>>) => (value: string) =>
    [...(totals.get(value)?.values() ?? [])].reduce(
      (sum, part) => sum + part.visitors,
      0,
    );

/** Groups but those left out, most visitors first, then by name. */
export function rankByVisitors(
  totals: Map<string, Map<string, Counts>>,
  leaveOut: string[],
) {
  const visitorsOf = visitorsIn(totals);
  return [...totals.keys()]
    .filter((value) => !leaveOut.includes(value))
    .sort((a, b) => visitorsOf(b) - visitorsOf(a) || a.localeCompare(b));
}

/**
 * Results by country, readable: the largest countries keep a group each
 * (at most `countryBreakdown.rows`, each with at least `minShare` of the
 * visitors whose country is known), the rest are added up per variant as "other". A lone leftover
 * country keeps its own group, since "Other countries" would just be it.
 * Changes `totals` in place and returns the groups in display order:
 * largest first, then other, then unknown.
 */
export function groupCountries(
  totals: Map<string, Map<string, Counts>>,
): string[] {
  const visitorsOf = visitorsIn(totals);
  // Shares count visitors whose country is known: a test that ran before
  // the header was named shouldn't fold every country into Other.
  const all = [...totals.keys()]
    .filter((value) => value !== "unknown")
    .reduce((sum, value) => sum + visitorsOf(value), 0);
  const ranked = rankByVisitors(totals, ["unknown", "other"]);
  const kept = ranked.filter(
    (value, index) =>
      index < countryBreakdown.rows &&
      all > 0 &&
      visitorsOf(value) / all >= countryBreakdown.minShare,
  );
  const rest = ranked.filter((value) => !kept.includes(value));
  if (rest.length === 1) kept.push(rest.pop() as string);
  if (rest.length) {
    const other = totals.get("other") ?? new Map<string, Counts>();
    for (const value of rest) {
      for (const [variantId, part] of totals.get(value) ?? []) {
        const sum = other.get(variantId) ?? {
          visitors: 0,
          conversions: 0,
          payers: 0,
          revenue: 0,
        };
        sum.visitors += part.visitors;
        sum.conversions += part.conversions;
        sum.payers += part.payers;
        sum.revenue += part.revenue;
        other.set(variantId, sum);
      }
      totals.delete(value);
    }
    totals.set("other", other);
  }
  return [
    ...kept,
    ...(totals.has("other") ? ["other"] : []),
    ...(totals.has("unknown") ? ["unknown"] : []),
  ];
}
