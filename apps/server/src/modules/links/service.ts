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
 *
 * Part C2: each live affiliate link (an approved affiliate's main link and
 * their named links) is kept here too, as a link of subject kind
 * `affiliate` or `affiliate_link` under the same key, so /r/'s clicks and
 * scans are recorded and counted as any link's are. The affiliates' tables
 * stay the truth: `syncAffiliates` makes, archives and points these at
 * what they say (on the list's read, the minute tick and a first click),
 * nothing here edits them, and /go/ doesn't answer to their keys.
 */
import { randomUUID } from "node:crypto";
import {
  affiliateLinkKinds,
  affiliateLinkPrefix,
  type CreateShortLink,
  createShortLinkSchema,
  defaultLinkRotation,
  emptyLinkPreview,
  goPrefix,
  isAffiliateLinkKind,
  isModePageSlug,
  isOverlaySlug,
  isPartSlug,
  type LinkAffiliate,
  type LinkDestinationKind,
  type LinkDetail,
  type LinkFollows,
  type LinkHealth,
  type LinkPin,
  type LinkPreview,
  type LinkRotation,
  type LinkStatRange,
  type LinkSubject,
  type LinkSubjectKind,
  linkDevices,
  linkFinalUrl,
  linkLimits,
  linkPageSlug,
  linkPreviewSchema,
  linkRotationSchema,
  linkSubjectKinds,
  linkSubjectLabels,
  linkSubjectPath,
  type QrDesign,
  qrContent,
  qrDesignSchema,
  type RotationResults,
  randomLinkKey,
  rotationArms,
  type ShareLink,
  type ShortLink,
  type ShortLinkKind,
  type ShortLinkList,
  samePage,
  sampleDataPrefix,
  shareKey,
  shareUtm,
  shortLinkUrl,
  type UpdateShortLink,
  updateShortLinkSchema,
  type VariantLinks,
  variantLinkKey,
  variantLinkUtm,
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
  notInArray,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import {
  armPinSlots,
  devicePinSlots,
  devicePinsOf,
  linkPinProblem,
  linkVariantResults,
  livePins,
  pinFor,
  settlePins,
  testsById,
  testsOnPages,
} from "./pins.js";
import {
  type ClickKind,
  isExpired,
  type ResolvedLink,
  storedPin,
  storedTargetPins,
  storedTargets,
  storedUtm,
} from "./redirect.js";
import {
  conversionsByLink,
  countsByLink,
  dayMs,
  linkStats,
  linksReport,
  rotationResults,
} from "./stats.js";
import {
  pinnedByLink,
  type VariantLinkTest,
  variantLinkTest,
} from "./variant-links.js";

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
  /** The rotating arm it went to, if it was rotating. */
  arm?: string | null;
};

export type LinksOptions = {
  origin: string;
  logger?: Pick<Logger, "warn">;
  /** The live short domain (part C); without one, links are /go/ on the site. */
  shortHost?: () => Promise<string | null>;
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

/** A pin as the link's columns keep it. */
const pinColumns = (pin: LinkPin | null) => ({
  pinExperimentId: pin?.experimentId ?? null,
  pinVariantKey: pin?.variantKey ?? null,
});
const pinOf = (row: Pick<Row, "pinExperimentId" | "pinVariantKey">) =>
  storedPin(row.pinExperimentId, row.pinVariantKey);

const designOf = (value: unknown): QrDesign => {
  const parsed = qrDesignSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : qrDesignSchema.parse({});
};

const previewOf = (value: unknown): LinkPreview =>
  linkPreviewSchema.safeParse(value ?? {}).data ?? emptyLinkPreview;

/** A stored rotation, read leniently: one that no longer parses is off. */
const rotationOf = (value: unknown): LinkRotation => {
  const parsed = linkRotationSchema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const off = linkRotationSchema.safeParse({
    ...(value as object),
    on: false,
  });
  return off.success ? off.data : defaultLinkRotation;
};

/** How many slots the devices take in a list of pins to settle. */
const deviceSlots = linkDevices.length;

/** A rotation with its arms' settled pins. */
const withArmPins = (rotation: LinkRotation, pins: (LinkPin | null)[]) => ({
  ...rotation,
  arms: rotation.arms.map((arm, index) => ({
    ...arm,
    pin: pins[index] ?? null,
  })),
});

const isSubjectKind = (value: string | null): value is LinkSubjectKind =>
  (linkSubjectKinds as readonly string[]).includes(value ?? "");

/** A shared thing as the database has it: its title and where it lives. */
type SubjectRow = {
  kind: LinkSubjectKind;
  id: string;
  title: string;
  slug: string;
  /** "page" for a product with a page of its own. */
  path_kind: LinkSubjectKind;
};

const textArray = (values: string[]) =>
  values.length
    ? sql`array[${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )}]::text[]`
    : sql`array[]::text[]`;

/**
 * The things with these ids, by kind, in one statement: pages, posts (not
 * campaigns), products (a product with a page of its own is that page),
 * courses and events with an address (a space's event has none).
 */
function subjectsSql(ids: Record<LinkSubjectKind, string[]>): SQL {
  return sql`
    select 'page' as kind, p.id, p.title, p.slug, 'page' as path_kind
      from pages p where p.id = any(${textArray(ids.page)})
    union all
    select 'post', n.id, n.title, n.slug, 'post'
      from newsletter_posts n
      where n.id = any(${textArray(ids.post)}) and n.kind = 'post'
    union all
    select 'product', sp.id, sp.title, coalesce(pg.slug, sp.slug),
      case when pg.slug is null then 'product' else 'page' end
      from store_products sp left join pages pg on pg.id = sp.page_id
      where sp.id = any(${textArray(ids.product)})
    union all
    select 'course', c.id, c.title, c.slug, 'course'
      from courses c where c.id = any(${textArray(ids.course)})
    union all
    select 'event', e.id, e.title, e.slug, 'event'
      from community_events e
      where e.id = any(${textArray(ids.event)}) and e.slug is not null`;
}

const subjectPathOf = (row: Pick<SubjectRow, "path_kind" | "slug">) =>
  linkSubjectPath(row.path_kind, row.slug);

/* Affiliates' links (part C2) ------------------------------------------ */

/** A row of short_links (as `l`) that is one of an affiliate's links. */
export const affiliateRow = sql.raw(
  `coalesce(l.subject_kind, '') in (${affiliateLinkKinds.map((kind) => `'${kind}'`).join(", ")})`,
);

/**
 * Whether the affiliate link a row (as `l`) stands for works now, as /r/
 * resolves it: an approved affiliate's code (their main link), or a link
 * of theirs not deleted. Without `sample`, the demo seed's affiliate isn't
 * one: its link counts nothing (PRD 85).
 */
function liveAffiliateLink({ sample }: { sample: boolean }) {
  const real = sample
    ? sql``
    : sql`and not starts_with(a.id, ${sampleDataPrefix})`;
  return sql`(
    (l.subject_kind = 'affiliate' and exists (
      select 1 from affiliates a
      where a.id = l.subject_id and a.status = 'approved' and a.code = l.key
        ${real}))
    or (l.subject_kind = 'affiliate_link' and exists (
      select 1 from affiliate_links al join affiliates a on a.id = al.affiliate_id
      where al.id = l.subject_id and al.key = l.key and al.deleted_at is null
        and a.status = 'approved' and a.code is not null ${real})))`;
}

/** A link's address on the site: /r/ for an affiliate's, else /go/. */
const prefixOf = (row: Pick<Row, "subjectKind">) =>
  isAffiliateLinkKind(row.subjectKind) ? affiliateLinkPrefix : goPrefix;

const readOnlyAffiliateLink = () =>
  conflict(
    "An affiliate's link changes in Admin → Affiliates. Here it's read-only.",
  );

export function createLinks(db: Database, options: LinksOptions) {
  const { origin, logger } = options;
  let shortHost = options.shortHost;
  /** The short domain links show and encode now, if one is live. */
  const shortHostNow = async () =>
    (await shortHost?.().catch(() => null)) ?? null;
  let sources: SeoSource[] = [];
  let redirects: (path: string) => Promise<boolean> = async () => false;
  let entryCache: {
    at: number;
    entries: Promise<Map<string, SeoEntry>>;
  } | null = null;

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
      pin: pinOf(row),
      targetPins: storedTargetPins(row.targetPins),
    };
  }

  function shape(
    row: Row,
    extra: {
      swaps: number;
      recent: ShortLink["recent"];
      follows?: LinkFollows | null;
      pinProblem?: ShortLink["pinProblem"];
      affiliate?: LinkAffiliate | null;
    },
    now: Date,
    short: string | null,
  ): ShortLink {
    const resolved = resolvedOf(row);
    const prefix = prefixOf(row);
    return {
      id: row.id,
      key: row.key,
      url: shortLinkUrl(origin, row.key, short, prefix),
      qrUrl: qrContent(origin, row.key, short, prefix),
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
      preview: previewOf(row.preview),
      targets: storedTargets(row.targets),
      rotation: rotationOf(row.rotation),
      pin: resolved.pin ?? null,
      targetPins: resolved.targetPins ?? {},
      pinProblem: extra.pinProblem ?? null,
      follows: extra.follows ?? null,
      importedFrom: row.importedFrom,
      affiliate: isAffiliateLinkKind(row.subjectKind)
        ? (extra.affiliate ?? null)
        : null,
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

  /** A link an admin can change here: not an affiliate's (part C2). */
  async function editable(id: string) {
    const row = await find(id);
    if (isAffiliateLinkKind(row.subjectKind)) throw readOnlyAffiliateLink();
    return row;
  }

  /** Whose affiliates' links these are, by link id (part C2). */
  async function affiliatesOf(rows: Pick<Row, "id" | "subjectKind">[]) {
    const ids = rows
      .filter((row) => isAffiliateLinkKind(row.subjectKind))
      .map((row) => row.id);
    if (ids.length === 0) return new Map<string, LinkAffiliate>();
    const result = await db.execute<{
      link_id: string;
      id: string | null;
      name: string | null;
      main: boolean;
    }>(sql`
      select l.id as link_id, a.id, u.name, l.subject_kind = 'affiliate' as main
      from short_links l
      left join affiliate_links al
        on l.subject_kind = 'affiliate_link' and al.id = l.subject_id
      left join affiliates a on a.id = case
        when l.subject_kind = 'affiliate' then l.subject_id
        else al.affiliate_id end
      left join "user" u on u.id = a.user_id
      where l.id = any(${textArray(ids)})`);
    return new Map(
      result.rows.map((row) => [
        row.link_id,
        {
          // An affiliate since removed is nobody's: no viewer sees it.
          id: row.id ?? "",
          name: row.name ?? (row.id ? "Deleted account" : "Removed affiliate"),
          main: Boolean(row.main),
        },
      ]),
    );
  }

  /**
   * Affiliates' links kept in step with the affiliates' tables (part C2):
   * one here for each that works (with its key, where /r/ sends it, and the
   * day it was made or its affiliate approved), archived once it stops
   * working (the affiliate isn't approved any more, or deleted it) and
   * back when it works again. Safe to run any time, and from two servers
   * at once.
   */
  async function syncAffiliates(now = new Date()) {
    const at = now.toISOString();
    await db.execute(sql`
      update short_links l set archived_at = ${at}::timestamptz
      where l.archived_at is null and ${affiliateRow}
        and not ${liveAffiliateLink({ sample: true })}`);
    await db.execute(sql`
      update short_links l set archived_at = null
      where l.archived_at is not null and ${affiliateRow}
        and ${liveAffiliateLink({ sample: true })}
        and not exists (
          select 1 from short_links o
          where o.subject_kind = l.subject_kind and o.subject_id = l.subject_id
            and o.archived_at is null)`);
    await db.execute(sql`
      insert into short_links
        (id, key, destination, subject_kind, subject_id, created_at, updated_at)
      select gen_random_uuid()::text, a.code, g.landing_path, 'affiliate', a.id,
          coalesce(a.decided_at, a.applied_at), ${at}::timestamptz
        from affiliates a join affiliate_groups g on g.id = a.group_id
        where a.status = 'approved' and a.code is not null
          and not exists (
            select 1 from short_links o
            where o.subject_kind = 'affiliate' and o.subject_id = a.id
              and o.key = a.code)
      union all
      select gen_random_uuid()::text, al.key, al.destination, 'affiliate_link',
          al.id, al.created_at, ${at}::timestamptz
        from affiliate_links al join affiliates a on a.id = al.affiliate_id
        where al.deleted_at is null and a.status = 'approved'
          and a.code is not null
          and not exists (
            select 1 from short_links o
            where o.subject_kind = 'affiliate_link' and o.subject_id = al.id)
      on conflict do nothing`);
    await db.execute(sql`
      update short_links l set destination = t.destination
      from (
        select 'affiliate' as kind, a.id, g.landing_path as destination
          from affiliates a join affiliate_groups g on g.id = a.group_id
        union all
        select 'affiliate_link', al.id, al.destination from affiliate_links al
      ) t
      where l.subject_kind = t.kind and l.subject_id = t.id
        and l.destination <> t.destination`);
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

  /** The things these links follow, by "kind:id". */
  async function subjectsOf(
    pairs: { kind: string | null; id: string | null }[],
  ) {
    const ids = Object.fromEntries(
      linkSubjectKinds.map((kind) => [kind, [] as string[]]),
    ) as Record<LinkSubjectKind, string[]>;
    for (const pair of pairs)
      if (isSubjectKind(pair.kind) && pair.id) ids[pair.kind].push(pair.id);
    if (Object.values(ids).every((list) => list.length === 0))
      return new Map<string, SubjectRow>();
    const result = await db.execute<SubjectRow>(subjectsSql(ids));
    return new Map(result.rows.map((row) => [`${row.kind}:${row.id}`, row]));
  }

  /** What a link follows, named, or null for a link made by hand. */
  const followsOf = (row: Row, subjects: Map<string, SubjectRow>) => {
    if (!isSubjectKind(row.subjectKind) || !row.subjectId) return null;
    const found = subjects.get(`${row.subjectKind}:${row.subjectId}`);
    return {
      kind: row.subjectKind,
      id: row.subjectId,
      title:
        found?.title ?? `A ${linkSubjectLabels[row.subjectKind]} since removed`,
      path: found ? subjectPathOf(found) : null,
    };
  };

  /** One thing, if it exists and has an address people can open. */
  async function subjectOf(subject: LinkSubject) {
    const ids = Object.fromEntries(
      linkSubjectKinds.map((kind) => [
        kind,
        kind === subject.kind ? [subject.id] : [],
      ]),
    ) as Record<LinkSubjectKind, string[]>;
    const result = await db.execute<SubjectRow>(subjectsSql(ids));
    return result.rows[0] ?? null;
  }

  /**
   * Whether a link that follows a thing still does once it goes to
   * `destination`: only while that's the thing's address.
   */
  async function stillFollows(row: Row, destination: string) {
    if (!isSubjectKind(row.subjectKind) || !row.subjectId) return true;
    const found = await subjectOf({ kind: row.subjectKind, id: row.subjectId });
    return found !== null && subjectPathOf(found) === destination;
  }
  const unfollowed = { subjectKind: null, subjectId: null } as const;

  /** A thing the Share button can make a link for, named; refused if not. */
  async function shareable(subject: LinkSubject): Promise<LinkFollows> {
    const found = await subjectOf(subject);
    const noun = linkSubjectLabels[subject.kind];
    if (!found)
      throw new HTTPException(404, {
        message:
          subject.kind === "event"
            ? "That event has no public address: a space's event is shared in its space."
            : `That ${noun} doesn't exist`,
      });
    if (
      subject.kind === "page" &&
      (isPartSlug(found.slug) ||
        isOverlaySlug(found.slug) ||
        isModePageSlug(found.slug))
    )
      throw unprocessable(
        "This page has no address of its own, so it has nothing to share.",
      );
    return {
      kind: subject.kind,
      id: subject.id,
      title: found.title,
      path: subjectPathOf(found),
    };
  }

  /** Every pin a visit to this link can reach now. */
  const livePinsOf = (
    row: Pick<
      Row,
      | "destination"
      | "pinExperimentId"
      | "pinVariantKey"
      | "targets"
      | "targetPins"
      | "rotation"
    >,
  ) =>
    livePins({
      destination: row.destination,
      pin: pinOf(row),
      targets: storedTargets(row.targets),
      targetPins: storedTargetPins(row.targetPins),
      rotation: rotationOf(row.rotation),
    });

  async function recentOf(
    rows: Row[],
    now: Date,
    /** Affiliates' links' owners, when the caller has them already. */
    known?: Map<string, LinkAffiliate>,
  ) {
    const since = new Date(now.getTime() - 29 * dayMs);
    const ids = rows.map((row) => row.id);
    const pins = new Map(rows.map((row) => [row.id, livePinsOf(row)]));
    const [counts, converted, waiting, subjects, tests, owners] =
      await Promise.all([
        countsByLink(db, since, ids),
        conversionsByLink(db, since, ids),
        waitingSwaps(ids),
        subjectsOf(
          rows.map((row) => ({ kind: row.subjectKind, id: row.subjectId })),
        ),
        testsById(
          db,
          [...pins.values()].flat().map((pin) => pin.experimentId),
        ),
        known ?? affiliatesOf(rows),
      ]);
    return (row: Row) => ({
      affiliate: owners.get(row.id) ?? null,
      follows: followsOf(row, subjects),
      pinProblem:
        linkPinProblem(pins.get(row.id) ?? [], tests)?.problem ?? null,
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
    source: (typeof schema.shortLinkChanges.$inferInsert)["source"],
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

  /**
   * Sends the link somewhere new, kept in its history. A link that follows
   * a thing stops following it unless `to` is the thing's address, and its
   * pin goes unless `to` opens the same page (or `extra` sets one).
   */
  async function moveTo(
    row: Row,
    to: string,
    source: "restore" | "schedule" | "winner",
    by: string | null,
    at = new Date(),
    extra: Partial<typeof links.$inferInsert> = {},
  ) {
    const follows = await stillFollows(row, to);
    await db
      .update(links)
      .set({
        destination: to,
        ...unchecked,
        ...(follows ? {} : unfollowed),
        ...(samePage(row.destination, to) ? {} : pinColumns(null)),
        ...extra,
      })
      .where(eq(links.id, row.id));
    await recordChange(row.id, row.destination, to, source, by, at);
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
          pinExperimentId: swaps.pinExperimentId,
          pinVariantKey: swaps.pinVariantKey,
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
      link: shape(row, extra(row), now, await shortHostNow()),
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
        pin: pinOf(entry),
        createdAt: entry.createdAt.toISOString(),
        by: actor(entry),
      })),
    };
  }

  async function createLink(
    input: CreateShortLink,
    by: string | null,
    subject: LinkSubject | null = null,
  ): Promise<LinkDetail> {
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
    const [pin, ...rest] = await settlePins(db, [
      { destination: parsed.destination, pin: parsed.pin },
      ...devicePinSlots(parsed.targets, parsed.targetPins, null),
      ...armPinSlots(parsed.rotation, null),
    ]);
    const devices = rest.slice(0, deviceSlots);
    const arms = rest.slice(deviceSlots);
    const id = randomUUID();
    try {
      await db.insert(links).values({
        id,
        key,
        title: parsed.title,
        destination: parsed.destination,
        ...pinColumns(pin ?? null),
        targetPins: devicePinsOf(devices),
        utm: parsed.utm,
        tags: parsed.tags,
        expiresAt: parsed.expiresAt ? new Date(parsed.expiresAt) : null,
        maxClicks: parsed.maxClicks,
        fallback: parsed.fallback,
        qr: parsed.qr,
        preview: parsed.preview,
        targets: parsed.targets,
        rotation: withArmPins(parsed.rotation, arms),
        rotationStartedAt: parsed.rotation.on ? new Date() : null,
        subjectKind: subject?.kind ?? null,
        subjectId: subject?.id ?? null,
        createdBy: by,
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict(keyTakenMessage);
      throw error;
    }
    await recordChange(id, null, parsed.destination, "created", by);
    return detail(id);
  }

  /**
   * The Share button: the live link that follows this thing, if there is
   * one. Read-only, for viewers.
   */
  async function shareFor(
    subject: LinkSubject,
    now = new Date(),
  ): Promise<ShareLink> {
    const found = await shareable(subject);
    const [row] = await db
      .select()
      .from(links)
      .where(
        and(
          eq(links.subjectKind, subject.kind),
          eq(links.subjectId, subject.id),
          isNull(links.archivedAt),
        ),
      )
      .limit(1);
    return {
      subject: found,
      link: row
        ? shape(
            row,
            (await recentOf([row], now))(row),
            now,
            await shortHostNow(),
          )
        : null,
    };
  }

  /**
   * Makes a link under `preferred` when that key is free, else under a
   * random one. False when a click at the same moment got there first.
   */
  async function createPreferring(
    preferred: string,
    input: Omit<CreateShortLink, "key">,
    by: string | null,
    subject?: LinkSubject,
  ) {
    const key = preferred && !(await keyTaken(preferred)) ? preferred : "";
    try {
      await createLink({ ...input, key }, by, subject);
      return true;
    } catch (error) {
      if (error instanceof HTTPException && error.status === 409) return false;
      throw error;
    }
  }

  /**
   * Links for each variant (PRD 149 part B): each variant's link, by its
   * key, the oldest live one to the test's page that pins it. Only a link
   * that sends everyone there counts: one that rotates or sends some
   * devices elsewhere isn't a variant's flyer.
   */
  async function variantLinkRows(test: VariantLinkTest) {
    const rows = await db
      .select()
      .from(links)
      .where(and(eq(links.pinExperimentId, test.id), isNull(links.archivedAt)))
      .orderBy(asc(links.createdAt), asc(links.id));
    const byKey = new Map<string, Row>();
    for (const row of rows)
      if (
        row.pinVariantKey &&
        !byKey.has(row.pinVariantKey) &&
        linkPageSlug(row.destination) === test.pageSlug &&
        !rotationOf(row.rotation).on &&
        Object.keys(row.targets).length === 0
      )
        byKey.set(row.pinVariantKey, row);
    return byKey;
  }

  /** Each variant's link, its numbers, and what the people it sent did. */
  async function variantLinksOf(
    test: VariantLinkTest,
    now: Date,
  ): Promise<VariantLinks> {
    const byKey = await variantLinkRows(test);
    const chosen = [...byKey.values()];
    const [extra, numbers, short] = await Promise.all([
      recentOf(chosen, now),
      pinnedByLink(
        db,
        test.id,
        chosen.map((row) => row.id),
      ),
      shortHostNow(),
    ]);
    return {
      experimentId: test.id,
      destination: test.path,
      problem: test.problem,
      variants: test.variants.map((variant) => {
        const row = byKey.get(variant.key);
        const sent = row ? numbers.get(`${row.id}:${variant.id}`) : undefined;
        return {
          variantId: variant.id,
          key: variant.key,
          name: variant.name,
          link: row ? shape(row, extra(row), now, short) : null,
          visitors: sent?.visitors ?? 0,
          conversions: sent?.conversions ?? 0,
        };
      }),
    };
  }

  /**
   * Makes a link for each variant that has none: the page's slug and the
   * variant's letter as the key when that's free, the page and variant as
   * its name, and the page's campaign tag with the variant as content.
   */
  async function makeVariantLinks(
    experimentId: string,
    by: string | null,
    now = new Date(),
  ) {
    const test = await variantLinkTest(db, experimentId);
    if (test.problem) throw unprocessable(test.problem);
    const existing = await variantLinkRows(test);
    let made = 0;
    for (const variant of test.variants) {
      if (existing.has(variant.key)) continue;
      const fresh = await createPreferring(
        variantLinkKey(test.pageSlug, variant.key),
        {
          title: `${test.pageTitle || test.name} · ${variant.name}`.slice(
            0,
            linkLimits.title,
          ),
          destination: test.path,
          utm: variantLinkUtm(test.pageSlug, variant.key),
          pin: { experimentId: test.id, variantKey: variant.key },
        },
        by,
      );
      if (fresh) made += 1;
    }
    return { ...(await variantLinksOf(test, now)), made };
  }

  /** How each destination of a rotating link is doing. */
  async function rotationFor(
    id: string,
    random?: () => number,
  ): Promise<RotationResults> {
    const row = await find(id);
    const rotation = rotationOf(row.rotation);
    return rotationResults(
      db,
      {
        linkId: row.id,
        on: rotation.on,
        allocation: rotation.allocation,
        reward: rotation.reward,
        goal: rotation.goal,
        startedAt: row.rotationStartedAt,
        arms: rotationArms(rotation, row.destination),
      },
      random,
    );
  }

  /**
   * Everyone to one arm of a rotation: the link goes there, kept in its
   * history as the winner, and stops rotating. Only while it rotates
   * (a second server's pick finds it stopped).
   */
  async function pickWinner(
    id: string,
    arm: string,
    by: string | null,
  ): Promise<LinkDetail> {
    const row = await editable(id);
    const rotation = rotationOf(row.rotation);
    const chosen = rotationArms(rotation, row.destination, pinOf(row)).find(
      (each) => each.key === arm,
    );
    if (!rotation.on || !chosen)
      throw unprocessable("That destination isn't part of a rotation now.");
    // The winner's variant, if it pinned one, is the link's from now on.
    const stopped = {
      rotation: { ...rotation, on: false },
      rotationShares: null,
      ...pinColumns(chosen.pin),
    };
    if (chosen.destination === row.destination)
      await db.update(links).set(stopped).where(eq(links.id, id));
    else
      await moveTo(row, chosen.destination, "winner", by, new Date(), stopped);
    return detail(id);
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
    /** Links show and encode the live short domain (part C) from now on. */
    usesShortDomain(live: () => Promise<string | null>) {
      shortHost = live;
    },
    keyTaken,

    /** A link's id from its id or its key (as agents name one), or a 404. */
    async idOf(ref: string) {
      const [row] = await db
        .select({ id: links.id })
        .from(links)
        .where(or(eq(links.id, ref), eq(links.key, ref.trim().toLowerCase())))
        .limit(1);
      if (!row) throw notFound();
      return row.id;
    },

    /**
     * One indexed lookup, for the redirect: the link and, when it follows a
     * thing, that thing's address now.
     */
    async resolve(key: string): Promise<ResolvedLink | null> {
      const result = await db.execute<{
        id: string;
        key: string;
        destination: string;
        utm: unknown;
        expires_at: string | Date | null;
        max_clicks: number | null;
        fallback: string | null;
        total: number;
        targets: unknown;
        rotation: unknown;
        rotation_shares: Record<string, number> | null;
        preview: unknown;
        pin_experiment_id: string | null;
        pin_variant_key: string | null;
        target_pins: unknown;
        path_kind: LinkSubjectKind | null;
        slug: string | null;
      }>(sql`
        select l.id, l.key, l.destination, l.utm, l.expires_at, l.max_clicks,
          l.fallback, l.total, l.targets, l.rotation, l.rotation_shares,
          l.preview, l.pin_experiment_id, l.pin_variant_key, l.target_pins,
          s.path_kind, s.slug
        from short_links l
        left join lateral (
          select 'page' as path_kind, p.slug from pages p
            where l.subject_kind = 'page' and p.id = l.subject_id
          union all
          select 'post', n.slug from newsletter_posts n
            where l.subject_kind = 'post' and n.id = l.subject_id
          union all
          select case when pg.slug is null then 'product' else 'page' end,
              coalesce(pg.slug, sp.slug)
            from store_products sp left join pages pg on pg.id = sp.page_id
            where l.subject_kind = 'product' and sp.id = l.subject_id
          union all
          select 'course', c.slug from courses c
            where l.subject_kind = 'course' and c.id = l.subject_id
          union all
          select 'event', e.slug from community_events e
            where l.subject_kind = 'event' and e.id = l.subject_id
              and e.slug is not null
          limit 1
        ) s on true
        where l.key = ${key.toLowerCase()}
          -- An affiliate's link answers at /r/ alone (part C2).
          and not ${affiliateRow}
        limit 1`);
      const row = result.rows[0];
      if (!row) return null;
      const followed =
        row.path_kind && row.slug
          ? linkSubjectPath(row.path_kind, row.slug)
          : null;
      const moved = followed !== null && followed !== row.destination;
      const rotation = rotationOf(row.rotation);
      return {
        id: row.id,
        key: row.key,
        destination: moved ? followed : row.destination,
        utm: storedUtm(row.utm),
        expiresAt: row.expires_at ? new Date(row.expires_at) : null,
        maxClicks: row.max_clicks,
        fallback: row.fallback,
        total: Number(row.total),
        targets: storedTargets(row.targets),
        rotation: rotation.on ? rotation : null,
        shares: row.rotation_shares,
        preview: previewOf(row.preview),
        movedFrom: moved ? row.destination : null,
        pin: storedPin(row.pin_experiment_id, row.pin_variant_key),
        targetPins: storedTargetPins(row.target_pins),
      };
    },

    /**
     * The thing a link follows moved: the link goes to its new address,
     * kept in its history, unless it was changed meanwhile.
     */
    async follow(id: string, from: string, to: string) {
      const moved = await db
        .update(links)
        .set({ destination: to, ...unchecked })
        .where(and(eq(links.id, id), eq(links.destination, from)))
        .returning({ id: links.id });
      if (moved.length > 0) await recordChange(id, from, to, "follow", null);
    },

    /** The site's entry for a path, for a share card's defaults. */
    async siteEntry(path: string): Promise<SeoEntry | null> {
      const now = Date.now();
      if (!entryCache || entryCache.at < now - 60_000)
        entryCache = {
          at: now,
          entries: Promise.all(
            sources.map((source) => source.entries().catch(() => [])),
          ).then((lists) => {
            const byPath = new Map<string, SeoEntry>();
            for (const entry of lists.flat())
              if (!byPath.has(entry.path)) byPath.set(entry.path, entry);
            return byPath;
          }),
        };
      const bare = new URL(path, "https://site.invalid").pathname;
      return (await entryCache.entries).get(bare) ?? null;
    },

    /** What a link's QR code is drawn from, without its history or numbers. */
    async design(id: string) {
      const [row] = await db
        .select({
          key: links.key,
          title: links.title,
          qr: links.qr,
          subjectKind: links.subjectKind,
        })
        .from(links)
        .where(eq(links.id, id));
      if (!row) throw notFound();
      return {
        key: row.key,
        title: row.title,
        qr: designOf(row.qr),
        /** /go/, or /r/ for an affiliate's link (part C2). */
        prefix: prefixOf(row),
      };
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
            user_id, arm, first)
          values (${randomUUID()}, ${linkId}, ${visit.at}, ${visit.kind},
            ${visit.referrer}, ${visit.country}, ${visit.device},
            ${visit.system}, ${visit.browser}, ${visit.visitorId},
            ${visit.visitorKey}, ${visit.userId}, ${visit.arm ?? null},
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

    /**
     * The links, newest first, filtered by words (an affiliate's name
     * too), a tag, archived and kind. Affiliates' links are brought in step
     * first (part C2); `shows` leaves out those of affiliates the caller
     * may not see (a read-only account sees the demo seed's alone).
     */
    async list(
      filter: {
        q?: string;
        tag?: string;
        archived?: boolean;
        kind?: ShortLinkKind;
      } = {},
      now = new Date(),
      shows?: (affiliateId: string) => boolean,
    ): Promise<ShortLinkList> {
      await syncAffiliates(now).catch((error) =>
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Affiliates' links weren't brought in step",
        ),
      );
      const all = await db.select().from(links).orderBy(desc(links.createdAt));
      const owners = await affiliatesOf(all);
      const rows = shows
        ? all.filter((row) => {
            const owner = owners.get(row.id);
            return !owner || shows(owner.id);
          })
        : all;
      const ofKind = filter.kind
        ? rows.filter(
            (row) =>
              isAffiliateLinkKind(row.subjectKind) ===
              (filter.kind === "affiliates"),
          )
        : rows;
      const archivedAsAsked = (row: Row) =>
        Boolean(row.archivedAt) === Boolean(filter.archived);
      const counts = {
        live: ofKind.filter((row) => !row.archivedAt).length,
        archived: ofKind.filter((row) => row.archivedAt).length,
        affiliates: rows.filter(
          (row) => owners.has(row.id) && archivedAsAsked(row),
        ).length,
      };
      const tags = [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) =>
        a.localeCompare(b),
      );
      const q = filter.q?.trim().toLowerCase() ?? "";
      const tag = filter.tag?.toLowerCase() ?? "";
      const shown = ofKind.filter(
        (row) =>
          archivedAsAsked(row) &&
          (!tag || row.tags.some((each) => each.toLowerCase() === tag)) &&
          (!q ||
            row.key.includes(q) ||
            row.title.toLowerCase().includes(q) ||
            row.destination.toLowerCase().includes(q) ||
            Boolean(owners.get(row.id)?.name.toLowerCase().includes(q))),
      );
      const [extra, short] = await Promise.all([
        recentOf(shown, now, owners),
        shortHostNow(),
      ]);
      return {
        links: shown.map((row) => shape(row, extra(row), now, short)),
        tags,
        counts,
        shortDomain: short,
      };
    },

    syncAffiliates,

    /** Whose affiliate's link this is (part C2); null for the site's own. */
    async affiliateOf(id: string) {
      const [row] = await db
        .select({ id: links.id, subjectKind: links.subjectKind })
        .from(links)
        .where(eq(links.id, id));
      return row ? ((await affiliatesOf([row])).get(row.id) ?? null) : null;
    },

    /**
     * /r/<key>'s link here (part C2), when the key is an affiliate's link
     * that works (not the demo seed's affiliate, whose link counts
     * nothing): its id, or null with `live` when the sync hasn't made it.
     */
    async affiliateTarget(key: string) {
      const result = await db.execute<{ id: string | null; live: boolean }>(
        sql`
        select
          (select l.id from short_links l
            where l.key = ${key} and l.archived_at is null and ${affiliateRow}
              and ${liveAffiliateLink({ sample: false })}
            limit 1) as id,
          (exists (
            select 1 from affiliate_links al
              join affiliates a on a.id = al.affiliate_id
            where al.key = ${key} and al.deleted_at is null
              and a.status = 'approved' and a.code is not null
              and not starts_with(a.id, ${sampleDataPrefix}))
          or exists (
            select 1 from affiliates a
            where a.code = ${key} and a.status = 'approved'
              and not starts_with(a.id, ${sampleDataPrefix}))) as live`,
      );
      const row = result.rows[0];
      return { linkId: row?.id ?? null, live: Boolean(row?.live) };
    },

    detail,
    create: createLink,
    shareFor,
    /** Each variant's link, read-only (PRD 149 part B). */
    async variantLinks(experimentId: string, now = new Date()) {
      return variantLinksOf(await variantLinkTest(db, experimentId), now);
    },
    makeVariantLinks,
    rotation: rotationFor,
    pickWinner,

    /**
     * A change. A new destination is kept in the history; the key changes
     * only while nothing has used the link, so no printed code breaks.
     */
    async update(id: string, input: UpdateShortLink, by: string | null) {
      const patch = updateShortLinkSchema.parse(input);
      const row = await editable(id);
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
      if (patch.preview !== undefined) set.preview = patch.preview;
      if (patch.targets !== undefined) set.targets = patch.targets;
      // Pins: a new one is checked against its destination's page; one
      // kept from before goes once its destination opens another page.
      // Untouched unless the change is to a destination or a pin.
      const storedRotation = rotationOf(row.rotation);
      if (
        patch.destination !== undefined ||
        patch.pin !== undefined ||
        patch.targets !== undefined ||
        patch.targetPins !== undefined ||
        patch.rotation !== undefined
      ) {
        const storedTargetsNow = storedTargets(row.targets);
        const storedPinsNow = storedTargetPins(row.targetPins);
        const [pin, ...rest] = await settlePins(db, [
          {
            destination: patch.destination ?? row.destination,
            pin: patch.pin !== undefined ? patch.pin : pinOf(row),
            stored: { destination: row.destination, pin: pinOf(row) },
          },
          ...devicePinSlots(
            patch.targets ?? storedTargetsNow,
            patch.targetPins ?? storedPinsNow,
            { targets: storedTargetsNow, pins: storedPinsNow },
          ),
          ...armPinSlots(patch.rotation ?? storedRotation, storedRotation),
        ]);
        Object.assign(set, pinColumns(pin ?? null));
        set.targetPins = devicePinsOf(rest.slice(0, deviceSlots));
        if (patch.rotation !== undefined)
          set.rotation = withArmPins(patch.rotation, rest.slice(deviceSlots));
      }
      if (patch.rotation !== undefined) {
        // A bandit works its shares out again from the new arms.
        set.rotationShares = null;
        if (patch.rotation.on && !storedRotation.on)
          set.rotationStartedAt = new Date();
      }
      if (patch.archived !== undefined)
        set.archivedAt = patch.archived ? (row.archivedAt ?? new Date()) : null;
      const moved =
        patch.destination !== undefined &&
        patch.destination !== row.destination;
      // A new destination is checked again by the next health check, and
      // a shared link sent elsewhere stops following its thing.
      if (moved) {
        Object.assign(set, unchecked);
        if (patch.destination && !(await stillFollows(row, patch.destination)))
          Object.assign(set, unfollowed);
      }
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
      const row = await editable(id);
      const [change] = await db
        .select()
        .from(changes)
        .where(and(eq(changes.id, changeId), eq(changes.linkId, id)));
      if (!change) throw notFound();
      if (change.toDestination !== row.destination)
        await moveTo(row, change.toDestination, "restore", by);
      return detail(id);
    },

    async addSwap(
      id: string,
      input: { at: string; destination: string; pin?: LinkPin | null },
      by: string | null,
      now = new Date(),
    ) {
      await editable(id);
      const [pin = null] = await settlePins(db, [
        { destination: input.destination, pin: input.pin ?? null },
      ]);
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
        ...pinColumns(pin),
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
          .select()
          .from(links)
          .where(eq(links.id, swap.linkId));
        if (!row) continue;
        // The swap's variant (or none) is the link's from now on.
        const pin = pinColumns(pinOf(swap));
        if (row.destination === swap.toDestination)
          await db.update(links).set(pin).where(eq(links.id, row.id));
        else
          await moveTo(
            row,
            swap.toDestination,
            "schedule",
            swap.createdBy,
            swap.at,
            pin,
          );
      }
      return due.length;
    },

    /**
     * The Share button for an admin: the thing's link, made if it has none,
     * with its slug as the key when that's free, its title as the name and
     * its slug as the campaign tag.
     */
    async share(subject: LinkSubject, by: string | null, now = new Date()) {
      const existing = await shareFor(subject, now);
      if (existing.link) return { ...existing, made: false };
      const row = (await subjectOf(subject)) as SubjectRow;
      // Two clicks at once: the other made it, and it's found below.
      await createPreferring(
        shareKey(row.slug),
        {
          title: row.title.slice(0, linkLimits.title),
          destination: subjectPathOf(row),
          utm: shareUtm(row.slug),
        },
        by,
        subject,
      );
      const made = await shareFor(subject, now);
      if (!made.link) throw conflict("Couldn't make the link. Try again.");
      return { ...made, made: true };
    },

    /**
     * The minute tick's rotations (every ten minutes): a bandit's shares
     * worked out again from its results, and the winner taking everyone
     * where the link asks for that.
     */
    async updateRotations(random?: () => number) {
      const rows = await db
        .select({ id: links.id, rotation: links.rotation })
        .from(links)
        .where(
          and(
            isNull(links.archivedAt),
            sql`(${links.rotation}->>'on')::boolean is true`,
          ),
        );
      let picked = 0;
      for (const row of rows) {
        const rotation = rotationOf(row.rotation);
        if (!rotation.on) continue;
        const results = await rotationFor(row.id, random);
        if (rotation.autoPick && results.winner) {
          await pickWinner(row.id, results.winner, null).catch(() => undefined);
          picked += 1;
          continue;
        }
        if (rotation.allocation !== "bandit") continue;
        const warm = results.arms.some(
          (arm) => arm.weight > 0 && arm.visitors < results.minVisitors,
        );
        await db
          .update(links)
          .set({
            rotationShares: warm
              ? null
              : Object.fromEntries(
                  results.arms.map((arm) => [arm.key, arm.share]),
                ),
            updatedAt: sql`${links.updatedAt}`,
          })
          .where(eq(links.id, row.id));
      }
      return { rotating: rows.length, picked };
    },

    /** The link's page tests, by variant (PRD 149). */
    async variants(id: string) {
      const row = await find(id);
      const rotation = rotationOf(row.rotation);
      const targets = storedTargets(row.targets);
      return linkVariantResults(db, id, {
        destinations: [
          row.destination,
          ...Object.values(targets),
          ...(rotation.on ? rotation.arms.map((arm) => arm.destination) : []),
        ],
        pins: livePinsOf(row),
      });
    },

    /** The pin an agent names by variant key, on a destination's page. */
    pinFor: (destination: string, variant: string, experimentId?: string) =>
      pinFor(db, destination, variant, experimentId),

    /**
     * Live links with a pin whose test ended or whose variant is gone, for
     * the daily health check: each one's first such pin.
     */
    async stalePins() {
      // Only links that could hold a pin, and only what pins need.
      const rows = (
        await db
          .select({
            id: links.id,
            key: links.key,
            title: links.title,
            destination: links.destination,
            pinExperimentId: links.pinExperimentId,
            pinVariantKey: links.pinVariantKey,
            targets: links.targets,
            targetPins: links.targetPins,
            rotation: links.rotation,
          })
          .from(links)
          .where(
            and(
              isNull(links.archivedAt),
              sql`(${links.pinExperimentId} is not null or ${links.targetPins} <> '{}'::jsonb or ${links.rotation}->>'on' = 'true')`,
            ),
          )
      ).map((row) => ({ row, pins: livePinsOf(row) }));
      const tests = await testsById(
        db,
        rows.flatMap((each) => each.pins.map((pin) => pin.experimentId)),
      );
      return rows.flatMap(({ row, pins }) => {
        const stale = linkPinProblem(pins, tests);
        return stale
          ? [{ id: row.id, key: row.key, title: row.title, ...stale }]
          : [];
      });
    },

    stats(id: string, range: LinkStatRange, now = new Date()) {
      return find(id).then(() => linkStats(db, id, range, now));
    },

    /**
     * Analytics → Links, with affiliates' links named (part C2); `shows`
     * leaves out those of affiliates the caller may not see.
     */
    async report(
      days: number,
      now = new Date(),
      shows?: (affiliateId: string) => boolean,
    ) {
      const report = await linksReport(db, days, now);
      const ids = [
        ...new Set([...report.byClicks, ...report.byRevenue].map((r) => r.id)),
      ];
      const rows = ids.length
        ? await db
            .select({ id: links.id, subjectKind: links.subjectKind })
            .from(links)
            .where(inArray(links.id, ids))
        : [];
      const owners = await affiliatesOf(rows);
      const seen = <T extends { id: string }>(entries: T[]) =>
        entries.flatMap((entry) => {
          const affiliate = owners.get(entry.id) ?? null;
          return affiliate && shows && !shows(affiliate.id)
            ? []
            : [{ ...entry, affiliate }];
        });
      return {
        ...report,
        byClicks: seen(report.byClicks),
        byRevenue: seen(report.byRevenue),
      };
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
        description: string;
        kind: LinkDestinationKind;
      }[] = [];
      for (const { kind, entries } of lists)
        for (const entry of entries) {
          if (seen.has(entry.path) || entry.private) continue;
          seen.add(entry.path);
          destinations.push({
            path: entry.path,
            title: entry.title,
            description: entry.description,
            kind,
          });
        }
      // Each page's tests, for the Variant field.
      const tests = await testsOnPages(
        db,
        destinations.flatMap((each) => linkPageSlug(each.path) ?? []),
      );
      return {
        destinations: destinations.map((each) => ({
          ...each,
          tests: tests.get(linkPageSlug(each.path) ?? "") ?? [],
        })),
      };
    },

    /**
     * Every live link's destination, for the health check. Affiliates'
     * links (part C2) aren't checked: they're fixed in Admin → Affiliates.
     */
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
        .where(
          and(
            isNull(links.archivedAt),
            or(
              isNull(links.subjectKind),
              notInArray(links.subjectKind, [...affiliateLinkKinds]),
            ),
          ),
        );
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
