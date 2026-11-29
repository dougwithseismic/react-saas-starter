// Country targeting (PRD 61). A visitor's country comes from a header the
// site's proxy adds (Cloudflare's `cf-ipcountry`, Vercel's
// `x-vercel-ip-country`), named in Admin → Site settings and read on the
// server only. There is no IP database and no third-party call: without the
// header, the country is unknown and nothing changes.

import { z } from "zod";

/**
 * ISO 3166-1 alpha-2 codes, plus XK for Kosovo (user-assigned, but what
 * Cloudflare and Vercel send). Proxies' own placeholders (XX for unknown,
 * T1 for Tor, EU and AP for a continent) are left out, so they read as
 * unknown.
 */
// biome-ignore format: a table of codes reads better in rows
export const countryCodes = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT",
  "AU", "AW", "AX", "AZ", "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI",
  "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS", "BT", "BV", "BW", "BY",
  "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM",
  "DO", "DZ", "EC", "EE", "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK",
  "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL",
  "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR",
  "IS", "IT", "JE", "JM", "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN",
  "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC", "LI", "LK", "LR", "LS",
  "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW",
  "MX", "MY", "MZ", "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP",
  "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM",
  "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM",
  "SN", "SO", "SR", "SS", "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF",
  "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW",
  "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "XK", "YE", "YT", "ZA", "ZM", "ZW",
] as const;
export type CountryCode = (typeof countryCodes)[number];
const known = new Set<string>(countryCodes);

/**
 * A header's value as an uppercase country code, or null when it's missing,
 * a placeholder (XX, T1) or anything else that isn't a country.
 */
export function normaliseCountry(
  value: string | null | undefined,
): CountryCode | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return known.has(code) ? (code as CountryCode) : null;
}

/** Whether a value is a country code we know. */
export function isCountryCode(value: string): value is CountryCode {
  return known.has(value);
}

let names: Intl.DisplayNames | null | undefined;
/** "Germany" for DE, in English; the code itself if the runtime can't say. */
export function countryName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      names = null;
    }
  }
  try {
    return names?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The flag emoji for a code (regional indicator letters). */
export function countryFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(
    ...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
  );
}

/** Every country, by English name, for pickers. */
export function countriesByName() {
  return countryCodes
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * Hosts whose proxy adds a country header, for Site settings and Setup.
 * Railway's edge adds none (it sets X-Real-IP, X-Forwarded-For and
 * X-Railway-Edge, the edge's own location), so a Railway site puts
 * Cloudflare in front for one.
 */
export const countryHeaderHosts = [
  { host: "Cloudflare", header: "cf-ipcountry" },
  { host: "Vercel", header: "x-vercel-ip-country" },
  { host: "Amazon CloudFront", header: "cloudfront-viewer-country" },
] as const;

/** Headers the visitor's browser sets: never a country a proxy vouches for. */
const visitorHeaders =
  /^(cookie|authorization|host|origin|referer|user-agent|accept(-.*)?|content-.*|sec-.*|x-forwarded-.*|forwarded|x-real-ip|via)$/;

// A request header's name. Lowercase, as Node and the Fetch API see it.
export const countryHeaderSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(64)
  .regex(
    /^([a-z0-9][a-z0-9-]*)?$/,
    "Use a header name such as cf-ipcountry: letters, digits and hyphens",
  )
  .refine(
    (name) => !visitorHeaders.test(name),
    "That header comes from the visitor's browser. Name the one your proxy adds, such as cf-ipcountry",
  );

export const siteCountryInputSchema = z.object({
  /** The header that carries the visitor's country; empty turns it off. */
  header: countryHeaderSchema,
});
export type SiteCountryInput = z.infer<typeof siteCountryInputSchema>;
export const siteCountrySchema = siteCountryInputSchema.extend({
  updatedAt: z.string().nullable(),
  /**
   * Read from the admin's own request, to check the setup: the country the
   * saved header gives (null when it's off, missing or not a country), and
   * which known hosts' headers the request carries.
   */
  yours: z.object({
    country: z.string().nullable(),
    present: z.array(z.string()),
  }),
});
export type SiteCountry = z.infer<typeof siteCountrySchema>;

/**
 * Results by country: the largest countries get a row each, the rest are
 * added up as "Other countries", so the table stays readable.
 */
export const countryBreakdown = {
  /** At most this many countries get their own row. */
  rows: 8,
  /** And only with at least this share of the test's visitors. */
  minShare: 0.02,
} as const;
