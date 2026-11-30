/*
 * Overlays on the public site (PRD 79, part C). A page's answer carries the
 * published overlays whose automatic triggers run on it, and those a link
 * on it (or in the header or footer) opens; nothing else, so a page without
 * any loads no overlay code. Publishing an overlay checks the pages it names.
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
  overlayTargetCovers,
  overlayTargets,
  type PageContent,
  type SiteOverlay,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  isNotNull,
  like,
  not,
  schema,
} from "@repo/db";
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
 * Refuses to publish an overlay whose settings name a page or folder that
 * no longer exists (renamed or deleted since).
 */
export async function assertOverlayTargets(
  db: Database,
  slug: string,
  content: unknown,
) {
  if (!isOverlaySlug(slug)) return;
  const settings = overlaySettingsOf(content);
  if (!settings)
    throw new HTTPException(400, {
      message: "This overlay has no settings. Open it in the editor to fix it.",
    });
  const targets = overlayTargets(settings);
  if (!targets.length) return;
  const slugs = (
    await db.select({ slug: pages.slug }).from(pages).where(not(overlayPages))
  ).map((row) => row.slug);
  const missing = targets.filter(
    (target) => !slugs.some((page) => overlayTargetCovers(target, page)),
  );
  if (missing.length)
    throw new HTTPException(400, {
      message: `${missing.join(", ")} ${missing.length === 1 ? "isn't a page" : "aren't pages"} any more. Remove ${missing.length === 1 ? "it" : "them"} from the overlay's pages, then publish.`,
    });
}
