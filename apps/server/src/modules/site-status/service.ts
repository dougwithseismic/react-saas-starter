/*
 * Coming soon and maintenance mode (PRD 92): the site's status, the pages
 * that stay open while it isn't live, whole-site preview links, and the
 * launch at a set time.
 *
 * The status is one row (none is live), read through a short cache so a
 * page request costs nothing; a change here forgets it at once, and
 * listeners (the app's rendered pages) hear of it; a change of status is
 * also handed to its own listeners (the app's event outbox, PRD 105, which
 * raises `site.status_changed`). Coming soon goes live
 * by itself at its launch time: the server checks every minute, and a
 * compare-and-swap on the row means one server does it however many
 * check. Maintenance never ends by itself.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  comingSoonSlug,
  isLegalSlug,
  maintenanceSlug,
  type OpenPage,
  pageHasAddress,
  previewLinkLimits,
  previewTokenSchema,
  type SiteMode,
  type SitePreviewLink,
  type SitePreviewLinkCreated,
  type SiteStatus,
  type SiteStatusInput,
  sitePreviewPath,
  siteStatusInputSchema,
  siteStatusLimits,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  isNull,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Audit } from "../audit/service.js";
import type { SiteStatusChanged } from "../hooks/payloads.js";

const { siteStatus, sitePreviewLinks, pages, user } = schema;
const rowId = "site";
const day = 86_400_000;

export type SiteState = {
  mode: SiteMode;
  launchAt: Date | null;
  backBy: Date | null;
  changedAt: Date | null;
  changedById: string | null;
};
const liveState: SiteState = {
  mode: "live",
  launchAt: null,
  backBy: null,
  changedAt: null,
  changedById: null,
};

/** A status as the audit log and the agent tools tell it. */
export const stateDetails = (state: SiteState) => ({
  mode: state.mode,
  ...(state.launchAt ? { launchAt: state.launchAt.toISOString() } : {}),
  ...(state.backBy ? { backBy: state.backBy.toISOString() } : {}),
});

/** The sha256 a whole-site preview token is stored as. */
export const sitePreviewTokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** The audit log's actor for a launch whose admin is gone. */
export const siteLaunchActor = {
  actorId: "site-launch",
  actorEmail: "Scheduled launch",
} as const;

export function createSiteStatus(
  db: Database,
  {
    audit,
    now = () => new Date(),
    ttl = 2_000,
    timeZone = async () => "UTC",
  }: {
    audit?: Pick<Audit, "record">;
    now?: () => Date;
    /** The site's time zone (Site settings), for the times' labels. */
    timeZone?: () => Promise<string>;
    /** How long a read of the status, or of the open pages, is kept. */
    ttl?: number;
  } = {},
) {
  let cached: { at: number; state: SiteState } | null = null;
  let keptOpen: { at: number; slugs: Set<string> } | null = null;
  const previews = new Map<string, { at: number; open: boolean }>();
  const listeners = new Set<() => void>();
  const statusListeners = new Set<(changed: SiteStatusChanged) => unknown>();
  const fresh = (entry: { at: number } | null | undefined) =>
    !!entry && Date.now() - entry.at < ttl;

  /** Forgets what's kept, after a change here or elsewhere in the admin. */
  function forget() {
    cached = null;
    keptOpen = null;
    previews.clear();
  }
  function changed() {
    forget();
    for (const listener of listeners) listener();
  }
  /** Hands a saved change of status to its listeners; they never throw. */
  function statusChanged(change: SiteStatusChanged) {
    for (const listener of statusListeners) void listener(change);
  }

  async function read(): Promise<SiteState> {
    const [row] = await db
      .select()
      .from(siteStatus)
      .where(eq(siteStatus.id, rowId));
    return row
      ? {
          mode: row.mode,
          launchAt: row.launchAt,
          backBy: row.backBy,
          changedAt: row.changedAt,
          changedById: row.changedBy,
        }
      : liveState;
  }

  async function siteTimeZone() {
    return timeZone().catch(() => "UTC");
  }

  async function current(): Promise<SiteState> {
    if (cached && fresh(cached)) return cached.state;
    const state = await read();
    cached = { at: Date.now(), state };
    return state;
  }

  /** The pages kept open by hand (legal pages are open by their address). */
  async function keptOpenSlugs() {
    if (keptOpen && fresh(keptOpen)) return keptOpen.slugs;
    const rows = await db
      .select({ slug: pages.slug })
      .from(pages)
      .where(eq(pages.keepOpen, true));
    const slugs = new Set(rows.map((row) => row.slug));
    keptOpen = { at: Date.now(), slugs };
    return slugs;
  }

  async function findLink(token: string) {
    const [found] = await db
      .select({
        link: sitePreviewLinks,
        makerBanned: user.banned,
        makerBanExpires: user.banExpires,
      })
      .from(sitePreviewLinks)
      .leftJoin(user, eq(user.id, sitePreviewLinks.createdBy))
      .where(eq(sitePreviewLinks.tokenHash, sitePreviewTokenHash(token)));
    if (!found) return null;
    const banned =
      !!found.makerBanned &&
      (!found.makerBanExpires ||
        found.makerBanExpires.getTime() > now().getTime());
    return {
      ...found.link,
      open:
        !found.link.revokedAt &&
        !banned &&
        found.link.expiresAt.getTime() > now().getTime(),
    };
  }

  const liveLinks = () =>
    and(
      isNull(sitePreviewLinks.revokedAt),
      gt(sitePreviewLinks.expiresAt, now()),
    );

  return {
    current,
    forget,
    /** Hears of every change of status, and of a kept-open page. */
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /**
     * Hears of each change of status once it's saved: an admin's or an
     * agent's, and a launch at its time.
     */
    onStatusChanged(listener: (changed: SiteStatusChanged) => unknown) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    /** Whether the page at this slug stays open while the site isn't live. */
    /** The site's time zone, UTC when it can't be read. */
    timeZone: siteTimeZone,
    async isOpen(slug: string) {
      return isLegalSlug(slug) || (await keptOpenSlugs()).has(slug);
    },
    /**
     * The status as the admin panel shows it, but for whether pages
     * render: that's the server's setting, which the route adds.
     */
    async admin(): Promise<Omit<SiteStatus, "rendering">> {
      const state = await read();
      const [changer, rows] = await Promise.all([
        state.changedById
          ? db
              .select({ name: user.name })
              .from(user)
              .where(eq(user.id, state.changedById))
          : [],
        db
          .select({
            id: pages.id,
            slug: pages.slug,
            title: pages.title,
            keepOpen: pages.keepOpen,
            publishedAt: pages.publishedAt,
          })
          .from(pages),
      ]);
      const idOf = (slug: string) =>
        rows.find((row) => row.slug === slug)?.id ?? null;
      const open: OpenPage[] = rows
        .filter(
          (row) =>
            row.publishedAt &&
            pageHasAddress(row.slug) &&
            (row.keepOpen || isLegalSlug(row.slug)),
        )
        .map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          legal: isLegalSlug(row.slug),
        }))
        .sort((a, b) => a.slug.localeCompare(b.slug));
      return {
        mode: state.mode,
        launchAt: state.launchAt?.toISOString() ?? null,
        backBy: state.backBy?.toISOString() ?? null,
        timeZone: await siteTimeZone(),
        changedAt: state.changedAt?.toISOString() ?? null,
        changedBy: changer[0]?.name ?? null,
        pages: {
          comingSoon: idOf(comingSoonSlug),
          maintenance: idOf(maintenanceSlug),
        },
        open,
      };
    },
    /**
     * Switches the site's status (owners and admins: the routes and agent
     * tools check). A launch time belongs to coming soon and a back-by time
     * to maintenance; switching drops the other's.
     */
    async set(actorId: string, input: SiteStatusInput) {
      const parsed = siteStatusInputSchema.safeParse(input);
      if (!parsed.success)
        throw new HTTPException(400, {
          message: parsed.error.issues[0]?.message ?? "That status isn't valid",
        });
      const { mode, launchAt, backBy } = parsed.data;
      const from = await read();
      const values = {
        mode,
        launchAt:
          mode === "coming-soon" && launchAt ? new Date(launchAt) : null,
        backBy: mode === "maintenance" && backBy ? new Date(backBy) : null,
        changedBy: actorId,
        changedAt: now(),
      };
      await db
        .insert(siteStatus)
        .values({ id: rowId, ...values })
        .onConflictDoUpdate({ target: siteStatus.id, set: values });
      changed();
      const to: SiteState = {
        mode,
        launchAt: values.launchAt,
        backBy: values.backBy,
        changedAt: values.changedAt,
        changedById: actorId,
      };
      // A save that changes nothing isn't news.
      const sameTime = (a: Date | null, b: Date | null) =>
        (a?.getTime() ?? null) === (b?.getTime() ?? null);
      if (
        from.mode !== mode ||
        !sameTime(from.launchAt, values.launchAt) ||
        !sameTime(from.backBy, values.backBy)
      )
        statusChanged({
          from: from.mode,
          to: mode,
          launchAt: values.launchAt,
          backBy: values.backBy,
          changedBy: actorId,
          scheduled: false,
        });
      return { from, to };
    },
    /**
     * Records a change made outside the admin routes (an agent tool) as the
     * routes' audit does: site.status_changed, from and to.
     */
    async record(
      actor: { id: string; email: string },
      change: { from: SiteState; to: SiteState },
      details: Record<string, unknown> = {},
    ) {
      await audit?.record({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "site.status_changed",
        details: {
          from: change.from.mode,
          to: change.to.mode,
          ...stateDetails(change.to),
          ...details,
        },
      });
    },
    /**
     * Takes a coming soon site live when its launch time has come; the
     * server calls this every minute. Recorded as site.status_changed, as
     * the admin who set the time. True when it went live.
     */
    async launchDue() {
      const state = await read();
      if (
        state.mode !== "coming-soon" ||
        !state.launchAt ||
        state.launchAt.getTime() > now().getTime()
      )
        return false;
      const [done] = await db
        .update(siteStatus)
        .set({ mode: "live", launchAt: null, backBy: null, changedAt: now() })
        .where(
          and(
            eq(siteStatus.id, rowId),
            eq(siteStatus.mode, "coming-soon"),
            eq(siteStatus.launchAt, state.launchAt),
          ),
        )
        .returning({ id: siteStatus.id });
      // Another server took it live first.
      if (!done) return false;
      const [admin] = state.changedById
        ? await db
            .select({ id: user.id, email: user.email })
            .from(user)
            .where(eq(user.id, state.changedById))
        : [];
      await audit?.record({
        ...(admin
          ? { actorId: admin.id, actorEmail: admin.email }
          : siteLaunchActor),
        action: "site.status_changed",
        details: {
          from: "coming-soon",
          to: "live",
          scheduled: true,
          launchAt: state.launchAt.toISOString(),
        },
      });
      changed();
      statusChanged({
        from: "coming-soon",
        to: "live",
        launchAt: state.launchAt,
        backBy: null,
        changedBy: admin?.id ?? siteLaunchActor.actorId,
        scheduled: true,
      });
      return true;
    },
    /**
     * Keeps a page open while the site isn't live, or stops. Not a draft:
     * it takes effect at once.
     */
    async setKeepOpen(actorId: string, pageId: string, keepOpen: boolean) {
      const [found] = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(eq(pages.id, pageId));
      if (!found)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      if (!pageHasAddress(found.slug))
        throw new HTTPException(400, {
          message:
            "Only pages with an address can be kept open. The header, footer and system pages follow the site's status.",
        });
      await db
        .update(pages)
        .set({ keepOpen, updatedBy: actorId })
        .where(eq(pages.id, pageId));
      changed();
      return { id: pageId, slug: found.slug, keepOpen };
    },
    /** The live whole-site preview links, newest first. */
    async links(): Promise<SitePreviewLink[]> {
      const rows = await db
        .select({
          id: sitePreviewLinks.id,
          createdAt: sitePreviewLinks.createdAt,
          expiresAt: sitePreviewLinks.expiresAt,
          createdBy: user.name,
        })
        .from(sitePreviewLinks)
        .leftJoin(user, eq(user.id, sitePreviewLinks.createdBy))
        .where(liveLinks())
        .orderBy(desc(sitePreviewLinks.createdAt), sitePreviewLinks.id);
      return rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        createdBy: row.createdBy,
      }));
    },
    /** A new link for a week: the only time its token is sent. */
    async createLink(actorId: string): Promise<SitePreviewLinkCreated> {
      const [held] = await db
        .select({ n: count() })
        .from(sitePreviewLinks)
        .where(liveLinks());
      if ((held?.n ?? 0) >= siteStatusLimits.previewLinks)
        throw new HTTPException(409, {
          message: `There are ${siteStatusLimits.previewLinks} live preview links. Revoke one to make another.`,
        });
      const token = randomBytes(previewLinkLimits.tokenBytes).toString(
        "base64url",
      );
      const at = now();
      const [row] = await db
        .insert(sitePreviewLinks)
        .values({
          id: randomUUID(),
          tokenHash: sitePreviewTokenHash(token),
          expiresAt: new Date(
            at.getTime() + siteStatusLimits.previewDays * day,
          ),
          createdBy: actorId,
          createdAt: at,
        })
        .returning();
      if (!row) throw new Error("The preview link wasn't saved");
      const [maker] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, actorId));
      return {
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        createdBy: maker?.name ?? null,
        path: sitePreviewPath(token),
      };
    },
    /** Turns a link off at once; whoever holds its cookie sees the system page. */
    async revokeLink(linkId: string) {
      const [row] = await db
        .select({ revokedAt: sitePreviewLinks.revokedAt })
        .from(sitePreviewLinks)
        .where(eq(sitePreviewLinks.id, linkId));
      if (!row)
        throw new HTTPException(404, {
          message: "That preview link doesn't exist",
        });
      if (!row.revokedAt)
        await db
          .update(sitePreviewLinks)
          .set({ revokedAt: now() })
          .where(eq(sitePreviewLinks.id, linkId));
      previews.clear();
    },
    /**
     * Opening a link: when it lasts until, or null when it doesn't open
     * (never made, revoked, expired, or its admin banned).
     */
    async openLink(token: string): Promise<Date | null> {
      if (!previewTokenSchema.safeParse(token).success) return null;
      const link = await findLink(token);
      return link?.open ? link.expiresAt : null;
    },
    /** Whether a preview cookie's token still opens the site. Kept briefly. */
    async previewOpens(token: string | undefined) {
      if (!token || !previewTokenSchema.safeParse(token).success) return false;
      const key = sitePreviewTokenHash(token);
      const known = previews.get(key);
      if (known && fresh(known)) return known.open;
      const link = await findLink(token);
      const open = !!link?.open;
      if (previews.size > 1000) previews.clear();
      previews.set(key, { at: Date.now(), open });
      return open;
    },
  };
}
export type SiteStatusService = ReturnType<typeof createSiteStatus>;
