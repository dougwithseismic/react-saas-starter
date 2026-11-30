/*
 * Overlays on the public site (PRD 79, part C). A page's answer carries the
 * published overlays whose automatic triggers run on it, and those a link
 * on it (or in the header or footer) opens; nothing else, so a page without
 * any loads no overlay code.
 */
import {
  isOverlaySlug,
  overlayFolder,
  overlayHasAutoTrigger,
  overlayLimits,
  overlayName,
  overlayNamesIn,
  overlaySettingsOf,
  overlayShowsOn,
  type PageContent,
  type SiteOverlay,
} from "@repo/contracts";
import { and, asc, type Database, isNotNull, like, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { pages } = schema;
/** The rows that are overlays: pages under `overlays/`. */
export const overlayPages = like(pages.slug, `${overlayFolder}/%`);

/** Every published overlay, by name, for `carriedOverlays` to choose from. */
export function publishedOverlays(db: Database) {
  return db
    .select({ id: pages.id, slug: pages.slug, published: pages.published })
    .from(pages)
    .where(and(overlayPages, isNotNull(pages.publishedAt)))
    .orderBy(asc(pages.slug));
}

/**
 * Which of the published overlays the page with this slug carries, given
 * the published content that can link one: the page's, the header's and
 * footer's, its tests' variants and its audiences'. A link inside a carried
 * overlay brings the overlay it opens too.
 */
export function carriedOverlays(
  rows: Awaited<ReturnType<typeof publishedOverlays>>,
  slug: string,
  contents: unknown[],
): SiteOverlay[] {
  if (!rows.length) return [];
  const linked = overlayNamesIn(contents);
  const carried = new Map<string, SiteOverlay>();
  // Again until a pass finds nothing new: an overlay can link one before it.
  for (let before = -1; before !== carried.size; ) {
    before = carried.size;
    for (const row of rows) {
      if (carried.size === overlayLimits.perPage) break;
      const name = overlayName(row.slug);
      if (!row.published || carried.has(name)) continue;
      const settings = overlaySettingsOf(row.published.content);
      if (!settings) continue;
      const targeted =
        overlayHasAutoTrigger(settings) && overlayShowsOn(settings, slug);
      if (!targeted && !linked.has(name)) continue;
      carried.set(name, {
        id: row.id,
        name,
        title: row.published.title,
        settings,
        content: row.published.content as PageContent,
        targeted,
      });
      for (const other of overlayNamesIn([row.published.content]))
        linked.add(other);
    }
  }
  return [...carried.values()];
}

/**
 * Refuses to publish an overlay without settings. What else could stop it
 * working (a page it names that's gone, a draft form) is a warning the
 * editor shows before publishing (PRD 88), not a refusal.
 */
export function assertOverlaySettings(slug: string, content: unknown) {
  if (isOverlaySlug(slug) && !overlaySettingsOf(content))
    throw new HTTPException(400, {
      message: "This overlay has no settings. Open it in the editor to fix it.",
    });
}
