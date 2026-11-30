/*
 * Overlays on the public site (PRD 79, part C). A page's answer carries the
 * published overlays whose automatic triggers run on it, and those a link
 * on it (or in the header or footer) opens; nothing else, so a page without
 * any loads no overlay code.
 */
import {
  isOverlaySlug,
  overlayFolder,
  overlayHasPageTrigger,
  overlayLimits,
  overlayName,
  overlayNamesIn,
  overlayPriorityOrder,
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
    .orderBy(asc(pages.createdAt), asc(pages.slug));
}
type OverlayRow = Awaited<ReturnType<typeof publishedOverlays>>[number];

/** A published overlay as the site gets it. */
function siteOverlay(
  row: OverlayRow,
  priority: number,
  targeted: boolean,
): SiteOverlay | null {
  if (!row.published) return null;
  const settings = overlaySettingsOf(row.published.content);
  if (!settings) return null;
  return {
    id: row.id,
    name: overlayName(row.slug),
    title: row.published.title,
    settings,
    content: row.published.content as PageContent,
    targeted,
    priority,
  };
}

/**
 * One published overlay by name, for a link to it on a page that doesn't
 * carry it (PRD 88, part B); null for none, or a draft.
 */
export function overlayByName(
  rows: OverlayRow[],
  name: string,
  order: readonly string[],
): SiteOverlay | null {
  const sorted = overlayPriorityOrder(rows, order);
  const index = sorted.findIndex((row) => overlayName(row.slug) === name);
  const row = sorted[index];
  return row ? siteOverlay(row, index, false) : null;
}

/**
 * Which of the published overlays the page with this slug carries, given
 * the published content that can link one: the page's, the header's and
 * footer's, its tests' variants and its audiences'. A link inside a carried
 * overlay brings the overlay it opens too.
 */
export function carriedOverlays(
  rows: OverlayRow[],
  slug: string,
  contents: unknown[],
  order: readonly string[] = [],
): SiteOverlay[] {
  if (!rows.length) return [];
  // Highest priority first (PRD 88, part B), so a page with more than it
  // carries keeps the ones that go first.
  const sorted = overlayPriorityOrder(rows, order);
  const linked = overlayNamesIn(contents);
  const carried = new Map<string, SiteOverlay>();
  // Again until a pass finds nothing new: an overlay can link one before it.
  for (let before = -1; before !== carried.size; ) {
    before = carried.size;
    for (const [priority, row] of sorted.entries()) {
      if (carried.size === overlayLimits.perPage) break;
      const name = overlayName(row.slug);
      if (!row.published || carried.has(name)) continue;
      const settings = overlaySettingsOf(row.published.content);
      if (!settings) continue;
      // Something on the page opens it by itself (its rule's page
      // conditions allow it here), or a click on a layer with its anchor.
      const targeted =
        overlayHasPageTrigger(settings) && overlayShowsOn(settings, slug);
      if (!targeted && !linked.has(name)) continue;
      const overlay = siteOverlay(row, priority, targeted);
      if (!overlay) continue;
      carried.set(name, overlay);
      for (const other of overlayNamesIn([row.published.content]))
        linked.add(other);
    }
  }
  return [...carried.values()].sort(
    (a, b) => (a.priority ?? 0) - (b.priority ?? 0),
  );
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
