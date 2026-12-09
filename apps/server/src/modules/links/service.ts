/*
 * Short links and QR codes (PRD 148, part A). A link is /go/<key>, sent on
 * to a page of the site or an https:// address that can change at any time
 * while the printed code stays the same. Every change of where it goes is
 * kept and can be restored; swaps can be set for a time and the server's
 * minute tick applies them. Each click and scan is recorded in the
 * background (bots left out) with a daily count, and conversions within 30
 * days of one count for the link (stats.ts). Links are archived, never
 * deleted: a code in print keeps working.
 *
 * Keys are unique across these links and the affiliates' /r/ links and
 * codes, checked both ways (affiliates' keyTaken reads short_links too).
 */
import { randomUUID } from "node:crypto";
import {
  type CreateShortLink,
  createShortLinkSchema,
  type LinkDestinationKind,
  type LinkDetail,
  type LinkHealth,
  type LinkStatRange,
  linkFinalUrl,
  linkLimits,
  type QrDesign,
  qrContent,
  qrDesignSchema,
  randomLinkKey,
  type ShortLink,
  type ShortLinkList,
  shortLinkUrl,
  type UpdateShortLink,
  updateShortLinkSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { SeoSource } from "../seo/files.js";
import {
  type ClickKind,
  isExpired,
  type ResolvedLink,
  storedUtm,
} from "./redirect.js";
import {
  conversionsByLink,
  countsByLink,
  dayMs,
  linkStats,
  linksReport,
} from "./stats.js";

const {
  shortLinks: links,
  shortLinkChanges: changes,
  shortLinkSwaps: swaps,
  shortLinkClicks: clicks,
  user,
} = schema;

const notFound = () => new HTTPException(404, { message: "Link not found" });
const conflict = (message: string) => new HTTPException(409, { message });
const unprocessable = (message: string) => new HTTPException(422, { message });
const keyTakenMessage = "That key is taken. Try another.";

type Row = typeof links.$inferSelect;

/** A click or scan, as the redirect saw it. */
export type Visit = {
  kind: ClickKind;
  at: Date;
  referrer: string | null;
  country: string | null;
  device: string;
  system: string;
  browser: string;
  visitorId: string | null;
  visitorKey: string;
  userId: string | null;
};

export type LinksOptions = {
  origin: string;
  logger?: Pick<Logger, "warn">;
};

/** Which picker group a site page falls in, by the source it came from. */
const kindOfSource: Record<string, LinkDestinationKind> = {
  pages: "page",
  newsletter: "post",
  products: "product",
  categories: "product",
  courses: "course",
  events: "event",
};

const healthOf = (row: Row): LinkHealth => ({
  state: row.healthState,
  status: row.healthStatus,
  reason: row.healthReason,
  checkedAt: row.healthCheckedAt?.toISOString() ?? null,
});

/** A link's health, back to unchecked: its destination is new. */
const unchecked = {
  healthState: "unchecked",
  healthStatus: null,
  healthReason: null,
  healthCheckedAt: null,
} as const;

const designOf = (value: unknown): QrDesign => {
  const parsed = qrDesignSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : qrDesignSchema.parse({});
};

export function createLinks(db: Database, options: LinksOptions) {
  const { origin, logger } = options;
  let sources: SeoSource[] = [];
  let redirects: (path: string) => Promise<boolean> = async () => false;

  function resolvedOf(row: Row): ResolvedLink {
    return {
      id: row.id,
      key: row.key,
      destination: row.destination,
      utm: storedUtm(row.utm),
      expiresAt: row.expiresAt,
      maxClicks: row.maxClicks,
      fallback: row.fallback,
      total: row.total,
    };
  }

  function shape(
    row: Row,
    extra: {
      swaps: number;
      recent: ShortLink["recent"];
    },
    now = new Date(),
  ): ShortLink {
    const resolved = resolvedOf(row);
    return {
      id: row.id,
      key: row.key,
      url: shortLinkUrl(origin, row.key),
      qrUrl: qrContent(origin, row.key),
      title: row.title,
      destination: row.destination,
      utm: resolved.utm,
      finalUrl: linkFinalUrl(resolved, origin),
      tags: row.tags,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      maxClicks: row.maxClicks,
      fallback: row.fallback,
      expired: isExpired(resolved, now),
      archived: row.archivedAt !== null,
      qr: designOf(row.qr),
      health: healthOf(row),
      total: row.total,
      swaps: extra.swaps,
      recent: extra.recent,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Whether a short link (other than `except`) or an affiliate has the key. */
  async function keyTaken(key: string, except?: string) {
    const [[own], [affiliateLink], [affiliate]] = await Promise.all([
      db
        .select({ id: links.id })
        .from(links)
        .where(eq(links.key, key))
        .limit(1),
      db
        .select({ id: schema.affiliateLinks.id })
        .from(schema.affiliateLinks)
        .where(eq(schema.affiliateLinks.key, key))
        .limit(1),
      db
        .select({ id: schema.affiliates.id })
        .from(schema.affiliates)
        .where(eq(schema.affiliates.code, key))
        .limit(1),
    ]);
    return Boolean((own && own.id !== except) || affiliateLink || affiliate);
  }

  async function find(id: string) {
    const [row] = await db.select().from(links).where(eq(links.id, id));
    if (!row) throw notFound();
    return row;
  }

  async function waitingSwaps(ids: string[]) {
    if (ids.length === 0) return new Map<string, number>();
    const rows = await db
      .select({ linkId: swaps.linkId, count: sql<number>`count(*)::int` })
      .from(swaps)
      .where(and(inArray(swaps.linkId, ids), isNull(swaps.appliedAt)))
      .groupBy(swaps.linkId);
    return new Map(rows.map((row) => [row.linkId, row.count]));
  }

  async function recentOf(rows: Row[], now: Date) {
    const since = new Date(now.getTime() - 29 * dayMs);
    const ids = rows.map((row) => row.id);
    const [counts, converted, waiting] = await Promise.all([
      countsByLink(db, since, ids),
      conversionsByLink(db, since, ids),
      waitingSwaps(ids),
    ]);
    return (row: Row) => ({
      swaps: waiting.get(row.id) ?? 0,
      recent: {
        clicks: counts.get(row.id)?.clicks ?? 0,
        scans: counts.get(row.id)?.scans ?? 0,
        revenue: converted.get(row.id)?.revenue ?? [],
      },
    });
  }

  async function recordChange(
    linkId: string,
    from: string | null,
    to: string,
    source: "created" | "edit" | "restore" | "schedule",
    by: string | null,
    at = new Date(),
  ) {
    await db.insert(changes).values({
      id: randomUUID(),
      linkId,
      fromDestination: from,
      toDestination: to,
      source,
      changedBy: by,
      at,
    });
  }

  /** Sends the link somewhere new, kept in its history. */
  async function moveTo(
    id: string,
    from: string,
    to: string,
    source: "restore" | "schedule",
    by: string | null,
    at = new Date(),
  ) {
    await db
      .update(links)
      .set({ destination: to, ...unchecked })
      .where(eq(links.id, id));
    await recordChange(id, from, to, source, by, at);
  }

  async function detail(id: string, now = new Date()): Promise<LinkDetail> {
    const row = await find(id);
    const [extra, history, waiting] = await Promise.all([
      recentOf([row], now),
      db
        .select({
          id: changes.id,
          from: changes.fromDestination,
          to: changes.toDestination,
          source: changes.source,
          at: changes.at,
          name: user.name,
          email: user.email,
        })
        .from(changes)
        .leftJoin(user, eq(user.id, changes.changedBy))
        .where(eq(changes.linkId, id))
        .orderBy(desc(changes.at))
        .limit(100),
      db
        .select({
          id: swaps.id,
          at: swaps.at,
          to: swaps.toDestination,
          createdAt: swaps.createdAt,
          name: user.name,
          email: user.email,
        })
        .from(swaps)
        .leftJoin(user, eq(user.id, swaps.createdBy))
        .where(and(eq(swaps.linkId, id), isNull(swaps.appliedAt)))
        .orderBy(asc(swaps.at)),
    ]);
    const actor = (entry: { name: string | null; email: string | null }) =>
      entry.email ? { name: entry.name ?? "", email: entry.email } : null;
    return {
      link: shape(row, extra(row), now),
      history: history.map((entry) => ({
        id: entry.id,
        from: entry.from,
        to: entry.to,
        source: entry.source,
        at: entry.at.toISOString(),
        by: actor(entry),
      })),
      swaps: waiting.map((entry) => ({
        id: entry.id,
        at: entry.at.toISOString(),
        to: entry.to,
        createdAt: entry.createdAt.toISOString(),
        by: actor(entry),
      })),
    };
  }

  return {
    /**
     * The site's public pages, for the picker and the health check, and
     * whether a redirect covers a path (a moved page still opens).
     */
    readsSite(
      siteSources: SeoSource[],
      redirected?: (path: string) => Promise<boolean>,
    ) {
      sources = siteSources;
      if (redirected) redirects = redirected;
    },
    redirected: (path: string) => redirects(path),
    keyTaken,

    /** One indexed lookup, for the redirect. */
    async resolve(key: string): Promise<ResolvedLink | null> {
      const [row] = await db
        .select({
          id: links.id,
          key: links.key,
          destination: links.destination,
          utm: links.utm,
          expiresAt: links.expiresAt,
          maxClicks: links.maxClicks,
          fallback: links.fallback,
          total: links.total,
        })
        .from(links)
        .where(eq(links.key, key.toLowerCase()))
        .limit(1);
      return row ? { ...row, utm: storedUtm(row.utm) } : null;
    },

    /** What a link's QR code is drawn from, without its history or numbers. */
    async design(id: string) {
      const [row] = await db
        .select({ key: links.key, title: links.title, qr: links.qr })
        .from(links)
        .where(eq(links.id, id));
      if (!row) throw notFound();
      return { key: row.key, title: row.title, qr: designOf(row.qr) };
    },

    /**
     * A click or scan, kept: the row (its first time through this link or
     * not), the day's counts and the link's total, in one statement.
     */
    async record(linkId: string, visit: Visit) {
      const day = visit.at.toISOString().slice(0, 10);
      const click = visit.kind === "click" ? 1 : 0;
      const scan = visit.kind === "scan" ? 1 : 0;
      await db.execute(sql`
        with kept as (
          insert into short_link_clicks (id, link_id, at, kind, referrer,
            country, device, system, browser, visitor_id, visitor_key,
            user_id, first)
          values (${randomUUID()}, ${linkId}, ${visit.at}, ${visit.kind},
            ${visit.referrer}, ${visit.country}, ${visit.device},
            ${visit.system}, ${visit.browser}, ${visit.visitorId},
            ${visit.visitorKey}, ${visit.userId},
            not exists (
              select 1 from short_link_clicks
              where link_id = ${linkId} and visitor_key = ${visit.visitorKey}
            ))
          returning first
        ), counted as (
          insert into short_link_days (link_id, day, clicks, scans,
            unique_clicks, unique_scans)
          select ${linkId}, ${day}::date, ${click}, ${scan},
            case when kept.first then ${click} else 0 end,
            case when kept.first then ${scan} else 0 end
          from kept
          on conflict (link_id, day) do update set
            clicks = short_link_days.clicks + excluded.clicks,
            scans = short_link_days.scans + excluded.scans,
            unique_clicks = short_link_days.unique_clicks + excluded.unique_clicks,
            unique_scans = short_link_days.unique_scans + excluded.unique_scans
        )
        update short_links set total = total + 1 where id = ${linkId}`);
    },

    async list(
      filter: { q?: string; tag?: string; archived?: boolean } = {},
      now = new Date(),
    ): Promise<ShortLinkList> {
      const rows = await db.select().from(links).orderBy(desc(links.createdAt));
      const counts = {
        live: rows.filter((row) => !row.archivedAt).length,
        archived: rows.filter((row) => row.archivedAt).length,
      };
      const tags = [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) =>
        a.localeCompare(b),
      );
      const q = filter.q?.trim().toLowerCase() ?? "";
      const tag = filter.tag?.toLowerCase() ?? "";
      const shown = rows.filter(
        (row) =>
          Boolean(row.archivedAt) === Boolean(filter.archived) &&
          (!tag || row.tags.some((each) => each.toLowerCase() === tag)) &&
          (!q ||
            row.key.includes(q) ||
            row.title.toLowerCase().includes(q) ||
            row.destination.toLowerCase().includes(q)),
      );
      const extra = await recentOf(shown, now);
      return {
        links: shown.map((row) => shape(row, extra(row), now)),
        tags,
        counts,
      };
    },

    detail,

    async create(input: CreateShortLink, by: string | null) {
      const parsed = createShortLinkSchema.parse(input);
      let key = parsed.key;
      if (key) {
        if (await keyTaken(key)) throw conflict(keyTakenMessage);
      } else {
        for (let tries = 0; ; tries++) {
          key = randomLinkKey();
          if (!(await keyTaken(key))) break;
          if (tries > 20) throw conflict("Couldn't find a free key. Type one.");
        }
      }
      const id = randomUUID();
      try {
        await db.insert(links).values({
          id,
          key,
          title: parsed.title,
          destination: parsed.destination,
          utm: parsed.utm,
          tags: parsed.tags,
          expiresAt: parsed.expiresAt ? new Date(parsed.expiresAt) : null,
          maxClicks: parsed.maxClicks,
          fallback: parsed.fallback,
          qr: parsed.qr,
          createdBy: by,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict(keyTakenMessage);
        throw error;
      }
      await recordChange(id, null, parsed.destination, "created", by);
      return detail(id);
    },

    /**
     * A change. A new destination is kept in the history; the key changes
     * only while nothing has used the link, so no printed code breaks.
     */
    async update(id: string, input: UpdateShortLink, by: string | null) {
      const patch = updateShortLinkSchema.parse(input);
      const row = await find(id);
      const set: Partial<typeof links.$inferInsert> = {};
      if (patch.key !== undefined && patch.key !== row.key) {
        if (row.total > 0)
          throw conflict(
            "This link has been used, so its key stays: printed codes and shared links point at it.",
          );
        if (await keyTaken(patch.key, id)) throw conflict(keyTakenMessage);
        set.key = patch.key;
      }
      if (patch.title !== undefined) set.title = patch.title;
      if (patch.destination !== undefined) set.destination = patch.destination;
      if (patch.utm !== undefined) set.utm = patch.utm;
      if (patch.tags !== undefined) set.tags = patch.tags;
      if (patch.expiresAt !== undefined)
        set.expiresAt = patch.expiresAt ? new Date(patch.expiresAt) : null;
      if (patch.maxClicks !== undefined) set.maxClicks = patch.maxClicks;
      if (patch.fallback !== undefined) set.fallback = patch.fallback;
      if (patch.qr !== undefined) set.qr = patch.qr;
      if (patch.archived !== undefined)
        set.archivedAt = patch.archived ? (row.archivedAt ?? new Date()) : null;
      const moved =
        patch.destination !== undefined &&
        patch.destination !== row.destination;
      // A new destination is checked again by the next health check.
      if (moved) Object.assign(set, unchecked);
      if (Object.keys(set).length > 0) {
        try {
          await db.update(links).set(set).where(eq(links.id, id));
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict(keyTakenMessage);
          throw error;
        }
      }
      if (moved && patch.destination)
        await recordChange(id, row.destination, patch.destination, "edit", by);
      return detail(id);
    },

    /** Goes back to where a change sent it, kept as a change of its own. */
    async restore(id: string, changeId: string, by: string | null) {
      const row = await find(id);
      const [change] = await db
        .select()
        .from(changes)
        .where(and(eq(changes.id, changeId), eq(changes.linkId, id)));
      if (!change) throw notFound();
      if (change.toDestination !== row.destination)
        await moveTo(id, row.destination, change.toDestination, "restore", by);
      return detail(id);
    },

    async addSwap(
      id: string,
      input: { at: string; destination: string },
      by: string | null,
      now = new Date(),
    ) {
      await find(id);
      const at = new Date(input.at);
      if (at.getTime() <= now.getTime())
        throw unprocessable("Pick a time in the future.");
      const [{ waiting } = { waiting: 0 }] = await db
        .select({ waiting: sql<number>`count(*)::int` })
        .from(swaps)
        .where(and(eq(swaps.linkId, id), isNull(swaps.appliedAt)));
      if (waiting >= linkLimits.swaps)
        throw unprocessable(
          `A link can have ${linkLimits.swaps} swaps waiting.`,
        );
      await db.insert(swaps).values({
        id: randomUUID(),
        linkId: id,
        at,
        toDestination: input.destination,
        createdBy: by,
      });
      return detail(id);
    },

    async removeSwap(id: string, swapId: string) {
      const removed = await db
        .delete(swaps)
        .where(
          and(
            eq(swaps.id, swapId),
            eq(swaps.linkId, id),
            isNull(swaps.appliedAt),
          ),
        )
        .returning({ id: swaps.id });
      if (removed.length === 0) throw notFound();
      return detail(id);
    },

    /**
     * Swaps whose time has come, applied in time order. Each is claimed by
     * stamping it first, so two servers never apply one twice.
     */
    async applySwaps(now = new Date()) {
      const due = await db
        .update(swaps)
        .set({ appliedAt: now })
        .where(and(isNull(swaps.appliedAt), lte(swaps.at, now)))
        .returning();
      due.sort((a, b) => a.at.getTime() - b.at.getTime());
      for (const swap of due) {
        const [row] = await db
          .select({ destination: links.destination })
          .from(links)
          .where(eq(links.id, swap.linkId));
        if (!row || row.destination === swap.toDestination) continue;
        await moveTo(
          swap.linkId,
          row.destination,
          swap.toDestination,
          "schedule",
          swap.createdBy,
          swap.at,
        );
      }
      return due.length;
    },

    stats(id: string, range: LinkStatRange, now = new Date()) {
      return find(id).then(() => linkStats(db, id, range, now));
    },

    report(days: number, now = new Date()) {
      return linksReport(db, days, now);
    },

    /** Pages, posts, products and courses a link can go to. */
    async destinations() {
      const lists = await Promise.all(
        sources.map(async (source) => ({
          kind: kindOfSource[source.name] ?? "other",
          entries: await source.entries().catch(() => []),
        })),
      );
      const seen = new Set<string>();
      const destinations: {
        path: string;
        title: string;
        kind: LinkDestinationKind;
      }[] = [];
      for (const { kind, entries } of lists)
        for (const entry of entries) {
          if (seen.has(entry.path) || entry.private) continue;
          seen.add(entry.path);
          destinations.push({ path: entry.path, title: entry.title, kind });
        }
      return { destinations };
    },

    /** Every live link's destination, for the health check. */
    async destinationsToCheck() {
      return db
        .select({
          id: links.id,
          key: links.key,
          title: links.title,
          destination: links.destination,
          healthState: links.healthState,
        })
        .from(links)
        .where(isNull(links.archivedAt));
    },

    /** The site's public paths, for checking site destinations. */
    async sitePaths() {
      const lists = await Promise.all(
        sources.map((source) => source.entries().catch(() => [])),
      );
      return new Set(lists.flat().map((entry) => entry.path));
    },

    /**
     * A check's verdict, kept only if the link still goes where it was
     * checked: false when it was changed meanwhile.
     */
    async markHealth(
      id: string,
      destination: string,
      health: {
        state: "ok" | "broken";
        status: number | null;
        reason: string | null;
      },
      now = new Date(),
    ) {
      const marked = await db
        .update(links)
        .set({
          healthState: health.state,
          healthStatus: health.status,
          healthReason: health.reason,
          healthCheckedAt: now,
          // The check isn't an edit.
          updatedAt: sql`${links.updatedAt}`,
        })
        .where(and(eq(links.id, id), eq(links.destination, destination)))
        .returning({ id: links.id });
      return marked.length > 0;
    },

    /** Broken links, for the weekly report. */
    async broken() {
      return db
        .select({
          key: links.key,
          title: links.title,
          destination: links.destination,
          reason: links.healthReason,
        })
        .from(links)
        .where(and(eq(links.healthState, "broken"), isNull(links.archivedAt)))
        .orderBy(asc(links.key));
    },

    /** Raw clicks past Analytics' retention; the daily counts stay. */
    async prune(now = new Date(), retentionDays = 400) {
      await db
        .delete(clicks)
        .where(lt(clicks.at, new Date(now.getTime() - retentionDays * dayMs)));
    },

    logger,
  };
}

export type Links = ReturnType<typeof createLinks>;
