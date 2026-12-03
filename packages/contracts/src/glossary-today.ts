import { z } from "zod";
import { topicRefSchema } from "./answers.js";
import { glossaryTermPath } from "./glossary.js";
import { escapeHtml } from "./seo.js";

// Term of the day and the embed card (PRD 96, part B). Both are pure: the
// server picks the day's term, so the server's HTML and the browser's
// hydration show the same one, and builds the embed snippet admins copy.

/* Term of the day ------------------------------------------------------ */

const dayMs = 24 * 60 * 60 * 1000;

/**
 * The calendar date at `at` in a time zone, as "2026-12-03". An unknown
 * zone reads as UTC.
 */
export function dateInZone(at: Date, zone = "UTC"): string {
  const parts = (timeZone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(at);
  let found: Intl.DateTimeFormatPart[];
  try {
    found = parts(zone || "UTC");
  } catch {
    found = parts("UTC");
  }
  const value = (type: string) =>
    found.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Days since 1 January 1970 for a "2026-12-03" date. */
export function dayNumber(date: string): number {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / dayMs);
}

/** A stable 32-bit hash of some text (FNV-1a), the same in every runtime. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

type DayTerm = { id: string; topics: readonly { slug: string }[] };

/**
 * The order term of the day walks the terms in: shuffled by a hash of each
 * term's id, so it isn't A–Z, and fixed, so it doesn't change from one day
 * to the next. A renamed term keeps its place.
 */
export function todayOrder<T extends { id: string }>(terms: readonly T[]) {
  return [...terms].sort(
    (a, b) =>
      stableHash(a.id) - stableHash(b.id) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * The term for a day (`dayNumber` of the date), from the published terms:
 * consecutive days take consecutive terms in `todayOrder`, so every term
 * shows once before any repeats. `topic` (a topic's address) keeps that
 * topic's terms. Null when there are none.
 */
export function termOfTheDay<T extends DayTerm>(
  terms: readonly T[],
  day: number,
  { topic }: { topic?: string } = {},
): T | null {
  const wanted = topic?.trim();
  const from = wanted
    ? terms.filter((term) => term.topics.some((item) => item.slug === wanted))
    : terms;
  if (from.length === 0) return null;
  const order = todayOrder(from);
  const index = ((day % order.length) + order.length) % order.length;
  return order[index] ?? null;
}

export const glossaryTodayQuerySchema = z.object({
  topic: z.string().trim().max(100).optional(),
});
export type GlossaryTodayQuery = z.infer<typeof glossaryTodayQuerySchema>;

export const glossaryTodayCardSchema = z.object({
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  topics: z.array(topicRefSchema),
});
export type GlossaryTodayCard = z.infer<typeof glossaryTodayCardSchema>;

export const glossaryTodaySchema = z.object({
  /** The day it's for, in the site's time zone: "2026-12-03". */
  date: z.string(),
  /** Null when no published term fits. */
  term: glossaryTodayCardSchema.nullable(),
});
export type GlossaryToday = z.infer<typeof glossaryTodaySchema>;

/* The embed card ------------------------------------------------------- */

/** How tall the embed's iframe is: the card is laid out to fit it. */
export const glossaryEmbedHeight = 220;

/** The embed card's address on the site's own origin. */
export const glossaryEmbedPath = (slug: string) =>
  `/api/embed/glossary/${slug}`;

/**
 * What a partner pastes to show a term's definition card: an iframe on
 * the site's origin, no script.
 */
export function glossaryEmbedSnippet(
  origin: string,
  term: { slug: string; name: string },
) {
  const src = new URL(glossaryEmbedPath(term.slug), origin).href;
  const title = `${term.name}: definition`;
  return `<iframe src="${escapeHtml(src)}" title="${escapeHtml(title)}" width="100%" height="${glossaryEmbedHeight}" style="border:0" loading="lazy"></iframe>`;
}

/** The term page the embed links to, on the site's origin. */
export const glossaryTermUrl = (origin: string, slug: string) =>
  new URL(glossaryTermPath(slug), origin).href;
