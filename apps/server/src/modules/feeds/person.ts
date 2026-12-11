/*
 * The visitor behind a server event (PRD 103, parts A and C2), as every ad
 * platform takes them: an email and a phone normalised and hashed, the
 * rest as the browser sent them. Each platform's own payload picks what it
 * reads from here.
 */
import { createHash } from "node:crypto";
import type { MetaCustomData, MetaEventName } from "@repo/contracts";

export const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** A normalised, hashed email: trimmed and lower case. */
export const hashEmail = (email: string) => sha256(email.trim().toLowerCase());

/** A phone's digits with the country code, or null when it's too short. */
export function phoneDigits(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 7 ? digits : null;
}

/** Meta's and Pinterest's normalised, hashed phone: digits only. */
export function hashPhone(phone: string) {
  const digits = phoneDigits(phone);
  return digits ? sha256(digits) : null;
}

/** A two-letter country code, lower case, or null. */
export const countryCode = (country: string | null | undefined) =>
  country && /^[A-Za-z]{2}$/.test(country) ? country.toLowerCase() : null;

/**
 * A click id from the page's address (Pinterest's `epik`, TikTok's `ttclid`,
 * Google's `gclid`) when there's no cookie, as Meta's fbc falls back to fbclid.
 */
export function clickIdFrom(
  page: string | null,
  param: "epik" | "ttclid" | "gclid",
) {
  const value = page ? URL.parse(page)?.searchParams.get(param) : null;
  return value && /^[\w.=+/~-]{1,500}$/.test(value) ? value : null;
}

/** Extracts the GA4 `client_id` (`<cid1>.<cid2>`) from a `_ga` cookie value. */
export function parseGaClientId(
  cookie: string | null | undefined,
): string | null {
  if (!cookie) return null;
  const trimmed = cookie.trim();
  const match = /^GA\d+\.\d+\.(\d+\.\d+)$/.exec(trimmed);
  if (match?.[1]) return match[1];
  return /^\d+\.\d+$/.test(trimmed) ? trimmed : null;
}

/** Who's behind an event: whatever the store knows, nothing more. */
export type Person = {
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  visitorId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** Meta's browser and click cookies. */
  fbp?: string | null;
  fbc?: string | null;
  /** Pinterest's click id, kept from `epik` on the landing page's address. */
  epik?: string | null;
  /** TikTok's click id, kept from `ttclid` on the landing page's address. */
  ttclid?: string | null;
  /** Google Ads click id, kept from `gclid` on the landing page's address. */
  gclid?: string | null;
  /** GA4 client_id parsed from the `_ga` cookie. */
  gaClientId?: string | null;
};

/**
 * An event before it's any platform's: what happened, under which id,
 * when (in seconds), on which page of the site, with what, and who.
 */
export type ServerEvent = {
  name: MetaEventName;
  eventId: string;
  time: number;
  page: string | null;
  data: MetaCustomData;
  person: Person;
};
