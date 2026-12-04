/*
 * Overlays on the public site (PRD 79, part C). A page's answer carries the
 * published overlays whose automatic triggers run on it, and those a link
 * on it (or in the header or footer) opens; nothing else, so a page without
 * any loads no overlay code.
 */
import {
  discountCodeBlockName,
  discountCodesIn,
  discountWords,
  everyoneViewer,
  hasSocialProof,
  hasUnchosenDiscountCode,
  isOverlaySlug,
  isPopupKind,
  isRecentChange,
  lockContent,
  overlayCountdownEnded,
  overlayFolder,
  overlayHasPageTrigger,
  overlayInPlacePerPage,
  overlayLimits,
  overlayName,
  overlayNamesAddress,
  overlayNamesIn,
  overlayNewsWindow,
  overlayPriorityOrder,
  overlaySettingsOf,
  overlaySettingsSchema,
  overlayShowsOn,
  overlayWithPause,
  type PageContent,
  type PublicDiscount,
  type SiteOverlay,
  type SocialProofCounts,
  socialProofReady,
  withOverlayWords,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  like,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { DiscountLookup } from "../store/promos.js";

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

/**
 * The published overlays in a language (PRD 88, part C): each one with a
 * published translation into it carries the translation's title and
 * layers, with the overlay's own live settings (how it opens, who sees
 * it, paused), so a translation never changes those. The rest stay as
 * they are.
 */
export async function overlaysInLanguage(
  db: Database,
  rows: OverlayRow[],
  language: string | null | undefined,
): Promise<OverlayRow[]> {
  if (!language || !rows.length) return rows;
  const copies = await db
    .select({
      pageId: schema.pageTranslations.pageId,
      published: schema.pageTranslations.published,
    })
    .from(schema.pageTranslations)
    .where(
      and(
        inArray(
          schema.pageTranslations.pageId,
          rows.map((row) => row.id),
        ),
        eq(schema.pageTranslations.language, language),
        isNotNull(schema.pageTranslations.publishedAt),
      ),
    );
  if (!copies.length) return rows;
  return rows.map((row) => {
    const copy = copies.find((item) => item.pageId === row.id)?.published;
    const own = row.published?.content as PageContent | undefined;
    const content = copy?.content as PageContent | undefined;
    if (!row.published || !copy || !own?.ROOT || !content?.ROOT) return row;
    return {
      ...row,
      published: {
        ...row.published,
        title: copy.title,
        content: {
          ...content,
          ROOT: {
            ...content.ROOT,
            props: { ...content.ROOT.props, overlay: own.ROOT.props.overlay },
          },
        },
      },
    };
  });
}

/**
 * The overlays with their discount codes filled in (PRD 95, part C): each
 * Discount code block carries what its code takes off, and `{code}` and
 * `{discount}` in the layers say the first one's. An overlay whose code
 * isn't chosen, or doesn't work now, is left out.
 */
export async function withDiscountCodes<Row extends OverlayRow>(
  rows: Row[],
  usable: DiscountLookup,
): Promise<Row[]> {
  const codesOf = new Map<Row, string[]>();
  for (const row of rows) {
    const content = row.published?.content;
    const codes = discountCodesIn(content);
    if (codes.length || hasUnchosenDiscountCode(content))
      codesOf.set(row, codes);
  }
  if (!codesOf.size) return rows;
  const found = await usable([...new Set([...codesOf.values()].flat())]);
  return rows.flatMap((row) => {
    const codes = codesOf.get(row);
    if (!codes || !row.published) return [row];
    const content = row.published.content as PageContent;
    const discounts = codes.map((code) => found.get(code));
    if (
      !discounts.length ||
      hasUnchosenDiscountCode(content) ||
      discounts.some((discount) => !discount)
    )
      return [];
    return [
      {
        ...row,
        published: {
          ...row.published,
          content: withDiscounts(
            content,
            found,
            discounts[0] as PublicDiscount,
          ),
        },
      },
    ];
  });
}

function withDiscounts(
  content: PageContent,
  found: Map<string, PublicDiscount>,
  first: PublicDiscount,
): PageContent {
  const filled = withOverlayWords(content, discountWords(first));
  for (const [id, node] of Object.entries(filled)) {
    if (node.type.resolvedName !== discountCodeBlockName) continue;
    const code = (node.props as { code?: string }).code ?? "";
    filled[id] = {
      ...node,
      props: { ...node.props, discount: found.get(code) },
    };
  }
  return filled;
}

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
    // An overlay can't hold a Locked block (PRD 94); one that got in
    // another way is sealed as everyone sees it.
    content: lockContent(
      row.published.content as PageContent,
      everyoneViewer,
      null,
    ).content,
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
  const overlay = row ? siteOverlay(row, index, false) : null;
  // Paused with its links off (PRD 88, part C): nothing opens it. A
  // paywall only shows where a lock asks for it (PRD 94), and an in-place
  // one where its pages put it (PRD 95).
  return overlay &&
    !linksOff(overlay.settings) &&
    isPopupKind(overlay.settings.kind)
    ? overlay
    : null;
}

/** Paused, with links to it set not to open it either. */
const linksOff = (settings: { paused: boolean; pausedLinks: string }) =>
  settings.paused && settings.pausedLinks === "off";

/**
 * What decides whether an overlay with a growth block (PRD 95, part B)
 * shows: the changelog's newest day, for What's new, and the shown counts,
 * for Social proof.
 */
export type SiteFacts = {
  newestChange?: () => Promise<string | null>;
  socialProof?: () => Promise<SocialProofCounts>;
};

/**
 * The overlays without stale or empty facts: one holding a What's new
 * block set to a window is left out once the changelog's newest entry is
 * older than it, and one holding a Social proof block until its count is
 * there; also when either can't be read. Each is read only when an
 * overlay asks for it.
 */
export async function withoutStaleFacts<
  T extends { published: { content: unknown } | null },
>(rows: T[], facts: SiteFacts, now: Date): Promise<T[]> {
  const { newestChange, socialProof } = facts;
  const contents = rows.map((row) => row.published?.content);
  const windows = contents.map((content) =>
    newestChange ? overlayNewsWindow(content) : null,
  );
  const proofs = contents.map(
    (content) => Boolean(socialProof) && hasSocialProof(content),
  );
  const asksNews = windows.some((window) => window !== null);
  const asksProof = proofs.some(Boolean);
  if (!asksNews && !asksProof) return rows;
  const [newest, counts] = await Promise.all([
    asksNews && newestChange ? newestChange().catch(() => null) : null,
    asksProof && socialProof ? socialProof().catch(() => null) : null,
  ]);
  return rows.filter((_, index) => {
    const window = windows[index] ?? null;
    if (
      window !== null &&
      (newest === null || !isRecentChange(newest, window, now))
    )
      return false;
    return !proofs[index] || socialProofReady(contents[index], counts);
  });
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
      // A paywall shows where a lock asks for it (PRD 94), and an in-place
      // one where its pages put it (PRD 95), never by itself.
      if (!settings || linksOff(settings) || !isPopupKind(settings.kind))
        continue;
      // Something on the page opens it by itself (its rule's page
      // conditions allow it here), or a click on a layer with its anchor.
      // Paused (PRD 88, part C), only a link to it does.
      const here =
        overlayHasPageTrigger(settings) && overlayShowsOn(settings, slug);
      const targeted = here && !settings.paused;
      // A click on its anchor layer is a link to it.
      const anchored = here && settings.triggers.click !== null;
      if (!targeted && !anchored && !linked.has(name)) continue;
      // Its countdown has ended, set to stop it showing (PRD 95). Checked
      // last, as it walks the content.
      if (overlayCountdownEnded(row.published.content, Date.now())) continue;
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
 * The in-place overlays (PRD 95) the page with this slug shows, highest
 * priority first: published, not paused, set for this page, and not
 * stopped by a countdown that has ended. With `named`, for an address the
 * site's own pages don't answer (a doc or an answer, PRD 106), only those
 * that name it: one set for every page stays on the site's pages.
 */
export function inPlaceOverlays(
  rows: OverlayRow[],
  slug: string,
  order: readonly string[] = [],
  { named = false }: { named?: boolean } = {},
): SiteOverlay[] {
  if (!rows.length) return [];
  const placed: SiteOverlay[] = [];
  for (const [priority, row] of overlayPriorityOrder(rows, order).entries()) {
    if (placed.length === overlayInPlacePerPage) break;
    if (!row.published) continue;
    const settings = overlaySettingsOf(row.published.content);
    if (
      settings?.kind !== "inline" ||
      settings.paused ||
      !overlayShowsOn(settings, slug) ||
      (named && !overlayNamesAddress(settings, slug)) ||
      overlayCountdownEnded(row.published.content, Date.now())
    )
      continue;
    const overlay = siteOverlay(row, priority, true);
    if (overlay) placed.push(overlay);
  }
  return placed;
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

/**
 * An overlay's content as an editor saves it, with the paused state that's
 * stored (PRD 88, part C): only Pause and Resume change it, so an editor
 * opened before either, or a version restored, can't undo one.
 */
export function keepOverlayPause<T>(
  slug: string,
  stored: unknown,
  content: T,
): T {
  if (!isOverlaySlug(slug) || !stored) return content;
  const settings = overlaySettingsSchema.safeParse(stored).data;
  if (!settings) return content;
  return overlayWithPause(content, {
    paused: settings.paused,
    pausedLinks: settings.pausedLinks,
  });
}
