/*
 * Product feeds (PRD 103, part A): the feeds admins set up, built from the
 * catalogue on a schedule and kept whole in the database, so Meta's fetch
 * only reads a file. A build that changes nothing writes nothing but the
 * time. With Meta's catalogue id and token set, the one feed marked to push
 * sends its changed rows to the catalogue straight away (items_batch).
 */
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  type Feed,
  type FeedCategories,
  type FeedDetail,
  type FeedFormat,
  type FeedInput,
  type FeedLabel,
  type FeedProduct,
  type FeedProductDetails,
  type FeedProductDetailsInput,
  type FeedProductReport,
  type FeedRules,
  type FeedUpdate,
  feedCategoriesInputSchema,
  feedInputSchema,
  feedItemId,
  feedLabelSchema,
  feedLimits,
  feedPath,
  feedProductDetailsSchema,
  feedProductReportSchema,
  feedRulesSchema,
  storeSettingsDefaults,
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
  buildFeed,
  type Catalogue,
  type CatalogueCategory,
  type CatalogueProduct,
  hashOf,
  inheritedGoogleCategory,
  noDetails,
  rowHashes,
  toCsv,
  toXml,
} from "./build.js";
import { type CatalogRequest, type MetaGraph, MetaGraphError } from "./meta.js";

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
} = schema;

type FeedRow = typeof feeds.$inferSelect;
// Unchanged builds still count as fresh for this long; then the time moves.
const refreshMs = 60 * 60 * 1000;
// Rows per items_batch call (Meta takes up to 5,000; fewer is kinder).
const pushChunk = 1000;

const notFound = () => new HTTPException(404, { message: "No such feed" });

function parsed<S extends z.ZodType>(
  schema: S,
  value: unknown,
  fallback: z.output<S>,
) {
  const result = schema.safeParse(value);
  return result.success ? result.data : fallback;
}
const rulesOf = (row: FeedRow): FeedRules =>
  parsed(feedRulesSchema, row.rules, feedRulesSchema.parse({}));
const labelsOf = (row: FeedRow): FeedLabel[] =>
  row.labels.map((label) => parsed(feedLabelSchema, label, { source: "none" }));
const reportOf = (row: FeedRow): FeedProductReport[] =>
  row.report.flatMap((entry) => {
    const one = feedProductReportSchema.safeParse(entry);
    return one.success ? [one.data] : [];
  });

/** 128 random bits as hex: the private part of a feed's address. */
export const newToken = () => randomBytes(16).toString("hex");

function sameToken(given: string, kept: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(kept);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Deps = {
  /** The site's name, the brand a product without one goes out under. */
  siteName: () => Promise<string>;
  /** The site's public origin, for the feed's links. */
  origin: string;
  graph?: MetaGraph | null;
  /** Whether the catalogue id is set (and the token): pushes go. */
  catalog?: boolean;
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
    logger,
    now = () => new Date(),
  }: Deps,
) {
  const pushOn = Boolean(catalog && graph);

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

  function toFeed(row: FeedRow, lastFetch: Date | undefined): Feed {
    return {
      id: row.id,
      name: row.name,
      destination: "meta",
      rules: rulesOf(row),
      titleTemplate: row.titleTemplate,
      descriptionTemplate: row.descriptionTemplate,
      labels: labelsOf(row),
      push: row.push,
      urls: {
        xml: new URL(feedPath(row.id, row.token, "xml"), origin).href,
        csv: new URL(feedPath(row.id, row.token, "csv"), origin).href,
      },
      builtAt: row.builtAt?.toISOString() ?? null,
      rows: row.rowCount,
      held: row.heldCount,
      excluded: row.excludedCount,
      pushedAt: row.pushedAt?.toISOString() ?? null,
      pushStatus: row.pushStatus,
      lastFetchedAt: lastFetch?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function row(id: string) {
    const [found] = await db.select().from(feeds).where(eq(feeds.id, id));
    if (!found) throw notFound();
    return found;
  }

  async function one(id: string) {
    const found = await row(id);
    return toFeed(found, (await lastFetches([id])).get(id));
  }

  // --- The catalogue ----------------------------------------------------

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
      products: productRows.map((product) => ({
        ...product,
        variants: byProduct.get(product.id) ?? [],
        categoryIds: inCategories.get(product.id) ?? [],
      })),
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

  // --- Building -----------------------------------------------------------

  /** Builds the feeds (all, or one), writing those that changed or aged. */
  async function build(only?: string) {
    const rows = await db
      .select()
      .from(feeds)
      .where(only ? eq(feeds.id, only) : undefined)
      .orderBy(asc(feeds.createdAt));
    if (!rows.length) return;
    const days = rows.flatMap((feed) =>
      labelsOf(feed).flatMap((label) =>
        label.source === "bestseller" ? [label.days] : [],
      ),
    );
    const catalogue = await loadCatalogue(days);
    const at = now();
    for (const feed of rows) {
      const config = {
        id: feed.id,
        name: feed.name,
        rules: rulesOf(feed),
        titleTemplate: feed.titleTemplate,
        descriptionTemplate: feed.descriptionTemplate,
        labels: labelsOf(feed),
      };
      const built = buildFeed(config, catalogue);
      const xml = toXml(built.rows, {
        title: feed.name,
        link: origin,
        description: `${catalogue.siteName || "The store"}'s products`,
      });
      const hash = hashOf(`${xml}\n${JSON.stringify(built.report)}`);
      const fresh =
        feed.builtAt && at.getTime() - feed.builtAt.getTime() < refreshMs;
      if (hash === feed.buildHash) {
        // Nothing changed: only an hour-old build moves its time on.
        if (!fresh)
          await db
            .update(feeds)
            .set({ builtAt: at })
            .where(eq(feeds.id, feed.id));
      } else {
        await db
          .update(feeds)
          .set({
            builtAt: at,
            buildHash: hash,
            xml,
            csv: toCsv(built.rows),
            rowCount: built.counts.rows,
            heldCount: built.counts.held,
            excludedCount: built.counts.excluded,
            report: built.report,
          })
          .where(eq(feeds.id, feed.id));
      }
      if (feed.push && pushOn) await push(feed, built.rows, at);
    }
  }

  /** Sends the rows that changed since the last push to Meta's catalogue. */
  async function push(feed: FeedRow, rows: Record<string, string>[], at: Date) {
    if (!graph) return;
    const hashes = rowHashes(rows);
    const before = feed.pushedRows;
    const requests: CatalogRequest[] = [
      ...rows
        .filter((each) => before[each.id ?? ""] !== hashes[each.id ?? ""])
        .map((each): CatalogRequest => {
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
      ...Object.keys(before)
        .filter((id) => !(id in hashes))
        .map((id): CatalogRequest => ({ method: "DELETE", data: { id } })),
    ];
    if (!requests.length) return;
    try {
      for (let i = 0; i < requests.length; i += pushChunk)
        await graph.itemsBatch(requests.slice(i, i + pushChunk));
      await db
        .update(feeds)
        .set({
          pushedRows: hashes,
          pushedAt: at,
          pushStatus: `Sent ${requests.length} ${requests.length === 1 ? "change" : "changes"} to Meta's catalogue`,
        })
        .where(eq(feeds.id, feed.id));
    } catch (error) {
      const message =
        error instanceof MetaGraphError
          ? error.retryable
            ? `Meta is busy (${error.message}); trying again shortly`
            : `Meta refused the changes: ${error.message}`
          : "Couldn't send the changes to Meta; trying again shortly";
      logger?.warn(
        {
          feedId: feed.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Pushing feed rows to Meta's catalogue failed; the next build retries",
      );
      await db
        .update(feeds)
        .set({ pushStatus: message.slice(0, 300) })
        .where(eq(feeds.id, feed.id));
    }
  }

  /** Builds after an admin's change; a failure is logged, never thrown. */
  async function rebuild(id?: string) {
    try {
      await build(id);
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Building the product feeds failed; the next run retries",
      );
    }
  }

  async function claim(name: string, everyMs: number) {
    const at = now();
    const due = new Date(at.getTime() - everyMs);
    const won = await db
      .insert(schema.jobRuns)
      .values({ name, lastRunAt: at })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: at },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return won.length > 0;
  }

  return {
    pushAvailable: pushOn,

    async list(): Promise<Feed[]> {
      const rows = await db.select().from(feeds).orderBy(asc(feeds.createdAt));
      const fetched = await lastFetches(rows.map((each) => each.id));
      return rows.map((each) => toFeed(each, fetched.get(each.id)));
    },

    async get(id: string): Promise<FeedDetail> {
      let found = await row(id);
      if (!found.builtAt) {
        await build(id);
        found = await row(id);
      }
      const recent = await db
        .select()
        .from(fetches)
        .where(eq(fetches.feedId, id))
        .orderBy(desc(fetches.fetchedAt))
        .limit(feedLimits.fetches);
      const report = reportOf(found);
      // The preview is the feed's own first rows: the CSV, read back.
      const preview = previewRows(found.csv ?? "", feedLimits.preview);
      return {
        feed: toFeed(found, recent[0]?.fetchedAt),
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

    async create(actorId: string, input: FeedInput): Promise<Feed> {
      const data = feedInputSchema.parse(input);
      const [{ count = 0 } = {}] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(feeds);
      if (count >= feedLimits.feeds)
        throw new HTTPException(409, {
          message: `A store can have up to ${feedLimits.feeds} feeds`,
        });
      const id = randomUUID();
      await db.transaction(async (tx) => {
        // The first feed pushes, when there's a catalogue to push to.
        const push = data.push || (count === 0 && pushOn);
        if (push) await tx.update(feeds).set({ push: false });
        await tx.insert(feeds).values({
          id,
          name: data.name,
          token: newToken(),
          rules: data.rules,
          titleTemplate: data.titleTemplate,
          descriptionTemplate: data.descriptionTemplate,
          labels: data.labels,
          push,
          createdBy: actorId,
          updatedBy: actorId,
        });
      });
      await rebuild(id);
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
        rules: rulesOf(before),
        titleTemplate: before.titleTemplate,
        descriptionTemplate: before.descriptionTemplate,
        labels: labelsOf(before),
        push: before.push,
      };
      const data = feedInputSchema.parse({ ...current, ...input });
      await db.transaction(async (tx) => {
        if (data.push && !before.push)
          await tx.update(feeds).set({ push: false });
        await tx
          .update(feeds)
          .set({
            ...data,
            // A feed newly pushing starts from nothing sent.
            ...(data.push && !before.push ? { pushedRows: {} } : {}),
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(feeds.id, id));
      });
      await rebuild(id);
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

    /** The feed's file for a fetch with the right token; null otherwise. */
    async serve(
      id: string,
      token: string,
      format: FeedFormat,
      userAgent: string,
    ): Promise<string | null> {
      if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{32}$/.test(token))
        return null;
      let [found] = await db.select().from(feeds).where(eq(feeds.id, id));
      if (!found || !sameToken(token, found.token)) return null;
      if (!found.builtAt) {
        await build(id);
        [found] = await db.select().from(feeds).where(eq(feeds.id, id));
        if (!found) return null;
      }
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
      return format === "xml" ? (found.xml ?? "") : (found.csv ?? "");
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
      await rebuild();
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
      await rebuild();
      return this.categories();
    },

    rebuild,

    /**
     * The schedule's run (every two minutes): builds what changed, and
     * moves the time on an unchanged feed hourly. One replica at a time.
     */
    async tick() {
      if (!(await claim("feeds:build", 90_000))) return;
      await build();
    },
  };
}

/** The first rows of a built CSV, as field-to-text records. */
export function previewRows(csv: string, limit: number) {
  const lines = parseCsv(csv);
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
      return cells.map((value) => value.replace(/^ (?=[=+\-@])/, ""));
    });
}
