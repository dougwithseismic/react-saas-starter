/*
 * Locks on the public site (PRD 94). Every answer that carries page content
 * (the page, its translations, a test's variant, an audience's content, a
 * preview, search and the llms files) goes through `sealTrees` first, so
 * what a visitor doesn't pass is cut out on the server and never sent.
 * Sealed locks then get the paywall they show.
 */
import {
  type AccessViewer,
  effectiveAccess,
  everyoneViewer,
  type FolderAccess,
  foldersOver,
  hasLockedBlocks,
  lockContent,
  overlayName,
  overlaySettingsOf,
  type PageAccessSetting,
  type PageContent,
  type SealedLock,
  type SitePaywall,
} from "@repo/contracts";
import { type Database, schema } from "@repo/db";

type OverlayRow = {
  id: string;
  slug: string;
  published: { title: string; content: unknown } | null;
};

/** A page's own lock or its folder's, or null for an open page. */
export function lockOf(
  page: { slug: string; access: unknown },
  folders: FolderAccess,
) {
  return effectiveAccess(
    { access: page.access, over: foldersOver(page.slug) },
    folders,
  );
}

/** Whether any of these trees, or the page's own setting, locks anything. */
export function anyLocks(
  lock: PageAccessSetting | null,
  contents: readonly unknown[],
) {
  return Boolean(lock?.rule) || contents.some(hasLockedBlocks);
}

/** A sealed lock, with the tree its node is in. */
export type SealedIn = SealedLock & { tree: PageContent };

/**
 * The trees as this viewer may see them: the first with the page's own
 * lock, the rest (header, footer, overlays) with their Locked blocks only.
 * `hidden` lists the blocks that went because they hide.
 */
export function sealTrees(
  viewer: AccessViewer,
  lock: PageAccessSetting | null,
  contents: readonly (PageContent | null | undefined)[],
) {
  const sealed: SealedIn[] = [];
  const hidden: string[] = [];
  const out = contents.map((content, index) => {
    if (!content) return content;
    const result = lockContent(content, viewer, index === 0 ? lock : null);
    for (const each of result.sealed)
      sealed.push({ ...each, tree: result.content });
    hidden.push(...result.hidden);
    return result.content;
  });
  return { contents: out, sealed, hidden };
}

/** The published paywalls among the published overlays. */
export function paywallsIn(rows: readonly OverlayRow[]): SitePaywall[] {
  const out: SitePaywall[] = [];
  for (const row of rows) {
    if (!row.published) continue;
    const settings = overlaySettingsOf(row.published.content);
    if (settings?.kind !== "paywall") continue;
    out.push({
      id: row.id,
      name: overlayName(row.slug),
      title: row.published.title,
      settings,
      // A paywall can't hold a Locked block; one that got in another way
      // is sealed as everyone sees it.
      content: lockContent(
        row.published.content as PageContent,
        everyoneViewer,
        null,
      ).content,
    });
  }
  return out;
}

/** The site's default paywall's id, or null when none is chosen. */
export async function defaultPaywallId(db: Database) {
  const [row] = await db
    .select({ id: schema.siteSettings.defaultPaywall })
    .from(schema.siteSettings)
    .limit(1);
  return row?.id || null;
}

/**
 * The paywalls the sealed locks show: each lock's own when it's published,
 * else the site's default, else the first published paywall. Each sealed
 * node is pointed at the one it shows, so the browser looks it up by id.
 * Without any published paywall, a sealed lock shows a plain message.
 */
export async function paywallsFor(
  db: Database,
  sealed: readonly SealedIn[],
  rows: readonly OverlayRow[],
): Promise<SitePaywall[]> {
  if (sealed.length === 0) return [];
  const all = paywallsIn(rows);
  if (all.length === 0) return [];
  const byId = new Map(all.map((paywall) => [paywall.id, paywall]));
  const needsDefault = sealed.some(
    (lock) => !lock.paywall || !byId.has(lock.paywall),
  );
  const fallbackId = needsDefault ? await defaultPaywallId(db) : null;
  const fallback = (fallbackId ? byId.get(fallbackId) : undefined) ?? all[0];
  const used = new Map<string, SitePaywall>();
  for (const lock of sealed) {
    const chosen =
      (lock.paywall ? byId.get(lock.paywall) : undefined) ?? fallback;
    if (!chosen) continue;
    used.set(chosen.id, chosen);
    const node = lock.tree[lock.node];
    if (node) node.props = { ...node.props, paywall: chosen.id };
  }
  return [...used.values()];
}
