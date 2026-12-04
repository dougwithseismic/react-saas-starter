/*
 * Product feeds (PRD 103, parts A, C1 and C2): the feeds admins set up, each
 * for one destination (Meta, Google Merchant Center, Pinterest or TikTok),
 * built from the catalogue on a schedule and kept whole in the database, so
 * the platform's fetch only reads a file. The schedule skips a build when
 * nothing it reads has moved; a build that changes nothing writes nothing
 * but the time. With Meta's catalogue id and token set, the one Meta feed
 * marked to push sends its changed rows to the catalogue (items_batch),
 * archives the rows that left, and reads back what Meta made of them. With
 * Google's Merchant API set up, the one Google feed marked to push inserts
 * its changed rows and deletes those that left, a few hundred a run. One
 * replica builds and pushes at a time, under a lease it renews before each
 * feed and each push.
 */
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  type FeedRow as BuiltRow,
  type Feed,
  type FeedCategories,
  type FeedDestination,
  type FeedDetail,
  type FeedFormat,
  type FeedInput,
  type FeedLabel,
  type FeedProduct,
  type FeedProductDetails,
  type FeedProductDetailsInput,
  type FeedProductReport,
  type FeedPushHold,
  type FeedRules,
  type FeedUpdate,
  feedArchiveGuard,
  feedCategoriesInputSchema,
  feedDestinationFormats,
  feedDestinations,
  feedInputSchema,
  feedItemId,
  feedLabelSchema,
  feedLimits,
  feedPath,
  feedProductDetailsSchema,
  feedProductReportSchema,
  feedPushes,
  feedPushHoldSchema,
  feedRulesSchema,
  storeSettingsDefaults,
  unlistedKinds,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  notInArray,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import {
  bestUnits,
  loadBundles,
  startsSubscription,
} from "../store/bundles.js";
import {
  buildFeed,
  type Catalogue,
  type CatalogueCategory,
  type CatalogueProduct,
  feedFiles,
  hashOf,
  inheritedGoogleCategory,
  noDetails,
  rowHashes,
} from "./build.js";
import { destinations } from "./destinations.js";
import {
  type MerchantApi,
  type MerchantConfig,
  productInputOf,
} from "./google.js";
import {
  type CatalogBatchStatus,
  type CatalogRequest,
  type MetaGraph,
  MetaGraphError,
} from "./meta.js";
import { kindOf } from "./queue.js";

const {
  storeFeeds: feeds,
  storeFeedFetches: fetches,
  storeFeedProducts: feedProducts,
  storeFeedCategories: feedCategories,
  storeProducts: products,
  storeVariants: variants,
  storeCategories: categories,
  storeProductCategories: productCategories,
  storeOrders: orders,
  storeOrderItems: orderItems,
  jobRuns,
} = schema;

type FeedRow = typeof feeds.$inferSelect;
/** A feed without its files, report and push record: what lists need. */
type FeedSummary = Omit<FeedRow, "xml" | "csv" | "report" | "pushedRows">;
type PushBatch = FeedRow["pushBatches"][number] & {
  result?: { refused: number; warnings: number; errors: string[] };
};

// What a list, the schedule or a fetch reads: never the built files.
const summary = {
  id: feeds.id,
  name: feeds.name,
  destination: feeds.destination,
  token: feeds.token,
  rules: feeds.rules,
  titleTemplate: feeds.titleTemplate,
  descriptionTemplate: feeds.descriptionTemplate,
  labels: feeds.labels,
  push: feeds.push,
  createdBy: feeds.createdBy,
  updatedBy: feeds.updatedBy,
  createdAt: feeds.createdAt,
  updatedAt: feeds.updatedAt,
  builtAt: feeds.builtAt,
  buildHash: feeds.buildHash,
  rowCount: feeds.rowCount,
  heldCount: feeds.heldCount,
  excludedCount: feeds.excludedCount,
  pushedAt: feeds.pushedAt,
  pushStatus: feeds.pushStatus,
  sourceStamp: feeds.sourceStamp,
  pushFailures: feeds.pushFailures,
  pushRetryAt: feeds.pushRetryAt,
  pushHold: feeds.pushHold,
  pushArchiveOk: feeds.pushArchiveOk,
  pushBatches: feeds.pushBatches,
};

// Unchanged builds still count as fresh for this long; then the time moves.
const refreshMs = 60 * 60 * 1000;
// Rows per items_batch call (Meta takes up to 5,000; fewer is kinder).
const pushChunk = 1000;
// The schedule's lease: held this long without a renewal. A build renews it
// before each feed and each push, so a slow build is never overlapped by
// another replica's, and two replicas never push the same change.
const leaseName = "feeds:build";
const leaseMs = 90_000;
// Minutes before the next push after the platform was busy, one failure
// after another.
const pushBackoffMinutes = [2, 5, 15, 60, 180, 360];
// Google takes one row a call: this many a run, this many at once. The
// rest go on the schedule's next runs, two minutes apart.
const googleRowsPerRun = 300;
const googleAtOnce = 5;
// A batch Meta hasn't finished with in a day is given up on.
const batchMaxAgeMs = 24 * 60 * 60 * 1000;
// A queued build waits this long for another replica's lease, a few times.
const leaseWaitMs = 5_000;
const leaseTries = 6;
// What the push record keeps for a row Meta holds archived: the row's hash
// after "a:", or this for a row that left the feed.
const archivedPrefix = "a:";
const leftMark = `${archivedPrefix}left`;
const active = (mark: string | undefined) =>
  mark !== undefined && !mark.startsWith(archivedPrefix);

const notFound = () => new HTTPException(404, { message: "No such feed" });
const pushesNot = () =>
  new HTTPException(400, {
    message:
      "Only Meta's and Google's feeds send their changes: the others are fetched",
  });
const platformOf = (destination: FeedDestination) =>
  destination === "google" ? "Google" : "Meta";

function parsed<S extends z.ZodType>(
  schema: S,
  value: unknown,
  fallback: z.output<S>,
) {
  const result = schema.safeParse(value);
  return result.success ? result.data : fallback;
}
const destinationOf = (row: Pick<FeedSummary, "destination">) =>
  (feedDestinations as readonly string[]).includes(row.destination)
    ? (row.destination as FeedDestination)
    : "meta";
/** Only Meta's and Google's feeds send changes; the others are only fetched. */
const pushing = (row: FeedSummary) =>
  row.push && feedPushes(destinationOf(row));
const rulesOf = (row: FeedSummary): FeedRules =>
  parsed(feedRulesSchema, row.rules, feedRulesSchema.parse({}));
const labelsOf = (row: FeedSummary): FeedLabel[] =>
  row.labels.map((label) => parsed(feedLabelSchema, label, { source: "none" }));
const reportOf = (report: unknown[]): FeedProductReport[] =>
  report.flatMap((entry) => {
    const one = feedProductReportSchema.safeParse(entry);
    return one.success ? [one.data] : [];
  });
const holdOf = (row: FeedSummary): FeedPushHold | null =>
  row.pushHold
    ? (feedPushHoldSchema.safeParse(row.pushHold).data ?? null)
    : null;
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** 128 random bits as hex: the private part of a feed's address. */
export const newToken = () => randomBytes(16).toString("hex");

function sameToken(given: string, kept: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(kept);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The build lost its lease to another replica: it stops, pushing nothing. */
class LeaseLost extends Error {
  constructor() {
    super("Another replica took over the feeds' build");
    this.name = "LeaseLost";
  }
}
type Lease = { stamp: Date };

type Deps = {
  /** The site's name, the brand a product without one goes out under. */
  siteName: () => Promise<string>;
  /** The site's public origin, for the feed's links. */
  origin: string;
  graph?: MetaGraph | null;
  /** Whether the catalogue id is set (and the token): pushes go. */
  catalog?: boolean;
  /** Google's Merchant API (part C2): a Google feed's pushes go. */
  merchant?: MerchantApi | null;
  merchantConfig?: Pick<MerchantConfig, "feedLabel" | "language">;
  /** Google's variables still unset, by name, for Admin. */
  merchantMissing?: string[];
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
};

export type Feeds = ReturnType<typeof createFeeds>;

export function createFeeds(
  db: Database,
  {
    siteName,
    origin,
    graph = null,
    catalog = false,
    merchant = null,
    merchantConfig = { feedLabel: null, language: "en" },
    merchantMissing = [],
    logger,
    now = () => new Date(),
  }: Deps,
) {
  // Whether each destination's pushes can go.
  const pushOn = { meta: Boolean(catalog && graph), google: Boolean(merchant) };
  const canPush = (destination: FeedDestination) =>
    feedPushes(destination) && pushOn[destination];
  const pushReady = (row: FeedSummary) =>
    pushing(row) && canPush(destinationOf(row));

  async function lastFetches(ids: string[]) {
    if (!ids.length) return new Map<string, Date>();
    const rows = await db
      .select({
        feedId: fetches.feedId,
        at: sql<Date>`max(${fetches.fetchedAt})`.mapWith(
          (value: string | Date) => new Date(value),
        ),
      })
      .from(fetches)
      .where(inArray(fetches.feedId, ids))
      .groupBy(fetches.feedId);
    return new Map(rows.map((row) => [row.feedId, row.at]));
  }

  /**
   * A feed as the admin sees it. Only an admin reads its address: for a
   * viewer the token is masked.
   */
  function toFeed(
    row: FeedSummary,
    lastFetch: Date | undefined,
    reveal: boolean,
  ): Feed {
    const token = reveal ? row.token : "•".repeat(8);
    const destination = destinationOf(row);
    // Only Meta's and Google's feeds push: the others have no push state.
    const pushes = feedPushes(destination);
    const urls = Object.fromEntries(
      feedDestinationFormats[destination].map((format) => [
        format,
        new URL(feedPath(row.id, token, format), origin).href,
      ]),
    );
    return {
      id: row.id,
      name: row.name,
      destination,
      rules: rulesOf(row),
      titleTemplate: row.titleTemplate,
      descriptionTemplate: row.descriptionTemplate,
      labels: labelsOf(row),
      push: pushes && row.push,
      urls: { ...urls, hidden: !reveal },
      builtAt: row.builtAt?.toISOString() ?? null,
      rows: row.rowCount,
      held: row.heldCount,
      excluded: row.excludedCount,
      pushedAt: pushes ? (row.pushedAt?.toISOString() ?? null) : null,
      pushStatus: pushes ? row.pushStatus : null,
      pushHold: pushes ? holdOf(row) : null,
      pushRetryAt: pushes ? (row.pushRetryAt?.toISOString() ?? null) : null,
      lastFetchedAt: lastFetch?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function row(id: string): Promise<FeedSummary> {
    const [found] = await db
      .select(summary)
      .from(feeds)
      .where(eq(feeds.id, id));
    if (!found) throw notFound();
    return found;
  }

  async function one(id: string, reveal = true) {
    const found = await row(id);
    return toFeed(found, (await lastFetches([id])).get(id), reveal);
  }

  // --- The catalogue ----------------------------------------------------

  /**
   * Where the catalogue stands: the newest change and the count of each
   * table a build reads (every variant's stock, which a sale changes
   * without touching its time, and the paid orders bestseller labels
   * count). Equal stamps mean a build would read the same.
   */
  async function catalogueStamp() {
    const result = await db.execute(sql`select concat_ws('|',
      (select concat(count(*), '/', max(${products.updatedAt})) from ${products}),
      (select md5(coalesce(string_agg(concat_ws(':', ${variants.id}, ${variants.stock}, ${variants.available}, ${variants.updatedAt}), ',' order by ${variants.id}), '')) from ${variants}),
      (select concat(count(*), '/', max(${categories.updatedAt})) from ${categories}),
      (select md5(coalesce(string_agg(concat_ws(':', ${productCategories.productId}, ${productCategories.categoryId}, ${productCategories.position}), ',' order by ${productCategories.productId}, ${productCategories.categoryId}), '')) from ${productCategories}),
      (select concat(count(*), '/', max(${feedProducts.updatedAt})) from ${feedProducts}),
      (select concat(count(*), '/', max(${feedCategories.updatedAt})) from ${feedCategories}),
      (select max(${schema.storeSettings.updatedAt})::text from ${schema.storeSettings}),
      (select max(${schema.siteSettings.updatedAt})::text from ${schema.siteSettings}),
      (select concat(count(*), '/', max(${orders.paidAt})) from ${orders} where ${orders.status} in ('paid', 'partially_refunded'))
    ) as stamp`);
    return String((result.rows[0] as { stamp?: unknown } | undefined)?.stamp);
  }
  /** One feed's stamp: the catalogue's, and its own last change. */
  const stampOf = (stamp: string, feed: FeedSummary) =>
    hashOf(`${stamp}|${feed.updatedAt.toISOString()}`);

  async function loadCatalogue(salesDays: number[]): Promise<Catalogue> {
    const [
      productRows,
      variantRows,
      categoryRows,
      membership,
      detailRows,
      [settings],
      name,
    ] = await Promise.all([
      db
        .select()
        .from(products)
        // A page's own product (PRD 94, part C) is sold on its page alone.
        .where(notInArray(products.kind, [...unlistedKinds]))
        .orderBy(asc(products.createdAt), asc(products.id)),
      db
        .select()
        .from(variants)
        .orderBy(asc(variants.productId), asc(variants.position)),
      db
        .select({
          id: categories.id,
          title: categories.title,
          parentId: categories.parentId,
          googleCategory: feedCategories.googleCategory,
        })
        .from(categories)
        .leftJoin(feedCategories, eq(feedCategories.categoryId, categories.id)),
      db
        .select()
        .from(productCategories)
        .orderBy(
          asc(productCategories.productId),
          asc(productCategories.position),
        ),
      db.select().from(feedProducts),
      db
        .select({ currency: schema.storeSettings.currency })
        .from(schema.storeSettings)
        .limit(1),
      siteName(),
    ]);
    const byProduct = new Map<string, CatalogueProduct["variants"]>();
    for (const variant of variantRows)
      byProduct.set(variant.productId, [
        ...(byProduct.get(variant.productId) ?? []),
        variant,
      ]);
    const inCategories = new Map<string, string[]>();
    for (const link of membership)
      inCategories.set(link.productId, [
        ...(inCategories.get(link.productId) ?? []),
        link.categoryId,
      ]);
    // A bundle's price is its own; its stock and kind come from its items
    // (PRD 93, part D2).
    const bundles = await loadBundles(
      db,
      productRows.flatMap((product) =>
        product.kind === "bundle" ? [product.id] : [],
      ),
    );
    const sales = new Map<number, Map<string, number>>();
    for (const days of new Set(salesDays)) {
      const since = new Date(now().getTime() - days * 24 * 60 * 60 * 1000);
      const sold = await db
        .select({
          productId: orderItems.productId,
          units: sql<number>`sum(${orderItems.quantity})::int`,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(
          and(
            inArray(orders.status, ["paid", "partially_refunded"]),
            gte(orders.paidAt, since),
          ),
        )
        .groupBy(orderItems.productId);
      sales.set(
        days,
        new Map(
          sold.flatMap((each) =>
            each.productId ? [[each.productId, each.units] as const] : [],
          ),
        ),
      );
    }
    return {
      products: productRows.map((product) => {
        const items = bundles.get(product.id) ?? [];
        return {
          ...product,
          variants: byProduct.get(product.id) ?? [],
          categoryIds: inCategories.get(product.id) ?? [],
          ...(product.kind === "bundle"
            ? {
                bundle: {
                  physical: items.some(
                    (loaded) => loaded.product?.kind === "physical",
                  ),
                  units: items.length ? bestUnits(items) : 0,
                  subscribes: startsSubscription(items),
                },
              }
            : {}),
        };
      }),
      categories: new Map(
        categoryRows.map((category): [string, CatalogueCategory] => [
          category.id,
          { ...category, googleCategory: category.googleCategory ?? "" },
        ]),
      ),
      details: new Map(
        detailRows.map((detail) => [
          detail.productId,
          parsed(feedProductDetailsSchema, detail, noDetails),
        ]),
      ),
      currency: settings?.currency ?? storeSettingsDefaults.currency,
      siteName: name.trim(),
      origin,
      sales,
    };
  }

  // --- The lease ------------------------------------------------------------

  async function claimLease(): Promise<Lease | null> {
    const at = now();
    const stale = new Date(at.getTime() - leaseMs);
    const won = await db
      .insert(jobRuns)
      .values({ name: leaseName, lastRunAt: at })
      .onConflictDoUpdate({
        target: jobRuns.name,
        set: { lastRunAt: at },
        setWhere: sql`${jobRuns.lastRunAt} < ${stale.toISOString()}`,
      })
      .returning({ name: jobRuns.name });
    return won.length ? { stamp: at } : null;
  }

  /** Keeps the lease for another stretch, or stops: another replica has it. */
  async function renew(lease: Lease) {
    const at = new Date(Math.max(now().getTime(), lease.stamp.getTime() + 1));
    const kept = await db
      .update(jobRuns)
      .set({ lastRunAt: at })
      .where(
        and(eq(jobRuns.name, leaseName), eq(jobRuns.lastRunAt, lease.stamp)),
      )
      .returning({ name: jobRuns.name });
    if (!kept.length) throw new LeaseLost();
    lease.stamp = at;
  }

  async function release(lease: Lease) {
    await db
      .update(jobRuns)
      .set({ lastRunAt: new Date(0) })
      .where(
        and(eq(jobRuns.name, leaseName), eq(jobRuns.lastRunAt, lease.stamp)),
      );
  }

  /** Runs with the lease; false when another replica holds it. */
  async function leased(work: (lease: Lease) => Promise<void>) {
    const lease = await claimLease();
    if (!lease) return false;
    try {
      await work(lease);
    } catch (error) {
      if (!(error instanceof LeaseLost)) throw error;
      logger?.warn(
        { errorName: error.name },
        "Another replica took over the feeds' build; this one stopped",
      );
    } finally {
      await release(lease).catch(() => {});
    }
    return true;
  }

  // --- Building -----------------------------------------------------------

  /**
   * Builds the feeds (all, or one), writing those that changed or aged.
   * The schedule's build holds the lease and is the only one that pushes;
   * it skips a feed whose stamp hasn't moved, whose build is fresh and
   * which has no push due. An admin's build (no lease) only writes files.
   */
  async function build({
    only,
    lease,
    force = false,
  }: {
    only?: string;
    lease?: Lease;
    force?: boolean;
  } = {}) {
    const rows = await db
      // The settings' time exactly as stored (to the microsecond, which a
      // Date drops), for the write's check that they haven't changed.
      .select({ ...summary, version: sql<string>`${feeds.updatedAt}::text` })
      .from(feeds)
      .where(only ? eq(feeds.id, only) : undefined)
      .orderBy(asc(feeds.createdAt));
    if (!rows.length) return;
    const stamp = await catalogueStamp();
    const at = now();
    const fresh = (feed: FeedSummary) =>
      feed.builtAt !== null &&
      at.getTime() - feed.builtAt.getTime() < refreshMs;
    const pushes = (feed: FeedSummary) =>
      Boolean(lease && pushReady(feed) && holdOf(feed)?.kind !== "refused");
    const due = rows.filter(
      (feed) =>
        force ||
        feed.sourceStamp !== stampOf(stamp, feed) ||
        !fresh(feed) ||
        (pushes(feed) && feed.pushRetryAt !== null && feed.pushRetryAt <= at),
    );
    if (!due.length) return;
    const days = due.flatMap((feed) =>
      labelsOf(feed).flatMap((label) =>
        label.source === "bestseller" ? [label.days] : [],
      ),
    );
    const catalogue = await loadCatalogue(days);
    for (const feed of due) {
      if (lease) await renew(lease);
      const spec = destinations[destinationOf(feed)];
      const built = buildFeed(
        {
          id: feed.id,
          name: feed.name,
          destination: spec.destination,
          rules: rulesOf(feed),
          titleTemplate: feed.titleTemplate,
          descriptionTemplate: feed.descriptionTemplate,
          labels: labelsOf(feed),
        },
        catalogue,
      );
      const { xml, text } = feedFiles(
        built.rows,
        {
          title: feed.name,
          link: origin,
          description: `${catalogue.siteName || "The store"}'s products`,
        },
        spec,
      );
      const hash = hashOf(`${xml ?? text}\n${JSON.stringify(built.report)}`);
      // A pushing feed's stamp is kept once its push is done: an admin's
      // build (or a push cut short) leaves it for the schedule.
      const willPush = pushReady(feed);
      const sourceStamp = willPush ? null : stampOf(stamp, feed);
      // Written only while the feed still has the settings this build read:
      // a build that started before an admin's change never overwrites the
      // newer build that change makes, nor pushes rows from the old rules.
      const unchanged = and(
        eq(feeds.id, feed.id),
        sql`${feeds.updatedAt} = ${feed.version}::timestamptz`,
      );
      if (hash === feed.buildHash) {
        // Nothing changed: only an hour-old build moves its time on.
        const values = {
          ...(willPush ? {} : { sourceStamp }),
          ...(fresh(feed) ? {} : { builtAt: at }),
        };
        if (Object.keys(values).length)
          await db.update(feeds).set(values).where(unchanged);
      } else {
        const written = await db
          .update(feeds)
          .set({
            builtAt: at,
            buildHash: hash,
            xml,
            // The delimited text: CSV, or TSV for Google.
            csv: text,
            rowCount: built.counts.rows,
            heldCount: built.counts.held,
            excludedCount: built.counts.excluded,
            report: built.report,
            sourceStamp,
          })
          .where(unchanged)
          .returning({ id: feeds.id });
        if (!written.length) continue;
      }
      if (willPush && lease) {
        const [current] = await db
          .select({ id: feeds.id })
          .from(feeds)
          .where(unchanged);
        if (!current) continue;
        if (pushes(feed))
          await (destinationOf(feed) === "google" ? pushGoogle : push)(
            feed,
            built.rows,
            at,
            lease,
          );
        await db
          .update(feeds)
          .set({ sourceStamp: stampOf(stamp, feed) })
          .where(unchanged);
      }
    }
  }

  // --- Pushing to Meta's catalogue -----------------------------------------

  /**
   * Sends what changed since the last push: changed rows in full (each
   * says active or archived), and rows that left the feed (held back, left
   * out, or gone) archived, never deleted, so Meta's history stays joined
   * up. Waits after Meta was busy, stops when Meta refuses (until an admin
   * sends again), and holds a push that would archive a large share of
   * the catalogue until an admin confirms it.
   */
  async function push(
    feed: FeedSummary,
    rows: BuiltRow[],
    at: Date,
    lease: Lease,
  ) {
    if (!graph) return;
    if (holdOf(feed)?.kind === "refused") return;
    if (feed.pushRetryAt && feed.pushRetryAt > at) return;
    const [record] = await db
      .select({ pushedRows: feeds.pushedRows })
      .from(feeds)
      .where(eq(feeds.id, feed.id));
    const before = record?.pushedRows ?? {};
    const hashes = rowHashes(rows);
    // Each row's mark: its hash, after "a:" when it goes out archived.
    const next = Object.fromEntries(
      rows.map((each) => {
        const id = each.id ?? "";
        const hash = hashes[id] ?? "";
        return [
          id,
          each.status === "archived" ? `${archivedPrefix}${hash}` : hash,
        ];
      }),
    );
    const changed = rows.filter(
      (each) => before[each.id ?? ""] !== next[each.id ?? ""],
    );
    const leaving = Object.keys(before).filter(
      (id) => !(id in next) && active(before[id]),
    );
    // How many rows Meta shows now would stop showing.
    const shown = Object.values(before).filter(active).length;
    const archiving =
      leaving.length +
      changed.filter(
        (each) => each.status === "archived" && active(before[each.id ?? ""]),
      ).length;
    const guarded =
      archiving >= feedArchiveGuard.min &&
      archiving > shown * feedArchiveGuard.share &&
      archiving > (feed.pushArchiveOk ?? -1);
    if (guarded) {
      const hold: FeedPushHold = {
        kind: "archive",
        archive: archiving,
        of: shown,
      };
      await db
        .update(feeds)
        .set({
          pushHold: hold,
          pushStatus: `Held: this would archive ${archiving} of the ${plural(shown, "row")} Meta shows from this feed. Check the feed, then send it from here.`,
        })
        .where(eq(feeds.id, feed.id));
      return;
    }
    const requests: CatalogRequest[] = [
      ...changed.map((each): CatalogRequest => {
        const { additional_image_link, ...data } = each;
        return {
          method: "UPDATE",
          data: {
            ...data,
            ...(additional_image_link
              ? { additional_image_link: additional_image_link.split(",") }
              : {}),
          },
        };
      }),
      ...leaving.map(
        (id): CatalogRequest => ({
          method: "UPDATE",
          data: { id, status: "archived" },
        }),
      ),
    ];
    if (!requests.length) {
      if (holdOf(feed)) {
        await db
          .update(feeds)
          .set({ pushHold: null, pushArchiveOk: null })
          .where(eq(feeds.id, feed.id));
      }
      return;
    }
    // What Meta has been sent so far, chunk by chunk.
    const applied = { ...before };
    const handles: PushBatch[] = [];
    try {
      for (let i = 0; i < requests.length; i += pushChunk) {
        const chunk = requests.slice(i, i + pushChunk);
        // Still this replica's turn, right before anything goes.
        await renew(lease);
        const answered = await graph.itemsBatch(chunk);
        for (const handle of answered)
          handles.push({
            handle,
            changes: chunk.length,
            at: at.toISOString(),
          });
        for (const request of chunk) {
          const id = String(request.data.id);
          applied[id] = next[id] ?? leftMark;
        }
      }
      // The record keeps today's rows and those just archived.
      const kept = {
        ...next,
        ...Object.fromEntries(leaving.map((id) => [id, leftMark])),
      };
      const sentWords = `Sent ${plural(requests.length, "change")} to Meta's catalogue`;
      await db
        .update(feeds)
        .set({
          pushedRows: kept,
          pushedAt: at,
          pushFailures: 0,
          pushRetryAt: null,
          pushHold: null,
          pushArchiveOk: null,
          pushBatches: [...feed.pushBatches, ...handles].slice(-50),
          pushStatus: handles.length
            ? `${sentWords}; waiting for Meta's results`
            : sentWords,
        })
        .where(eq(feeds.id, feed.id));
    } catch (error) {
      const progress = {
        pushedRows: applied,
        pushBatches: [...feed.pushBatches, ...handles].slice(-50),
      };
      if (error instanceof LeaseLost) {
        await db.update(feeds).set(progress).where(eq(feeds.id, feed.id));
        throw error;
      }
      await stopped(feed, at, error, progress);
    }
  }

  // --- Pushing to Google's Merchant API --------------------------------------

  /**
   * Sends what changed since the last push, a few hundred rows a run (the
   * schedule's next runs send the rest): changed rows inserted whole, and
   * rows that left the feed deleted, as Google's feed leaves stopped
   * variants out. A row Google refuses is noted and not sent again until
   * it changes. Waits after Google was busy, stops when it refuses the key
   * (until an admin sends again), and holds a push that would remove a
   * large share of the rows until an admin confirms it.
   */
  async function pushGoogle(
    feed: FeedSummary,
    rows: BuiltRow[],
    at: Date,
    lease: Lease,
  ) {
    if (!merchant) return;
    if (holdOf(feed)?.kind === "refused") return;
    if (feed.pushRetryAt && feed.pushRetryAt > at) return;
    const [record] = await db
      .select({ pushedRows: feeds.pushedRows })
      .from(feeds)
      .where(eq(feeds.id, feed.id));
    const before = record?.pushedRows ?? {};
    const next = rowHashes(rows);
    const changed = rows.filter(
      (each) => before[each.id ?? ""] !== next[each.id ?? ""],
    );
    const leaving = Object.keys(before).filter((id) => !(id in next));
    const shown = Object.keys(before).length;
    const guarded =
      leaving.length >= feedArchiveGuard.min &&
      leaving.length > shown * feedArchiveGuard.share &&
      leaving.length > (feed.pushArchiveOk ?? -1);
    if (guarded) {
      const hold: FeedPushHold = {
        kind: "archive",
        archive: leaving.length,
        of: shown,
      };
      await db
        .update(feeds)
        .set({
          pushHold: hold,
          pushStatus: `Held: this would remove ${leaving.length} of the ${plural(shown, "row")} Google has from this feed. Check the feed, then send it from here.`,
        })
        .where(eq(feeds.id, feed.id));
      return;
    }
    if (!changed.length && !leaving.length) {
      if (holdOf(feed))
        await db
          .update(feeds)
          .set({ pushHold: null, pushArchiveOk: null })
          .where(eq(feeds.id, feed.id));
      return;
    }
    const work = [
      ...changed.map((each) => ({ id: each.id ?? "", row: each })),
      ...leaving.map((id) => ({ id, row: null })),
    ];
    const batch = work.slice(0, googleRowsPerRun);
    const more = work.length - batch.length;
    // What Google has been sent so far, row by row.
    const applied = { ...before };
    const refused: string[] = [];
    try {
      for (let i = 0; i < batch.length; i += googleAtOnce) {
        // Still this replica's turn, right before anything goes.
        await renew(lease);
        const slice = batch.slice(i, i + googleAtOnce);
        const results = await Promise.allSettled(
          slice.map((each) =>
            each.row
              ? merchant.insert(productInputOf(each.row, merchantConfig))
              : merchant.remove(each.id),
          ),
        );
        let stop: unknown = null;
        for (const [index, result] of results.entries()) {
          const each = slice[index];
          if (!each) continue;
          const kind =
            result.status === "rejected" ? kindOf(result.reason) : null;
          // The key or Google being busy: nothing more this run.
          if (kind === "auth" || kind === "transient") {
            stop ??= result.status === "rejected" ? result.reason : null;
            continue;
          }
          if (result.status === "rejected")
            refused.push(
              `${each.id}: ${result.reason instanceof Error ? result.reason.message : "refused"}`,
            );
          // Sent, or refused as it is: not sent again until it changes.
          if (each.row) applied[each.id] = next[each.id] ?? "";
          else delete applied[each.id];
        }
        if (stop) throw stop;
      }
      const sent = batch.length - refused.length;
      const status = [
        `Sent ${plural(sent, "change")} to Google`,
        refused.length
          ? `; Google refused ${refused.length}: ${refused.slice(0, 3).join("; ")}${refused.length > 3 ? `; and ${refused.length - 3} more` : ""}`
          : "",
        more ? `; the other ${more} go in the next few minutes` : "",
      ].join("");
      await db
        .update(feeds)
        .set({
          pushedRows: applied,
          pushedAt: at,
          pushFailures: 0,
          // The rest go on the schedule's next run.
          pushRetryAt: more ? at : null,
          pushHold: null,
          // An agreed removal holds until the last of it has gone.
          ...(more ? {} : { pushArchiveOk: null }),
          pushStatus: status.slice(0, 500),
        })
        .where(eq(feeds.id, feed.id));
    } catch (error) {
      if (error instanceof LeaseLost) {
        await db
          .update(feeds)
          .set({ pushedRows: applied })
          .where(eq(feeds.id, feed.id));
        throw error;
      }
      await stopped(feed, at, error, { pushedRows: applied });
    }
  }

  /**
   * A push the platform turned down: busy waits and tries again with
   * backoff; anything else holds the feed until an admin sends again.
   */
  async function stopped(
    feed: FeedSummary,
    at: Date,
    error: unknown,
    progress: Partial<typeof feeds.$inferInsert>,
  ) {
    const platform = platformOf(destinationOf(feed));
    const kind = kindOf(error);
    const said =
      error instanceof Error && "kind" in error
        ? error.message
        : `Couldn't reach ${platform}`;
    logger?.warn(
      {
        feedId: feed.id,
        errorName: error instanceof Error ? error.name : "Error",
        kind,
      },
      kind === "transient"
        ? `${platform} was busy for the feed's push; it waits and tries again`
        : `${platform} refused the feed's push; pushing waits for an admin`,
    );
    if (kind === "transient") {
      const failures = feed.pushFailures + 1;
      const minutes =
        pushBackoffMinutes[Math.min(failures, pushBackoffMinutes.length) - 1] ??
        360;
      await db
        .update(feeds)
        .set({
          ...progress,
          pushFailures: failures,
          pushRetryAt: new Date(at.getTime() + minutes * 60_000),
          pushStatus:
            `${platform} is busy (${said}); trying again in ${plural(minutes, "minute")}`.slice(
              0,
              500,
            ),
        })
        .where(eq(feeds.id, feed.id));
      return;
    }
    const message =
      kind === "auth" ? `${platform} refused the token: ${said}` : said;
    const hold: FeedPushHold = { kind: "refused", message };
    await db
      .update(feeds)
      .set({
        ...progress,
        pushHold: hold,
        pushRetryAt: null,
        pushStatus:
          `Stopped: ${platform} refused the changes (${message}). Fix it, then send again from here.`.slice(
            0,
            500,
          ),
      })
      .where(eq(feeds.id, feed.id));
  }

  /**
   * Meta works through a batch after taking it: reads back what it made of
   * each, so the feed says how many changes Meta took and which it refused.
   */
  async function pollBatches(lease: Lease) {
    if (!graph || !pushOn.meta) return;
    const waiting = await db
      .select({ id: feeds.id, pushBatches: feeds.pushBatches })
      .from(feeds)
      .where(
        and(
          eq(feeds.destination, "meta"),
          sql`jsonb_array_length(${feeds.pushBatches}) > 0`,
        ),
      );
    const at = now();
    for (const feed of waiting) {
      const batches = feed.pushBatches as PushBatch[];
      let moved = false;
      const next: PushBatch[] = [];
      for (const batch of batches) {
        if (batch.result) {
          next.push(batch);
          continue;
        }
        await renew(lease);
        const status = await graph
          .batchStatus(batch.handle)
          .catch((error: unknown): CatalogBatchStatus | null => {
            // Busy: next time. Anything else: Meta won't say.
            if (error instanceof MetaGraphError && error.retryable) return null;
            return {
              done: true,
              errors: [{ id: null, message: "Meta wouldn't say how it went" }],
              errorCount: 0,
              warningCount: 0,
            };
          });
        if (status?.done) {
          moved = true;
          next.push({
            ...batch,
            result: {
              refused: status.errorCount,
              warnings: status.warningCount,
              errors: status.errors.map((each) =>
                each.id ? `${each.id}: ${each.message}` : each.message,
              ),
            },
          });
        } else if (at.getTime() - Date.parse(batch.at) > batchMaxAgeMs) {
          moved = true;
          next.push({
            ...batch,
            result: {
              refused: 0,
              warnings: 0,
              errors: ["Meta hadn't finished with it after a day"],
            },
          });
        } else next.push(batch);
      }
      if (!moved) continue;
      if (next.some((batch) => !batch.result)) {
        await db
          .update(feeds)
          .set({ pushBatches: next })
          .where(eq(feeds.id, feed.id));
        continue;
      }
      // Every batch is back: what Meta took, and what it refused.
      const changes = next.reduce((sum, batch) => sum + batch.changes, 0);
      const refused = next.reduce(
        (sum, batch) => sum + (batch.result?.refused ?? 0),
        0,
      );
      const warnings = next.reduce(
        (sum, batch) => sum + (batch.result?.warnings ?? 0),
        0,
      );
      const errors = next.flatMap((batch) => batch.result?.errors ?? []);
      const took =
        refused === 0
          ? `Meta took all ${plural(changes, "change")}`
          : `Meta took ${changes - refused} of ${plural(changes, "change")} and refused ${refused}`;
      const status = [
        took,
        warnings ? ` (${plural(warnings, "warning")})` : "",
        errors.length ? `: ${errors.slice(0, 3).join("; ")}` : "",
        errors.length > 3 ? `; and ${errors.length - 3} more` : "",
      ].join("");
      await db
        .update(feeds)
        .set({ pushBatches: [], pushStatus: status.slice(0, 500) })
        .where(eq(feeds.id, feed.id));
    }
  }

  // --- Builds in the background ----------------------------------------------

  let queued: Promise<void> | null = null;
  let again = false;
  let building = false;

  /**
   * The schedule's build, soon: after an admin's change, without making
   * them wait. It takes the lease like the schedule (waiting a little for
   * another replica's), so it's the one that pushes.
   */
  function queue() {
    if (queued) {
      again = true;
      return queued;
    }
    building = true;
    queued = (async () => {
      do {
        again = false;
        for (let tries = 1; tries <= leaseTries; tries += 1) {
          const ran = await leased((lease) => build({ lease })).catch(
            (error: unknown) => {
              logger?.warn(
                { errorName: error instanceof Error ? error.name : "Error" },
                "Building the product feeds failed; the next run retries",
              );
              return true;
            },
          );
          if (ran || tries === leaseTries) break;
          await new Promise((done) => setTimeout(done, leaseWaitMs));
        }
      } while (again);
    })().finally(() => {
      queued = null;
      building = false;
    });
    return queued;
  }

  /** Builds one feed's files after an admin's change; never pushes. */
  async function buildNow(id: string) {
    try {
      await build({ only: id, force: true });
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Building the product feed failed; the next run retries",
      );
    }
  }

  return {
    /** Whether each destination's pushes can go. */
    pushAvailable: pushOn,
    /** Google's Merchant API: set up, or which variables are missing. */
    merchant: { connected: pushOn.google, missing: merchantMissing },

    async list(options: { reveal?: boolean } = {}): Promise<Feed[]> {
      const rows = await db
        .select(summary)
        .from(feeds)
        .orderBy(asc(feeds.createdAt));
      const fetched = await lastFetches(rows.map((each) => each.id));
      return rows.map((each) =>
        toFeed(each, fetched.get(each.id), options.reveal ?? true),
      );
    },

    async get(
      id: string,
      options: { reveal?: boolean } = {},
    ): Promise<FeedDetail> {
      let found = await row(id);
      if (!found.builtAt) {
        await buildNow(id);
        found = await row(id);
      }
      const [[files], recent] = await Promise.all([
        db
          .select({ csv: feeds.csv, report: feeds.report })
          .from(feeds)
          .where(eq(feeds.id, id)),
        db
          .select()
          .from(fetches)
          .where(eq(fetches.feedId, id))
          .orderBy(desc(fetches.fetchedAt))
          .limit(feedLimits.fetches),
      ]);
      const report = reportOf(files?.report ?? []);
      // The preview is the feed's own first rows: its text, read back.
      const preview = previewRows(
        files?.csv ?? "",
        feedLimits.preview,
        feedDestinationFormats[destinationOf(found)].includes("tsv")
          ? "\t"
          : ",",
      );
      return {
        feed: toFeed(found, recent[0]?.fetchedAt, options.reveal ?? true),
        building,
        // Held back first, then left out, then in.
        products: report.sort(
          (a, b) =>
            ["held", "excluded", "in"].indexOf(a.status) -
              ["held", "excluded", "in"].indexOf(b.status) ||
            a.title.localeCompare(b.title),
        ),
        preview,
        fetches: recent.map((each) => ({
          format: each.format as FeedFormat,
          userAgent: each.userAgent,
          at: each.fetchedAt.toISOString(),
        })),
      };
    },

    /**
     * A new feed, built at once. It never sends its changes on its own: an
     * admin switches that on, on the feed's page.
     */
    async create(actorId: string, input: FeedInput): Promise<Feed> {
      const data = feedInputSchema.parse(input);
      if (data.push && !feedPushes(data.destination)) throw pushesNot();
      const [{ count = 0 } = {}] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(feeds);
      if (count >= feedLimits.feeds)
        throw new HTTPException(409, {
          message: `A store can have up to ${feedLimits.feeds} feeds`,
        });
      const id = randomUUID();
      await db.transaction(async (tx) => {
        // One feed per destination sends.
        if (data.push)
          await tx
            .update(feeds)
            .set({ push: false })
            .where(eq(feeds.destination, data.destination));
        await tx.insert(feeds).values({
          id,
          name: data.name,
          destination: data.destination,
          token: newToken(),
          rules: data.rules,
          titleTemplate: data.titleTemplate,
          descriptionTemplate: data.descriptionTemplate,
          labels: data.labels,
          push: data.push,
          createdBy: actorId,
          updatedBy: actorId,
        });
      });
      await buildNow(id);
      if (data.push && canPush(data.destination)) void queue();
      return one(id);
    },

    async update(
      actorId: string,
      id: string,
      input: FeedUpdate,
    ): Promise<Feed> {
      const before = await row(id);
      const current = {
        name: before.name,
        destination: destinationOf(before),
        rules: rulesOf(before),
        titleTemplate: before.titleTemplate,
        descriptionTemplate: before.descriptionTemplate,
        labels: labelsOf(before),
        push: pushing(before),
      };
      const data = feedInputSchema.parse({ ...current, ...input });
      const moves = data.destination !== current.destination;
      // What a sending feed sent stays with the platform: an admin
      // switches sending off, knowingly, before the feed goes elsewhere.
      if (moves && current.push)
        throw new HTTPException(409, {
          message: `Switch sending off first: this feed sends its changes to ${platformOf(current.destination)}`,
        });
      if (!feedPushes(data.destination) && data.push) throw pushesNot();
      const leavesPusher = moves && feedPushes(current.destination);
      const startsPushing = data.push && !before.push;
      await db.transaction(async (tx) => {
        // One feed per destination sends.
        if (startsPushing)
          await tx
            .update(feeds)
            .set({ push: false })
            .where(eq(feeds.destination, data.destination));
        await tx
          .update(feeds)
          .set({
            ...data,
            // A feed newly pushing starts from nothing sent, and nothing
            // left over from before; a feed leaving a pushing destination
            // keeps none of it.
            ...(startsPushing || leavesPusher
              ? {
                  pushedRows: {},
                  pushHold: null,
                  pushArchiveOk: null,
                  pushFailures: 0,
                  pushRetryAt: null,
                  pushBatches: [],
                }
              : {}),
            ...(leavesPusher ? { pushedAt: null, pushStatus: null } : {}),
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(feeds.id, id));
      });
      await buildNow(id);
      if (data.push && canPush(data.destination)) void queue();
      return one(id);
    },

    async remove(id: string) {
      const found = await row(id);
      await db.delete(feeds).where(eq(feeds.id, id));
      return { id, name: found.name };
    },

    /** A new private address; the old one stops working at once. */
    async rotate(actorId: string, id: string): Promise<Feed> {
      await row(id);
      await db
        .update(feeds)
        .set({ token: newToken(), updatedBy: actorId, updatedAt: now() })
        .where(eq(feeds.id, id));
      return one(id);
    },

    /**
     * Sends again after a hold: the platform's refusal fixed, or the large
     * archive (or removal) checked and agreed to (that many, for the next
     * push). The schedule's build sends it straight away.
     */
    async resumePush(id: string): Promise<Feed> {
      const found = await row(id);
      if (!feedPushes(destinationOf(found))) throw pushesNot();
      const hold = holdOf(found);
      if (!hold)
        throw new HTTPException(409, {
          message: "This feed isn't waiting for you",
        });
      await db
        .update(feeds)
        .set({
          pushHold: null,
          pushArchiveOk: hold.kind === "archive" ? hold.archive : null,
          pushFailures: 0,
          pushRetryAt: null,
          // The schedule builds it again rather than skipping it.
          sourceStamp: null,
          pushStatus:
            hold.kind === "archive"
              ? `Sending, with the ${plural(hold.archive, destinationOf(found) === "google" ? "removal" : "archive")} you agreed to`
              : "Sending again",
        })
        .where(eq(feeds.id, id));
      if (pushReady(found)) void queue();
      return one(id);
    },

    /** The feed's file for a fetch with the right token; null otherwise. */
    async serve(
      id: string,
      token: string,
      format: FeedFormat,
      userAgent: string,
    ): Promise<string | null> {
      if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{32}$/.test(token))
        return null;
      const [found] = await db
        .select({
          token: feeds.token,
          destination: feeds.destination,
          builtAt: feeds.builtAt,
        })
        .from(feeds)
        .where(eq(feeds.id, id));
      if (!found || !sameToken(token, found.token)) return null;
      // Only the files its destination reads: the same 404 for the rest.
      if (!feedDestinationFormats[destinationOf(found)].includes(format))
        return null;
      if (!found.builtAt) await buildNow(id);
      // Only the one file asked for is read.
      const [file] = await db
        .select({ body: format === "xml" ? feeds.xml : feeds.csv })
        .from(feeds)
        .where(eq(feeds.id, id));
      if (!file) return null;
      await db.insert(fetches).values({
        id: randomUUID(),
        feedId: id,
        format,
        userAgent: userAgent.slice(0, 300),
        fetchedAt: now(),
      });
      // The newest fetches are kept.
      await db
        .delete(fetches)
        .where(
          and(
            eq(fetches.feedId, id),
            notInArray(
              fetches.id,
              db
                .select({ id: fetches.id })
                .from(fetches)
                .where(eq(fetches.feedId, id))
                .orderBy(desc(fetches.fetchedAt))
                .limit(feedLimits.fetches),
            ),
          ),
        );
      return file.body ?? "";
    },

    /** What feeds need from one product, for its dialog. */
    async product(productId: string): Promise<FeedProduct> {
      const [product] = await db
        .select()
        .from(products)
        .where(eq(products.id, productId));
      if (!product)
        throw new HTTPException(404, { message: "No such product" });
      const [details, variantRows, categoryRows, membership] =
        await Promise.all([
          db
            .select()
            .from(feedProducts)
            .where(eq(feedProducts.productId, productId)),
          db
            .select()
            .from(variants)
            .where(eq(variants.productId, productId))
            .orderBy(asc(variants.position)),
          db
            .select({
              id: categories.id,
              title: categories.title,
              parentId: categories.parentId,
              googleCategory: feedCategories.googleCategory,
            })
            .from(categories)
            .leftJoin(
              feedCategories,
              eq(feedCategories.categoryId, categories.id),
            ),
          db
            .select({ categoryId: productCategories.categoryId })
            .from(productCategories)
            .where(eq(productCategories.productId, productId))
            .orderBy(asc(productCategories.position)),
        ]);
      const map = new Map(
        categoryRows.map((category): [string, CatalogueCategory] => [
          category.id,
          { ...category, googleCategory: category.googleCategory ?? "" },
        ]),
      );
      return {
        productId,
        title: product.title,
        kind: product.kind,
        variants: variantRows.map((variant) => ({
          id: variant.id,
          title: variant.options.join(" / ") || "Default",
          feedId: feedItemId(variant),
        })),
        inherited: inheritedGoogleCategory(
          map,
          membership.map((link) => link.categoryId),
        ),
        details: details[0]
          ? parsed(feedProductDetailsSchema, details[0], noDetails)
          : noDetails,
      };
    },

    /** Saved; the feeds build in the background, not in the admin's way. */
    async saveProduct(
      productId: string,
      input: FeedProductDetailsInput,
    ): Promise<FeedProduct> {
      const data: FeedProductDetails = feedProductDetailsSchema.parse(input);
      const [product] = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, productId));
      if (!product)
        throw new HTTPException(404, { message: "No such product" });
      const known = new Set(
        (
          await db
            .select({ id: variants.id })
            .from(variants)
            .where(eq(variants.productId, productId))
        ).map((variant) => variant.id),
      );
      // Identifiers for variants it has, and only those with one.
      const identifiers = Object.fromEntries(
        Object.entries(data.identifiers).filter(
          ([id, value]) => known.has(id) && (value.gtin || value.mpn),
        ),
      );
      const values = { ...data, identifiers, updatedAt: now() };
      await db
        .insert(feedProducts)
        .values({ productId, ...values })
        .onConflictDoUpdate({ target: feedProducts.productId, set: values });
      void queue();
      return this.product(productId);
    },

    async categories(): Promise<FeedCategories> {
      const rows = await db
        .select({
          categoryId: categories.id,
          title: categories.title,
          parentId: categories.parentId,
          googleCategory: feedCategories.googleCategory,
        })
        .from(categories)
        .leftJoin(feedCategories, eq(feedCategories.categoryId, categories.id))
        .orderBy(asc(categories.position), asc(categories.title));
      return {
        categories: rows.map((each) => ({
          ...each,
          googleCategory: each.googleCategory ?? "",
        })),
      };
    },

    /** Saved; the feeds build in the background, not in the admin's way. */
    async saveCategories(
      input: z.input<typeof feedCategoriesInputSchema>,
    ): Promise<FeedCategories> {
      const { categories: given } = feedCategoriesInputSchema.parse(input);
      const known = new Set(
        (await db.select({ id: categories.id }).from(categories)).map(
          (each) => each.id,
        ),
      );
      await db.transaction(async (tx) => {
        for (const each of given) {
          if (!known.has(each.categoryId)) continue;
          if (!each.googleCategory)
            await tx
              .delete(feedCategories)
              .where(eq(feedCategories.categoryId, each.categoryId));
          else
            await tx
              .insert(feedCategories)
              .values({ ...each, updatedAt: now() })
              .onConflictDoUpdate({
                target: feedCategories.categoryId,
                set: { googleCategory: each.googleCategory, updatedAt: now() },
              });
        }
      });
      void queue();
      return this.categories();
    },

    /** Builds soon in the background (see queue). */
    queue,
    /** Waits for a queued build to finish, for tests and shutdown. */
    idle: () => queued ?? Promise.resolve(),

    /**
     * The schedule's run (every two minutes), under the lease: reads back
     * Meta's batch results, then builds what changed (an unchanged feed's
     * time moves on hourly) and pushes it. One replica at a time.
     */
    async tick() {
      await leased(async (lease) => {
        await pollBatches(lease);
        await build({ lease });
      });
    },
  };
}

/** The first rows of a built CSV (or TSV), as field-to-text records. */
export function previewRows(
  text: string,
  limit: number,
  separator: "," | "\t" = ",",
) {
  const lines = separator === "," ? parseCsv(text) : parseTsv(text);
  const [header, ...rows] = lines;
  if (!header) return [];
  return rows
    .slice(0, limit)
    .map((cells) =>
      Object.fromEntries(
        header.flatMap((field, i) =>
          cells[i] ? [[field, cells[i] ?? ""]] : [],
        ),
      ),
    );
}

/** RFC 4180, as toCsv writes it (no line breaks inside a cell). */
export function parseCsv(csv: string) {
  return csv
    .split("\r\n")
    .filter(Boolean)
    .map((line) => {
      const cells: string[] = [];
      let cell = "";
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (quoted) {
          if (char === '"' && line[i + 1] === '"') {
            cell += '"';
            i++;
          } else if (char === '"') quoted = false;
          else cell += char;
        } else if (char === '"') quoted = true;
        else if (char === ",") {
          cells.push(cell);
          cell = "";
        } else cell += char;
      }
      cells.push(cell);
      return cells.map(unguard);
    });
}

/** As toTsv writes it: no tab or line break inside a cell, no quoting. */
export function parseTsv(tsv: string) {
  return tsv
    .split("\r\n")
    .filter(Boolean)
    .map((line) =>
      // A TSV cell's guard covers a leading quote as well (tsvCell).
      line.split("\t").map((value) => value.replace(/^ (?=[=+\-@"])/, "")),
    );
}

/** The text a CSV cell had before its formula guard. */
const unguard = (value: string) => value.replace(/^ (?=[=+\-@])/, "");
