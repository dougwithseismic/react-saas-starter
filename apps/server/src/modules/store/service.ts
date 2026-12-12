/*
 * The store's catalogue (PRD 93, part A): products with options and a
 * variant per combination, categories one level deep, and the store's
 * settings. Admins edit it from Admin → Store; visitors read active
 * products and categories through the pages API (a product's or
 * category's address shows the store's system page with it) and the
 * public list routes the blocks use. Nothing here talks to Stripe.
 */
import {
  type AdminBump,
  type AdminCategory,
  type AdminProduct,
  type AdminProductList,
  type AdminProductRow,
  activationIssues,
  activationMessage,
  adminProductPageSize,
  type BundleItemInput,
  type CategoryCard,
  type categoryInputSchema,
  categoryPath,
  fairUpgradePrice,
  instalmentProblem,
  isAccountKind,
  isListedKind,
  type LockOffer,
  type LockOffers,
  type MediaManifest,
  mediaIdsIn,
  mergeVariants,
  type ProductCourse,
  type ProductData,
  type ProductList,
  type ProductPage,
  type ProductSummary,
  type ProductVariantInput,
  type PublicCategory,
  type PublicProduct,
  type PublicVariant,
  pagePath,
  parseOptionFilter,
  priceRange,
  productInputSchema,
  type productListQuerySchema,
  productPath,
  productSummary,
  type SiteStore,
  type StoreOverview,
  type StorePageKind,
  type StorePagePreview,
  type StoreSettings,
  type StoreSettingsUpdate,
  type StoreSort,
  sampleIdPrefix,
  shopPath,
  storeAddress,
  storeLimits,
  storePageSlugs,
  storeSettingsDefaults,
  storeSettingsSchema,
  unlistedKinds,
  variantInStock,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  like,
  notInArray,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import {
  locksNaming,
  productInLockMessage,
} from "../paywalls/product-locks.js";
import { adminBumpOf, bumpCandidates, bumpColumns } from "./bumps.js";
import {
  adminBundle,
  bundleCandidates,
  bundleResults,
  bundlesHolding,
  bundleVariant,
  inAnyBundle,
  type LoadedItem,
  loadBundles,
  ownedOf,
  paidForOwned,
  publicBundle,
  publicVariantOf,
  resolveItem,
  saveBundleItems,
} from "./bundles.js";
import { liveOwners } from "./cart.js";
import {
  coursePublished,
  createCourseSales,
  freeCourse,
  productCourse,
  unpublishedCourse,
} from "./course-sales.js";
import { createStoreDesigns, productPageTest } from "./designs.js";
import { planOnSale, productPlan } from "./instalments.js";
import { freePage, listedProduct, productPage } from "./page-sales.js";
import { createStoreSamples } from "./samples.js";

const {
  storeProducts: products,
  storeVariants: variants,
  storeCategories: categories,
  storeProductCategories: links,
  storeSettings: settingsTable,
  pages,
} = schema;
type ProductRow = typeof products.$inferSelect;
type VariantRow = typeof variants.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;

const settingsId = "store";
const iso = (value: Date | null) => value?.toISOString() ?? null;
const notFound = (what: "product" | "category") =>
  new HTTPException(404, {
    message:
      what === "product"
        ? "That product doesn't exist"
        : "That category doesn't exist",
  });
// Postgres codes: 23505 is a taken unique value (named by its constraint),
// 23503 a missing reference (a category or product deleted mid-save).
function pgError(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  return cause?.code
    ? cause
    : (error as { code?: string; constraint?: string } | undefined);
}
const slugTaken = (error: unknown, table: "products" | "categories") => {
  const found = pgError(error);
  return (
    found?.code === "23505" && found.constraint === `store_${table}_slug_unique`
  );
};
const missingReference = (error: unknown) => pgError(error)?.code === "23503";
/**
 * A save made from an editor that loaded an older copy: refused rather
 * than written over what someone else saved since.
 */
const stale = (what: "product" | "category") =>
  new HTTPException(409, {
    message: `Someone else saved this ${what}. Reload to see their changes.`,
    cause: { code: "CONFLICT" },
  });
const changedSince = (base: string | undefined, updatedAt: Date) =>
  !!base && new Date(base).getTime() !== updatedAt.getTime();
const categoryGone = () =>
  new HTTPException(400, {
    message: "One of its categories was deleted. Reload and try again.",
  });
const productGone = () =>
  new HTTPException(400, {
    message: "One of its products was deleted. Reload and try again.",
  });
/**
 * The time a save writes, taken once its rows are locked: never before the
 * last save of any of them (`rows`, as they were read under the lock), so
 * updatedAt only moves forward and a copy from before always looks stale.
 */
const savedAt = (...rows: { updatedAt: Date }[]) =>
  new Date(
    Math.max(Date.now(), ...rows.map((row) => row.updatedAt.getTime() + 1)),
  );
/** The ids in one list or the other but not both: links added or taken out. */
const linkChanges = (had: string[], wanted: string[]) => [
  ...new Set([
    ...had.filter((each) => !wanted.includes(each)),
    ...wanted.filter((each) => !had.includes(each)),
  ]),
];
/** A stored variant as mergeVariants takes it. */
const storedVariant = (row: VariantRow): ProductVariantInput => ({
  id: row.id,
  options: row.options,
  sku: row.sku,
  price: row.price,
  compareAtPrice: row.compareAtPrice,
  stock: row.stock,
  weight: row.weight,
  image: row.image,
  available: row.available,
});

export type StoreDeps = {
  /** Library images' sizes and placeholders by id (PRD 75), for the lists. */
  manifestOf?: (ids: string[]) => Promise<MediaManifest>;
  /** Whether checkout is on (part B), so product pages offer the cart. */
  checkout?: () => boolean;
};

/** Checkout is on once Stripe has its keys + publishable key, or an MoR adapter is active (PRD 181). */
export const checkoutOn = (
  billing: { storeGateway: unknown },
  env: {
    STRIPE_PUBLISHABLE_KEY?: string | undefined;
    PAYMENT_PROVIDER?: string | undefined;
  },
) => {
  const isMor =
    env.PAYMENT_PROVIDER === "paddle" ||
    env.PAYMENT_PROVIDER === "lemonsqueezy" ||
    env.PAYMENT_PROVIDER === "whop";
  if (isMor) return Boolean(billing.storeGateway);
  return Boolean(billing.storeGateway && env.STRIPE_PUBLISHABLE_KEY);
};

/** The store's settings, or the defaults before any are saved. */
export async function readStoreSettings(db: Database): Promise<StoreSettings> {
  const [row] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.id, settingsId));
  if (!row) return storeSettingsDefaults;
  const parsed = storeSettingsSchema.safeParse(row);
  return parsed.success ? parsed.data : storeSettingsDefaults;
}

export function createStore(db: Database, deps: StoreDeps = {}) {
  /**
   * How buying works, for a product's page and a product shown anywhere:
   * checkout on, or off with the basket and a labelled preview (PRD 104).
   */
  const buying = (saved: StoreSettings) => {
    const checkout = deps.checkout?.() ?? false;
    return { checkout, checkoutPreview: !checkout && saved.checkoutPreview };
  };
  // The site template's sample products (PRD 98).
  const samples = createStoreSamples(db);
  // Product and category designs (PRD 156, part A2).
  const designs = createStoreDesigns(db);
  /** The untouched samples, read only when a list shows a sample id. */
  const samplesAmong = (ids: string[]) =>
    ids.some((id) => id.startsWith(sampleIdPrefix))
      ? samples.untouched()
      : Promise.resolve(null);

  const settings = () => readStoreSettings(db);

  /** What every store page carries: the currency, tax and how buying works. */
  async function storeBase() {
    const saved = await settings();
    return {
      currency: saved.currency,
      pricesIncludeTax: saved.pricesIncludeTax,
      ...buying(saved),
    };
  }

  /** A product's store page: a draft's, which only admins see, says so. */
  async function productPageStore(
    row: ProductRow,
    base: Awaited<ReturnType<typeof storeBase>>,
  ): Promise<SiteStore> {
    return {
      kind: "product",
      ...base,
      product: await publicProduct(row),
      ...(row.status !== "active" ? { preview: true } : {}),
    };
  }

  async function variantsOf(ids: string[]) {
    const byProduct = new Map<string, VariantRow[]>();
    if (!ids.length) return byProduct;
    const rows = await db
      .select()
      .from(variants)
      .where(inArray(variants.productId, ids))
      .orderBy(asc(variants.position));
    for (const row of rows) {
      const list = byProduct.get(row.productId) ?? [];
      list.push(row);
      byProduct.set(row.productId, list);
    }
    return byProduct;
  }

  function adminProduct(
    row: ProductRow,
    rows: VariantRow[],
    categoryIds: string[],
    items?: LoadedItem[],
    course?: ProductCourse,
    page?: ProductPage,
    bump?: AdminBump | null,
  ): AdminProduct {
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      status: row.status as AdminProduct["status"],
      kind: row.kind as AdminProduct["kind"],
      media: row.media,
      price: row.price,
      compareAtPrice: row.compareAtPrice,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      shareImage: row.shareImage,
      tags: row.tags,
      options: row.options,
      variants: rows.map((variant) => ({
        id: variant.id,
        options: variant.options,
        sku: variant.sku,
        price: variant.price,
        compareAtPrice: variant.compareAtPrice,
        stock: variant.stock,
        weight: variant.weight,
        image: variant.image,
        available: variant.available,
      })),
      trackStock: row.trackStock,
      sellWhenOut: row.sellWhenOut,
      categoryIds,
      download: row.download,
      upgradeFloor: row.upgradeFloor,
      instalments: productPlan(row),
      suggestion:
        row.suggestedDescription !== null && row.suggestedAt
          ? {
              description: row.suggestedDescription,
              at: row.suggestedAt.toISOString(),
            }
          : null,
      ...(items ? { bundle: adminBundle(items) } : {}),
      ...(course ? { course } : {}),
      ...(page ? { page } : {}),
      ...(bump === undefined ? {} : { bump }),
      designId: row.designId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      publishedAt: iso(row.publishedAt),
    };
  }

  async function findProduct(id: string) {
    const [row] = await db.select().from(products).where(eq(products.id, id));
    if (!row) throw notFound("product");
    const [rows, linked, bundles, course, page, bump, tested] =
      await Promise.all([
        variantsOf([id]).then((map) => map.get(id) ?? []),
        db
          .select({ categoryId: links.categoryId })
          .from(links)
          .where(eq(links.productId, id)),
        row.kind === "bundle" ? loadBundles(db, [id]) : null,
        productCourse(db, row.courseId),
        productPage(db, row.pageId),
        adminBumpOf(db, row),
        db
          .select({ id: schema.experiments.id })
          .from(schema.experiments)
          .where(productPageTest(id))
          .limit(1),
      ]);
    return {
      ...adminProduct(
        row,
        rows,
        linked.map((link) => link.categoryId),
        bundles ? (bundles.get(id) ?? []) : undefined,
        course,
        page,
        bump,
      ),
      inPageTest: tested.length > 0,
    };
  }

  /** Bundles' items, for those of these products that are bundles (part D1). */
  const bundlesAmong = (rows: ProductRow[]) =>
    loadBundles(
      db,
      rows.filter((row) => row.kind === "bundle").map((row) => row.id),
    );

  /**
   * A product's variants as its page and cards show them: a bundle's one
   * is in stock when its items are.
   */
  const shownVariants = (
    row: ProductRow,
    rows: VariantRow[],
    items: LoadedItem[] | undefined,
  ): PublicVariant[] =>
    rows.map((variant) =>
      items
        ? bundleVariant(row, variant, items)
        : publicVariantOf(row, variant),
    );

  /**
   * A product as a card shows it (productSummary). A bundle whose items
   * need picking has no quick add: its page has the pickers.
   */
  const summary = (
    row: ProductRow,
    rows: VariantRow[],
    items?: LoadedItem[],
  ): ProductSummary => {
    const card = productSummary(row, shownVariants(row, rows, items));
    return items?.some((loaded) => resolveItem(loaded, undefined).choosable)
      ? { ...card, variantId: null }
      : card;
  };

  /** The active categories a product is in: under a parent first, for its trail. */
  async function categoriesOf(productId: string) {
    const rows = await db
      .select({ category: categories })
      .from(links)
      .innerJoin(categories, eq(categories.id, links.categoryId))
      .where(
        and(eq(links.productId, productId), eq(categories.status, "active")),
      )
      .orderBy(asc(categories.position));
    const parents = await parentsOf(rows.map((row) => row.category));
    return rows
      .map((row) => row.category)
      .sort((a, b) => Number(!!b.parentId) - Number(!!a.parentId))
      .map((category) => {
        const parent = category.parentId
          ? parents.get(category.parentId)
          : undefined;
        return {
          id: category.id,
          slug: category.slug,
          title: category.title,
          parent: parent ? { slug: parent.slug, title: parent.title } : null,
        };
      });
  }

  async function parentsOf(rows: CategoryRow[]) {
    const ids = [
      ...new Set(rows.map((row) => row.parentId).filter(Boolean)),
    ] as string[];
    const map = new Map<string, CategoryRow>();
    if (!ids.length) return map;
    for (const row of await db
      .select()
      .from(categories)
      .where(and(inArray(categories.id, ids), eq(categories.status, "active"))))
      map.set(row.id, row);
    return map;
  }

  async function publicProduct(row: ProductRow): Promise<PublicProduct> {
    const bundle = row.kind === "bundle";
    const [rows, inCategories, items, holding, course] = await Promise.all([
      variantsOf([row.id]).then((map) => map.get(row.id) ?? []),
      categoriesOf(row.id),
      bundle
        ? loadBundles(db, [row.id]).then((map) => map.get(row.id) ?? [])
        : undefined,
      bundle ? [] : bundlesHolding(db, row),
      productCourse(db, row.courseId),
    ]);
    // A course's product sells only while the course is on the site.
    const shown = shownVariants(row, rows, items).map((variant) =>
      row.kind === "course" && !course?.published
        ? { ...variant, available: false }
        : variant,
    );
    // Its payment plan (PRD 126), at the price it sells for now.
    const [only] = shown;
    const plan =
      shown.length === 1 && only
        ? planOnSale(row, only.price ?? row.price)
        : null;
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      kind: row.kind as PublicProduct["kind"],
      status: row.status as PublicProduct["status"],
      media: row.media,
      price: row.price,
      compareAtPrice: row.compareAtPrice,
      options: row.options,
      variants: shown,
      tags: row.tags,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      shareImage: row.shareImage,
      sellWhenOut: row.sellWhenOut,
      categories: inCategories,
      ...(items ? { bundle: publicBundle(items) } : {}),
      ...(course ? { course } : {}),
      ...(plan ? { instalments: plan } : {}),
      ...(holding.length ? { inBundles: holding } : {}),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Active products in each category, counting the categories under it. */
  async function counts() {
    const rows = await db
      .select({
        categoryId: links.categoryId,
        productId: links.productId,
      })
      .from(links)
      .innerJoin(products, eq(products.id, links.productId))
      .where(eq(products.status, "active"));
    const all = await db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    const parentOf = new Map(all.map((row) => [row.id, row.parentId]));
    const sets = new Map<string, Set<string>>();
    const add = (categoryId: string, productId: string) => {
      const set = sets.get(categoryId) ?? new Set();
      set.add(productId);
      sets.set(categoryId, set);
    };
    for (const row of rows) {
      add(row.categoryId, row.productId);
      const parent = parentOf.get(row.categoryId);
      if (parent) add(parent, row.productId);
    }
    return (id: string) => sets.get(id)?.size ?? 0;
  }

  function card(row: CategoryRow, size: (id: string) => number): CategoryCard {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      image: row.image,
      parentId: row.parentId,
      count: size(row.id),
    };
  }

  async function publicCategory(row: CategoryRow): Promise<PublicCategory> {
    const [size, children, parents] = await Promise.all([
      counts(),
      db
        .select()
        .from(categories)
        .where(
          and(eq(categories.parentId, row.id), eq(categories.status, "active")),
        )
        .orderBy(asc(categories.position), asc(categories.title)),
      parentsOf([row]),
    ]);
    const parent = row.parentId ? parents.get(row.parentId) : undefined;
    return {
      ...card(row, size),
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      sort: row.sort as StoreSort,
      parent: parent ? { slug: parent.slug, title: parent.title } : null,
      children: children.map((child) => card(child, size)),
    };
  }

  async function manifest(value: unknown) {
    if (!deps.manifestOf) return undefined;
    const ids = mediaIdsIn(value);
    if (!ids.length) return undefined;
    const entries = await deps.manifestOf(ids);
    return Object.keys(entries).length ? entries : undefined;
  }

  /**
   * Pages at a store address (/shop, /shop/…, /products/…), made before
   * the store reserved them. Each shows there instead of the store.
   */
  async function shadowingPages() {
    const rows = await db
      .select({ id: pages.id, slug: pages.slug, title: pages.title })
      .from(pages)
      .where(
        or(
          eq(pages.slug, shopPath.slice(1)),
          like(pages.slug, "shop/%"),
          like(pages.slug, "products/%"),
        ),
      )
      .orderBy(asc(pages.slug));
    return rows.filter((row) => storeAddress(pagePath(row.slug)) !== null);
  }

  /** The products a list draws from, in the source's own order. */
  async function sourceOf(
    query: z.output<typeof productListQuerySchema>,
  ): Promise<{ rows: ProductRow[]; sort: StoreSort }> {
    const active = listedProduct;
    const limit = storeLimits.source;
    if (query.source === "category" && query.category) {
      const [category] = await db
        .select()
        .from(categories)
        .where(
          and(
            eq(categories.id, query.category),
            eq(categories.status, "active"),
          ),
        );
      if (!category) return { rows: [], sort: "newest" };
      const children = await db
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.parentId, category.id),
            eq(categories.status, "active"),
          ),
        )
        .orderBy(asc(categories.position));
      const ids = [category.id, ...children.map((child) => child.id)];
      const rows = await db
        .select({ product: products, categoryId: links.categoryId })
        .from(links)
        .innerJoin(products, eq(products.id, links.productId))
        .where(and(inArray(links.categoryId, ids), active))
        .orderBy(asc(links.position), desc(products.createdAt))
        .limit(limit * 2);
      // Its own products first in its order, then the ones under it.
      const rank = new Map(ids.map((id, index) => [id, index]));
      const seen = new Set<string>();
      const ordered = rows
        .sort(
          (a, b) =>
            (rank.get(a.categoryId) ?? 0) - (rank.get(b.categoryId) ?? 0),
        )
        .map((row) => row.product)
        .filter((row) => !seen.has(row.id) && !!seen.add(row.id));
      return {
        rows: ordered.slice(0, limit),
        sort: category.sort as StoreSort,
      };
    }
    if (query.source === "picked") {
      const ids = (query.ids ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, storeLimits.picked);
      if (!ids.length) return { rows: [], sort: "manual" };
      const rows = await db
        .select()
        .from(products)
        .where(and(inArray(products.id, ids), active));
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        rows: ids.flatMap((id) => byId.get(id) ?? []),
        sort: "manual",
      };
    }
    if (query.source === "tags") {
      const tags = (query.tags ?? "")
        .split(",")
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, storeLimits.tags);
      if (!tags.length) return { rows: [], sort: "newest" };
      const rows = await db
        .select()
        .from(products)
        .where(
          and(
            active,
            sql`exists (select 1 from jsonb_array_elements_text(${products.tags}) as tag where lower(tag) in (${sql.join(
              tags.map((tag) => sql`${tag}`),
              sql`, `,
            )}))`,
          ),
        )
        .orderBy(desc(products.createdAt))
        .limit(limit);
      return { rows, sort: "newest" };
    }
    const rows = await db
      .select()
      .from(products)
      .where(active)
      .orderBy(desc(products.createdAt))
      .limit(limit);
    return { rows, sort: "newest" };
  }

  // A course sold alone (PRD 99, part C1), from its page in Admin → Courses.
  const courseSales = createCourseSales(db, {
    currency: async () => (await settings()).currency,
    buying: async () => buying(await settings()),
  });

  return {
    settings,
    designs,
    courseSale: courseSales.adminSale,
    sellCourse: courseSales.sell,
    publicCourseSale: courseSales.publicSale,

    /**
     * What a "Bought a product" paywall offers (PRD 94, part C): each of
     * its products on sale, in the lock's order, with its price and the
     * variant Buy adds. A product whose options or bundle items the buyer
     * picks has no variant here: Buy opens its page. A course or a page
     * sells only while it's on the site. Public: it's what a shop shows.
     */
    async lockOffers(ids: string[]): Promise<LockOffers> {
      if (!ids.length) return { offers: [] };
      const [rows, saved] = await Promise.all([
        db
          .select()
          .from(products)
          .where(and(inArray(products.id, ids), eq(products.status, "active"))),
        settings(),
      ]);
      const [byProduct, liveOf] = await Promise.all([
        variantsOf(rows.map((row) => row.id)),
        liveOwners(db, rows),
      ]);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const offers = ids.flatMap((id): LockOffer[] => {
        const row = byId.get(id);
        if (!row || liveOf(row) === false) return [];
        const list = (byProduct.get(row.id) ?? []).filter(
          (variant) => variant.available,
        );
        const price = priceRange(row, list)?.min ?? row.price;
        if (price === null || !list.length) return [];
        const single =
          row.kind !== "bundle" &&
          row.options.length === 0 &&
          list.length === 1;
        return [
          {
            productId: row.id,
            title: row.title,
            kind: row.kind as LockOffer["kind"],
            slug: isListedKind(row.kind) ? row.slug : null,
            image: row.media[0]?.src ?? null,
            price,
            compareAtPrice: single
              ? (list[0]?.compareAtPrice ?? row.compareAtPrice)
              : null,
            currency: saved.currency,
            variantId: single ? (list[0]?.id ?? null) : null,
            needsAccount: isAccountKind(row.kind),
            ...buying(saved),
          },
        ];
      });
      return { offers };
    },

    async saveSettings(input: StoreSettingsUpdate) {
      const at = new Date();
      // Left out (a client from before the preview, PRD 104, or before
      // invoices, PRD 147 part C3): kept as it is.
      const saved = await settings();
      const next: StoreSettings = {
        ...input,
        checkoutPreview: input.checkoutPreview ?? saved.checkoutPreview,
        invoiceName: input.invoiceName ?? saved.invoiceName,
        invoiceAddress: input.invoiceAddress ?? saved.invoiceAddress,
        taxNumber: input.taxNumber ?? saved.taxNumber,
        invoiceNote: input.invoiceNote ?? saved.invoiceNote,
        collectTaxIds: input.collectTaxIds ?? saved.collectTaxIds,
      };
      await db
        .insert(settingsTable)
        .values({ id: settingsId, ...next, updatedAt: at })
        .onConflictDoUpdate({
          target: settingsTable.id,
          set: { ...next, updatedAt: at },
        });
      return settings();
    },

    async overview(): Promise<StoreOverview> {
      const slugs = Object.values(storePageSlugs);
      const [
        saved,
        systemPages,
        [productCount],
        [activeCount],
        [catCount],
        shadowing,
        productLive,
        categoryLive,
      ] = await Promise.all([
        settings(),
        db
          .select({ id: pages.id, slug: pages.slug })
          .from(pages)
          .where(inArray(pages.slug, slugs)),
        db.select({ value: count() }).from(products),
        db
          .select({ value: count() })
          .from(products)
          .where(eq(products.status, "active")),
        db.select({ value: count() }).from(categories),
        shadowingPages(),
        designs.product.defaultLive(),
        designs.category.defaultLive(),
      ]);
      // Published: its default design is live (PRD 156, part A2), the page
      // the store's products or categories are drawn with.
      const live = { product: productLive, category: categoryLive };
      const untouched = await samples.untouched();
      return {
        settings: saved,
        samples: {
          products: untouched.products.size,
          categories: untouched.categories.size,
        },
        shadowingPages: shadowing.map((page) => ({
          ...page,
          path: pagePath(page.slug),
        })),
        pages: (["product", "category"] as const).map((kind) => {
          const found = systemPages.find(
            (page) => page.slug === storePageSlugs[kind],
          );
          return {
            kind,
            slug: storePageSlugs[kind],
            id: found?.id ?? null,
            published: !!found && live[kind],
          };
        }),
        counts: {
          products: productCount?.value ?? 0,
          active: activeCount?.value ?? 0,
          categories: catCount?.value ?? 0,
        },
      };
    },

    // --- Products (admin) ---------------------------------------------

    async listProducts(query: {
      q?: string;
      status?: AdminProduct["status"];
      category?: string;
      page: number;
    }): Promise<AdminProductList> {
      const conditions = [];
      if (query.q) {
        const term = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
        conditions.push(
          or(
            ilike(products.title, term),
            ilike(products.slug, term),
            sql`exists (select 1 from ${variants} where ${variants.productId} = ${products.id} and ${variants.sku} ilike ${term})`,
          ),
        );
      }
      if (query.category)
        conditions.push(
          sql`exists (select 1 from ${links} where ${links.productId} = ${products.id} and ${links.categoryId} = ${query.category})`,
        );
      const matching = conditions.length ? and(...conditions) : undefined;
      const where = query.status
        ? and(matching, eq(products.status, query.status))
        : matching;
      // One category's products come all at once, in its own order, for
      // the category's editor to arrange.
      const pageSize = query.category
        ? storeLimits.source
        : adminProductPageSize;
      const order = query.category
        ? [
            asc(
              sql`(select ${links.position} from ${links} where ${links.productId} = ${products.id} and ${links.categoryId} = ${query.category})`,
            ),
            asc(products.id),
          ]
        : [desc(products.updatedAt), asc(products.id)];
      const [rows, totals] = await Promise.all([
        db
          .select()
          .from(products)
          .where(where)
          .orderBy(...order)
          .limit(pageSize)
          .offset((query.page - 1) * pageSize),
        db
          .select({ status: products.status, value: count() })
          .from(products)
          .where(matching)
          .groupBy(products.status),
      ]);
      const [byProduct, untouched, bundles] = await Promise.all([
        variantsOf(rows.map((row) => row.id)),
        samplesAmong(rows.map((row) => row.id)),
        bundlesAmong(rows),
      ]);
      const tally = (status: string) =>
        totals.find((row) => row.status === status)?.value ?? 0;
      const all = totals.reduce((sum, row) => sum + row.value, 0);
      return {
        items: rows.map((row): AdminProductRow => {
          const list = byProduct.get(row.id) ?? [];
          const range = priceRange(row, list);
          return {
            id: row.id,
            title: row.title,
            slug: row.slug,
            status: row.status as AdminProductRow["status"],
            kind: row.kind as AdminProductRow["kind"],
            cover: row.media[0]?.src ?? null,
            minPrice: range?.min ?? row.price,
            maxPrice: range?.max ?? row.price,
            variants: list.length,
            stock: row.trackStock
              ? list.reduce((sum, variant) => sum + variant.stock, 0)
              : null,
            issues: activationIssues({
              ...row,
              variants: list,
              bundleItems: bundles.get(row.id),
            }),
            updatedAt: row.updatedAt.toISOString(),
            ...(untouched?.products.has(row.id) ? { sample: true } : {}),
          };
        }),
        total: query.status ? tally(query.status) : all,
        pageSize,
        counts: {
          all,
          draft: tally("draft"),
          active: tally("active"),
          archived: tally("archived"),
        },
      };
    },

    product: findProduct,

    async createProduct(
      actorId: string,
      input: { title: string; slug: string },
    ) {
      const id = crypto.randomUUID();
      const at = new Date();
      try {
        await db.transaction(async (tx) => {
          await tx.insert(products).values({
            id,
            title: input.title,
            slug: input.slug,
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          });
          // A product without options sells as its one variant.
          await tx.insert(variants).values({
            id: crypto.randomUUID(),
            productId: id,
            position: 0,
            createdAt: at,
            updatedAt: at,
          });
        });
      } catch (error) {
        if (slugTaken(error, "products"))
          throw new HTTPException(409, {
            message: `Another product already uses /products/${input.slug}`,
          });
        throw error;
      }
      return findProduct(id);
    },

    /**
     * A draft product an agent started (PRD 93, part C), with its words,
     * price and tags. It's a draft, so it's on sale only once a person
     * adds a cover and publishes it from Admin → Store.
     */
    async draftProduct(
      actorId: string,
      input: {
        title: string;
        slug: string;
        description: string;
        kind: AdminProduct["kind"];
        price: number | null;
        tags: string[];
        /** A bundle's items (part D1), checked as the editor's are. */
        bundleItems?: BundleItemInput[];
        /** A bundle's fair upgrade price floor (part D2); null is off. */
        upgradeFloor?: number | null;
      },
    ) {
      if (
        isAccountKind(input.kind) ||
        input.kind === "ticket" ||
        input.kind === "booking"
      )
        throw new HTTPException(400, {
          message:
            "Pages, courses, tickets and bookings go on sale from their own settings, not as a new product",
        });
      const id = crypto.randomUUID();
      const at = new Date();
      try {
        await db.transaction(async (tx) => {
          await tx.insert(products).values({
            id,
            title: input.title,
            slug: input.slug,
            description: input.description,
            kind: input.kind,
            price: input.price,
            tags: [...new Set(input.tags)],
            upgradeFloor:
              input.kind === "bundle" ? (input.upgradeFloor ?? null) : null,
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          });
          await tx.insert(variants).values({
            id: crypto.randomUUID(),
            productId: id,
            position: 0,
            createdAt: at,
            updatedAt: at,
          });
          if (input.kind === "bundle")
            await saveBundleItems(tx, id, input.bundleItems ?? []);
        });
      } catch (error) {
        if (slugTaken(error, "products"))
          throw new HTTPException(409, {
            message: `Another product already uses /products/${input.slug}`,
          });
        throw error;
      }
      return findProduct(id);
    },

    /** How the bundles have sold (part D1): for the agents' bundle_results. */
    bundleResults: (input: { days: number; bundleId?: string }) =>
      bundleResults(db, input),

    /**
     * A description an agent drafted for a product (PRD 93, part C): kept
     * beside the product's own until a person uses or dismisses it, so
     * nothing a visitor reads changes. A newer one replaces it.
     */
    async suggestDescription(id: string, description: string) {
      const [row] = await db
        .update(products)
        .set({ suggestedDescription: description, suggestedAt: new Date() })
        .where(eq(products.id, id))
        .returning({ id: products.id });
      if (!row) throw notFound("product");
      return findProduct(id);
    },

    async dismissSuggestion(id: string) {
      const [row] = await db
        .update(products)
        .set({ suggestedDescription: null, suggestedAt: null })
        .where(eq(products.id, id))
        .returning({ id: products.id });
      if (!row) throw notFound("product");
      return findProduct(id);
    },

    /**
     * Saves the whole product: a variant per combination of its options
     * (see mergeVariants: each keeps its id, SKU, prices and stock), the
     * categories it's in, and its status, which can only be active with a
     * price and a cover image. The product and its variants are read and
     * locked first, so two saves at once go one after the other, and one
     * made from an older copy (`baseUpdatedAt`) is refused with CONFLICT.
     *
     * A category whose list it joins or leaves counts as saved too (its
     * updatedAt moves), so a category editor holding the old list can't
     * undo this. Locks go categories first, then products, in id order,
     * the same as category saves take them, so the two never deadlock.
     */
    async saveProduct(actorId: string, id: string, raw: unknown) {
      const parsed = productInputSchema.safeParse(raw);
      if (!parsed.success)
        throw new HTTPException(400, {
          message: parsed.error.issues[0]?.message ?? "Check the product",
        });
      const input: ProductData = parsed.data;
      const categoryIds = [...new Set(input.categoryIds)];
      try {
        await db.transaction(async (tx) => {
          // The categories this save adds it to or takes it out of, locked
          // before the product.
          const before = await tx
            .select({ categoryId: links.categoryId })
            .from(links)
            .where(eq(links.productId, id));
          const touched = linkChanges(
            before.map((link) => link.categoryId),
            categoryIds,
          );
          const lockedCategories = touched.length
            ? await tx
                .select({ id: categories.id, updatedAt: categories.updatedAt })
                .from(categories)
                .where(inArray(categories.id, touched))
                .orderBy(asc(categories.id))
                .for("no key update")
            : [];
          // No key update: a category saved at the same time can still
          // link to it (that only needs a key share).
          const [existing] = await tx
            .select()
            .from(products)
            .where(eq(products.id, id))
            .for("no key update");
          if (!existing) throw notFound("product");
          // Stale before gone: deleting a category it was in moved its
          // updatedAt, so an editor still holding that category reloads.
          if (changedSince(input.baseUpdatedAt, existing.updatedAt))
            throw stale("product");
          if (
            categoryIds.some(
              (cat) =>
                touched.includes(cat) &&
                !lockedCategories.some((row) => row.id === cat),
            )
          )
            throw categoryGone();
          const current = await tx
            .select()
            .from(variants)
            .where(eq(variants.productId, id))
            .orderBy(asc(variants.position))
            .for("update");
          const at = savedAt(existing, ...lockedCategories);
          const known = new Set(current.map((variant) => variant.id));
          // A bundle (part D1) sells as one variant at its own price, with
          // no options, file, stock or compare-at price of its own.
          const bundle = input.kind === "bundle";
          if (
            bundle &&
            existing.kind !== "bundle" &&
            (await inAnyBundle(tx, id))
          )
            throw new HTTPException(400, {
              message:
                "It's an item in a bundle, so it can't be a bundle itself: take it out of that bundle first",
            });
          // A course product (PRD 99, part C1) is made from its course's
          // page and stays one; it sells as one variant at the product's
          // price, like a bundle, and is on sale only while its course is
          // published.
          if (existing.courseId) input.kind = "course";
          else if (input.kind === "course")
            throw new HTTPException(400, {
              message:
                "A course goes on sale from its own page: open it in Admin → Courses and turn on Sell in the store",
            });
          // A page's own product (PRD 94, part C) is made from the page's
          // Access settings and stays one, sold the same way as a course.
          if (existing.pageId) input.kind = "page";
          else if (input.kind === "page")
            throw new HTTPException(400, {
              message:
                "A page goes on sale from its own Access settings: open it in the editor and choose Pay to unlock",
            });
          // A booking type's product (PRD 153): set from Admin → Bookings.
          if (existing.kind === "booking" || input.kind === "booking")
            throw new HTTPException(400, {
              message:
                "A booking type's price is set in Admin → Bookings: open the booking type there",
            });
          // An event's tickets (PRD 147, part B): its tiers are set from
          // the event's Tickets tab, never from the store's product editor.
          if (existing.eventId || input.kind === "ticket")
            throw new HTTPException(400, {
              message:
                "An event's tickets are set from its Tickets tab: open the event in Admin → Events",
            });
          const once = isAccountKind(input.kind);
          if (once && input.price !== null && input.price <= 0)
            throw input.kind === "page" ? freePage() : freeCourse();
          // Its order bump (PRD 126, part A1), checked as it's saved. A
          // page is bought from its own paywall, so it offers none.
          const bump = await bumpColumns(
            tx,
            id,
            input.kind === "page" ? null : input.bump,
          );
          if (bundle || once) {
            input.options = [];
            input.trackStock = false;
            input.sellWhenOut = false;
            input.download = "";
          }
          // A bundle's "was" is what its items cost separately, never typed.
          if (bundle) input.compareAtPrice = null;
          // Ids that aren't this product's start afresh.
          const sent = input.variants
            .map((variant) =>
              variant.id && !known.has(variant.id)
                ? { ...variant, id: undefined }
                : variant,
            )
            .map((variant) =>
              bundle || once
                ? {
                    ...variant,
                    options: [],
                    price: null,
                    compareAtPrice: null,
                    available: true,
                  }
                : variant,
            )
            .slice(0, bundle || once ? 1 : undefined);
          const next = mergeVariants(input.options, sent, {
            options: existing.options,
            variants: current.map(storedVariant),
          });
          // Its items: the ones sent, else the ones it has; none unless
          // it's a bundle.
          if (bundle && input.bundleItems)
            await saveBundleItems(tx, id, input.bundleItems);
          else if (!bundle && existing.kind === "bundle")
            await saveBundleItems(tx, id, []);
          const itemCount = bundle
            ? ((
                await tx
                  .select({ value: count() })
                  .from(schema.storeBundleItems)
                  .where(eq(schema.storeBundleItems.bundleId, id))
              )[0]?.value ?? 0)
            : 0;
          if (input.status === "active") {
            const issues = activationIssues({
              ...input,
              variants: next,
              ...(bundle ? { bundleItems: new Array(itemCount) } : {}),
            });
            if (issues.length)
              throw new HTTPException(400, {
                message: activationMessage(issues),
              });
            if (
              existing.courseId &&
              existing.status !== "active" &&
              !(await coursePublished(tx, existing.courseId))
            )
              throw unpublishedCourse();
          }
          // Its payment plan (PRD 126): the one sent, else the one it has,
          // checked against what it is now.
          const plan =
            input.instalments === undefined
              ? productPlan(existing)
              : input.instalments;
          const planIssue = instalmentProblem(plan, {
            kind: input.kind,
            variants: next.length,
            price:
              next.length === 1 ? (next[0]?.price ?? input.price) : input.price,
          });
          if (planIssue) throw new HTTPException(400, { message: planIssue });
          await tx
            .update(products)
            .set({
              title: input.title,
              slug: input.slug,
              description: input.description,
              status: input.status,
              kind: input.kind,
              media: input.media,
              price: input.price,
              compareAtPrice: input.compareAtPrice,
              seoTitle: input.seoTitle,
              seoDescription: input.seoDescription,
              shareImage: input.shareImage,
              tags: [...new Set(input.tags)],
              options: input.options,
              trackStock: input.trackStock,
              sellWhenOut: input.sellWhenOut,
              ...(input.download === undefined
                ? {}
                : { download: input.download }),
              // A bundle's fair upgrade price (part D2): only a bundle's.
              ...(input.upgradeFloor === undefined && bundle
                ? {}
                : {
                    upgradeFloor: bundle ? (input.upgradeFloor ?? null) : null,
                  }),
              ...bump,
              instalments: plan?.payments ?? null,
              instalmentPrice: plan?.price ?? null,
              // Using an agent's suggested description settles it.
              ...(existing.suggestedDescription !== null &&
              input.description === existing.suggestedDescription
                ? { suggestedDescription: null, suggestedAt: null }
                : {}),
              updatedBy: actorId,
              updatedAt: at,
              publishedAt:
                input.status === "active" && !existing.publishedAt
                  ? at
                  : existing.publishedAt,
            })
            .where(eq(products.id, id));
          const kept = next
            .map((variant) => variant.id)
            .filter((value): value is string => !!value);
          await tx
            .delete(variants)
            .where(
              kept.length
                ? and(eq(variants.productId, id), notInArray(variants.id, kept))
                : eq(variants.productId, id),
            );
          for (const [position, variant] of next.entries()) {
            const values = {
              position,
              options: variant.options,
              sku: variant.sku,
              price: variant.price,
              compareAtPrice: variant.compareAtPrice,
              stock: variant.stock,
              weight: variant.weight,
              image: variant.image || null,
              available: variant.available,
              updatedAt: at,
            };
            if (variant.id) {
              // Sales take stock without touching the product, so an editor
              // opened before one still saves: its stock change applies to
              // what's there now, and an unchanged figure writes nothing.
              const base = variant.baseStock;
              const { stock: _typed, ...rest } = values;
              const stock =
                base === undefined
                  ? { stock: variant.stock }
                  : variant.stock === base
                    ? {}
                    : {
                        stock: sql<number>`least(greatest(${variants.stock} + ${variant.stock - base}, 0), ${storeLimits.stock})`,
                      };
              const updated = await tx
                .update(variants)
                .set({ ...rest, ...stock })
                .where(
                  and(eq(variants.id, variant.id), eq(variants.productId, id)),
                )
                .returning({ id: variants.id });
              // Locked above, so this can't happen; if it does, nothing
              // of the save is kept.
              if (updated.length !== 1)
                throw new HTTPException(409, {
                  message:
                    "One of its variants changed while saving. Reload and try again.",
                  cause: { code: "CONFLICT" },
                });
            } else
              await tx.insert(variants).values({
                id: crypto.randomUUID(),
                productId: id,
                createdAt: at,
                ...values,
              });
          }
          // Its categories: new ones put it last in their order. Read
          // again now it's locked: a category save that changed them in
          // between also moved its updatedAt, so only a save without
          // baseUpdatedAt gets here with a change it didn't lock for.
          const linked = await tx
            .select({ categoryId: links.categoryId })
            .from(links)
            .where(eq(links.productId, id));
          const had = new Set(linked.map((link) => link.categoryId));
          const changed = linkChanges([...had], categoryIds);
          if (changed.some((cat) => !touched.includes(cat)))
            throw new HTTPException(409, {
              message:
                "Its categories changed while saving. Reload and try again.",
              cause: { code: "CONFLICT" },
            });
          if (changed.length)
            await tx
              .update(categories)
              .set({ updatedAt: at })
              .where(inArray(categories.id, changed));
          const gone = [...had].filter((cat) => !categoryIds.includes(cat));
          if (gone.length)
            await tx
              .delete(links)
              .where(
                and(eq(links.productId, id), inArray(links.categoryId, gone)),
              );
          for (const categoryId of categoryIds.filter((cat) => !had.has(cat))) {
            const [last] = await tx
              .select({
                value: sql<number>`coalesce(max(${links.position}), -1)`,
              })
              .from(links)
              .where(eq(links.categoryId, categoryId));
            await tx
              .insert(links)
              .values({
                productId: id,
                categoryId,
                position: Number(last?.value ?? -1) + 1,
              })
              .onConflictDoNothing();
          }
        });
      } catch (error) {
        if (slugTaken(error, "products"))
          throw new HTTPException(409, {
            message: `Another product already uses /products/${input.slug}`,
          });
        if (missingReference(error)) throw categoryGone();
        throw error;
      }
      return findProduct(id);
    },

    /** What the bundle editor's search finds to add (part D1). */
    bundleCandidates: (q: string | undefined, exclude?: string) =>
      bundleCandidates(db, q, exclude),
    /** What the order bump picker finds (PRD 126, part A1). */
    bumpCandidates: (q: string | undefined, exclude?: string) =>
      bumpCandidates(db, q, exclude),

    /**
     * What a signed-in buyer already has of an active bundle's items (part
     * D1): courses they can open, downloads they bought. With its fair
     * upgrade price on (part D2), what they'd pay for it, when that's less.
     */
    async owned(ref: string, userId: string) {
      const [row] = await db
        .select()
        .from(products)
        .where(
          and(
            or(eq(products.id, ref), eq(products.slug, ref)),
            eq(products.status, "active"),
          ),
        )
        .limit(1);
      if (!row) throw notFound("product");
      if (row.kind !== "bundle") return { owned: [] };
      const items = (await loadBundles(db, [row.id])).get(row.id) ?? [];
      const floor = row.upgradeFloor;
      const full = row.price;
      if (floor === null || full === null)
        return { owned: await ownedOf(db, userId, items) };
      const [owned, { paid }] = await Promise.all([
        ownedOf(db, userId, items),
        settings().then(({ currency }) =>
          paidForOwned(db, userId, items, currency),
        ),
      ]);
      const price = fairUpgradePrice(full, paid, floor);
      return price < full
        ? { owned, upgrade: { price, was: full } }
        : { owned };
    },

    /**
     * Deletes a product. The categories it was in count as saved (their
     * updatedAt moves), so a category editor still listing it gets CONFLICT
     * and Reloads; they're locked before the product, as every save does.
     * A page's own product, or one any lock names, is refused: its buyers
     * get in through it (PRD 94, part C).
     */
    async deleteProduct(id: string) {
      await db
        .transaction(async (tx) => {
          const linkedTo = () =>
            tx
              .select({ categoryId: links.categoryId })
              .from(links)
              .where(eq(links.productId, id));
          const before = (await linkedTo()).map((link) => link.categoryId);
          const lockedCategories = before.length
            ? await tx
                .select({ id: categories.id, updatedAt: categories.updatedAt })
                .from(categories)
                .where(inArray(categories.id, before))
                .orderBy(asc(categories.id))
                .for("no key update")
            : [];
          const [row] = await tx
            .select({
              id: products.id,
              pageId: products.pageId,
              eventId: products.eventId,
              kind: products.kind,
            })
            .from(products)
            .where(eq(products.id, id))
            .for("update");
          if (!row) throw notFound("product");
          // A booking type's product (PRD 153) goes with its type.
          if (row.kind === "booking")
            throw new HTTPException(400, {
              message:
                "A booking type's product can't be deleted here: remove the booking type in Admin → Bookings.",
            });
          // An event's tickets (PRD 147, part B) are its tiers: they go
          // from the event's Tickets tab, which keeps the tickets sold.
          if (row.eventId)
            throw new HTTPException(400, {
              message:
                "An event's tickets can't be deleted here: change them from the event's Tickets tab in Admin → Events.",
            });
          // A page's own product (PRD 94, part C) is how its buyers own
          // the page: deleting it would lock them out.
          if (row.pageId)
            throw new HTTPException(400, {
              message:
                "A page's product can't be deleted: its buyers would lose the page. Take it off sale from the page's Access settings instead.",
            });
          // Any other lock that names it ("Bought a product") is how its
          // buyers get in too: deleting it would lock them out.
          const locks = await locksNaming(tx, id);
          if (locks.length)
            throw new HTTPException(409, {
              message: productInLockMessage(locks),
              cause: { code: "PRODUCT_IN_LOCK" },
            });
          // A category save that added it in between locked the product
          // first; its category wasn't locked here, so start again.
          const after = (await linkedTo()).map((link) => link.categoryId);
          if (after.some((cat) => !before.includes(cat)))
            throw new HTTPException(409, {
              message:
                "Its categories changed while deleting. Reload and try again.",
              cause: { code: "CONFLICT" },
            });
          if (lockedCategories.length)
            await tx
              .update(categories)
              .set({ updatedAt: savedAt(...lockedCategories) })
              .where(
                inArray(
                  categories.id,
                  lockedCategories.map((row) => row.id),
                ),
              );
          await tx.delete(products).where(eq(products.id, id));
        })
        .catch((error: unknown) => {
          // A bundle's item (part D1): the bundle says what it holds.
          if (missingReference(error))
            throw new HTTPException(409, {
              message:
                "It's an item in a bundle: take it out of the bundle first, or archive it",
              cause: { code: "CONFLICT" },
            });
          throw error;
        });
    },

    // --- Categories (admin) -------------------------------------------

    async categories(): Promise<AdminCategory[]> {
      const [rows, linked] = await Promise.all([
        db
          .select()
          .from(categories)
          .orderBy(asc(categories.position), asc(categories.title)),
        db
          .select({ categoryId: links.categoryId, productId: links.productId })
          .from(links)
          .orderBy(asc(links.position)),
      ]);
      const untouched = await samplesAmong(rows.map((row) => row.id));
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        description: row.description,
        image: row.image,
        parentId: row.parentId,
        position: row.position,
        status: row.status as AdminCategory["status"],
        sort: row.sort as StoreSort,
        seoTitle: row.seoTitle,
        seoDescription: row.seoDescription,
        productIds: linked
          .filter((link) => link.categoryId === row.id)
          .map((link) => link.productId),
        designId: row.designId,
        updatedAt: row.updatedAt.toISOString(),
        ...(untouched?.categories.has(row.id) ? { sample: true } : {}),
      }));
    },

    /**
     * Remove sample products (PRD 98): deletes the template's samples
     * nobody has edited and keeps the rest (see samples.ts).
     */
    removeSamples: () => samples.remove(),
    /** Adds the samples to an empty store, once (PRD 98). */
    installSamples: (userId: string) => samples.installFor(userId),

    /**
     * Saves a category, new (id null) or not. Nesting is checked with the
     * category and its parent locked, so two saves at once can't each pass
     * and together put a category under its own child or three deep; one
     * made from an older copy (`baseUpdatedAt`) is refused with CONFLICT.
     * Only the product links that changed are written: products added go
     * where the list puts them, ones taken out lose just that link. A
     * product added or taken out counts as saved too (its updatedAt moves),
     * so a product editor holding the old categories can't undo this; it
     * is locked after the category, as product saves lock them.
     */
    async saveCategory(
      id: string | null,
      input: z.output<typeof categoryInputSchema>,
    ): Promise<{ id: string }> {
      const productIds = [...new Set(input.productIds)];
      const categoryId = id ?? crypto.randomUUID();
      try {
        await db.transaction(async (tx) => {
          if (input.parentId && input.parentId === id)
            throw new HTTPException(400, {
              message: "A category can't sit under itself",
            });
          // It and its parent, locked in id order (as reorderCategories
          // locks them) so saves waiting on each other can't deadlock.
          const wanted = [id, input.parentId].filter(
            (value): value is string => !!value,
          );
          const locked = wanted.length
            ? await tx
                .select()
                .from(categories)
                .where(inArray(categories.id, wanted))
                .orderBy(asc(categories.id))
                .for("no key update")
            : [];
          const current = id ? locked.find((row) => row.id === id) : undefined;
          if (id && !current) throw notFound("category");
          if (current && changedSince(input.baseUpdatedAt, current.updatedAt))
            throw stale("category");
          if (input.parentId) {
            const parent = locked.find((row) => row.id === input.parentId);
            if (!parent)
              throw new HTTPException(400, {
                message: "That parent category was deleted",
              });
            if (parent.parentId)
              throw new HTTPException(400, {
                message: "Categories nest one level: pick a top-level parent",
              });
            if (id) {
              const [child] = await tx
                .select({ id: categories.id })
                .from(categories)
                .where(eq(categories.parentId, id))
                .limit(1);
              if (child)
                throw new HTTPException(400, {
                  message:
                    "This category has categories under it, so it stays top-level",
                });
            }
          }
          // Its products as they are: steady now it's locked, since a
          // product save that changes them locks it first.
          const had = new Map(
            (
              await tx
                .select({
                  productId: links.productId,
                  position: links.position,
                })
                .from(links)
                .where(eq(links.categoryId, categoryId))
            ).map((link) => [link.productId, link.position]),
          );
          const gone = [...had.keys()].filter(
            (productId) => !productIds.includes(productId),
          );
          const changed = linkChanges([...had.keys()], productIds);
          const lockedProducts = changed.length
            ? await tx
                .select({ id: products.id, updatedAt: products.updatedAt })
                .from(products)
                .where(inArray(products.id, changed))
                .orderBy(asc(products.id))
                .for("no key update")
            : [];
          if (
            productIds.some(
              (productId) =>
                changed.includes(productId) &&
                !lockedProducts.some((row) => row.id === productId),
            )
          )
            throw productGone();
          const at = savedAt(...(current ? [current] : []), ...lockedProducts);
          const values = {
            title: input.title,
            slug: input.slug,
            description: input.description,
            image: input.image,
            parentId: input.parentId,
            status: input.status,
            sort: input.sort,
            seoTitle: input.seoTitle,
            seoDescription: input.seoDescription,
            updatedAt: at,
          };
          // New, or moved under another parent: last among its siblings.
          const lastOf = async () => {
            const [last] = await tx
              .select({
                value: sql<number>`coalesce(max(${categories.position}), -1)`,
              })
              .from(categories)
              .where(
                input.parentId
                  ? eq(categories.parentId, input.parentId)
                  : sql`${categories.parentId} is null`,
              );
            return Number(last?.value ?? -1) + 1;
          };
          if (current)
            await tx
              .update(categories)
              .set(
                current.parentId === input.parentId
                  ? values
                  : { ...values, position: await lastOf() },
              )
              .where(eq(categories.id, categoryId));
          else
            await tx.insert(categories).values({
              id: categoryId,
              position: await lastOf(),
              createdAt: at,
              ...values,
            });
          if (lockedProducts.length)
            await tx
              .update(products)
              .set({ updatedAt: at })
              .where(
                inArray(
                  products.id,
                  lockedProducts.map((row) => row.id),
                ),
              );
          if (gone.length)
            await tx
              .delete(links)
              .where(
                and(
                  eq(links.categoryId, categoryId),
                  inArray(links.productId, gone),
                ),
              );
          for (const [position, productId] of productIds.entries()) {
            const before = had.get(productId);
            if (before === undefined)
              await tx
                .insert(links)
                .values({ productId, categoryId, position })
                .onConflictDoUpdate({
                  target: [links.productId, links.categoryId],
                  set: { position },
                });
            else if (before !== position)
              await tx
                .update(links)
                .set({ position })
                .where(
                  and(
                    eq(links.categoryId, categoryId),
                    eq(links.productId, productId),
                  ),
                );
          }
        });
      } catch (error) {
        if (slugTaken(error, "categories"))
          throw new HTTPException(409, {
            message: `Another category already uses /shop/${input.slug}`,
          });
        if (missingReference(error)) throw productGone();
        throw error;
      }
      return { id: categoryId };
    },

    /**
     * Deletes a category; the ones under it move to the top level. Those,
     * and the products that were in it, count as saved (their updatedAt
     * moves), so an editor still holding it as a parent or among a
     * product's categories gets CONFLICT and Reloads rather than a save
     * that can never go through.
     */
    async deleteCategory(id: string) {
      await db.transaction(async (tx) => {
        // It and the ones under it, locked in id order like every save,
        // then its products, after the categories as every save takes them.
        const rows = await tx
          .select({ id: categories.id, updatedAt: categories.updatedAt })
          .from(categories)
          .where(or(eq(categories.id, id), eq(categories.parentId, id)))
          .orderBy(asc(categories.id))
          .for("update");
        if (!rows.some((row) => row.id === id)) throw notFound("category");
        // Steady while it's locked: linking to it needs a key share.
        const inIt = await tx
          .select({ id: products.id, updatedAt: products.updatedAt })
          .from(products)
          .where(
            inArray(
              products.id,
              tx
                .select({ id: links.productId })
                .from(links)
                .where(eq(links.categoryId, id)),
            ),
          )
          .orderBy(asc(products.id))
          .for("no key update");
        const at = savedAt(...rows, ...inIt);
        if (inIt.length)
          await tx
            .update(products)
            .set({ updatedAt: at })
            .where(
              inArray(
                products.id,
                inIt.map((row) => row.id),
              ),
            );
        await tx
          .update(categories)
          .set({ parentId: null, updatedAt: at })
          .where(eq(categories.parentId, id));
        await tx.delete(categories).where(eq(categories.id, id));
      });
    },

    /**
     * One level's new order: every top-level category, or every category
     * under one parent, each once. Anything else (one left out, one from
     * another level, one twice) is refused, so an order made from an old
     * copy of the list can't scramble the rest.
     */
    async reorderCategories(ids: string[]) {
      await db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: categories.id, parentId: categories.parentId })
          .from(categories)
          .orderBy(asc(categories.id))
          .for("no key update");
        const first = rows.find((row) => row.id === ids[0]);
        const level = first
          ? rows.filter((row) => row.parentId === first.parentId)
          : [];
        if (
          !first ||
          new Set(ids).size !== ids.length ||
          level.length !== ids.length ||
          level.some((row) => !ids.includes(row.id))
        )
          throw new HTTPException(400, {
            message:
              "Send every category at one level, each once. Reload and try again.",
          });
        for (const [position, id] of ids.entries())
          await tx
            .update(categories)
            .set({ position })
            .where(eq(categories.id, id));
      });
    },

    // --- What visitors see --------------------------------------------

    /**
     * What a store address shows, for the pages API: the system page and
     * the product or category. A draft or archived product, or a draft
     * category, is a 404 unless an admin is looking (`preview`).
     */
    async page(
      at:
        | { kind: "product"; slug: string }
        | { kind: "category"; slug: string | null },
      { admin }: { admin: boolean },
    ): Promise<{ slug: string; store: SiteStore }> {
      const base = await storeBase();
      if (at.kind === "product") {
        const [row] = await db
          .select()
          .from(products)
          .where(eq(products.slug, at.slug));
        // A page's own product has no shop page: the page is where it's sold.
        if (
          !row ||
          !isListedKind(row.kind) ||
          (row.status !== "active" && !admin)
        )
          throw notFound("product");
        return {
          slug: storePageSlugs.product,
          store: await productPageStore(row, base),
        };
      }
      if (!at.slug)
        return {
          slug: storePageSlugs.category,
          store: { kind: "category", ...base, category: null },
        };
      const [row] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, at.slug));
      if (!row || (row.status !== "active" && !admin))
        throw notFound("category");
      return {
        slug: storePageSlugs.category,
        store: {
          kind: "category",
          ...base,
          category: await publicCategory(row),
          ...(row.status !== "active" ? { preview: true } : {}),
        },
      };
    },

    /**
     * What the page editor can preview the Product or Category page with
     * (PRD 156, part A1): every product with a page, newest change first;
     * or every category, in the admins' order. Only the ones on sale
     * unless `drafts` (draft and archived ones too). Read only.
     */
    async pageItems(
      kind: StorePageKind,
      { drafts }: { drafts: boolean },
    ): Promise<StorePagePreview["items"]> {
      if (kind === "category") {
        const rows = await db
          .select({
            id: categories.id,
            slug: categories.slug,
            title: categories.title,
            status: categories.status,
            image: categories.image,
          })
          .from(categories)
          .where(drafts ? undefined : eq(categories.status, "active"))
          .orderBy(asc(categories.position), asc(categories.title))
          .limit(200);
        return rows.map((row) => ({
          ...row,
          status: row.status as StorePagePreview["items"][number]["status"],
          image: row.image || null,
        }));
      }
      const rows = await db
        .select({
          id: products.id,
          slug: products.slug,
          title: products.title,
          status: products.status,
          // The first picture's address, not every picture.
          image: sql<string | null>`${products.media}->0->>'src'`,
        })
        .from(products)
        .where(
          drafts
            ? notInArray(products.kind, [...unlistedKinds])
            : listedProduct,
        )
        .orderBy(desc(products.updatedAt), asc(products.id))
        .limit(200);
      return rows.map((row) => ({
        ...row,
        status: row.status as StorePagePreview["items"][number]["status"],
        image: row.image || null,
      }));
    },

    /**
     * What one product's store page shows visitors, by the product's id,
     * or null when they can't see it: a test of that product's page (PRD
     * 93, part D2) drawn in Compare (PRD 110, part C).
     */
    async productStore(productId: string): Promise<SiteStore | null> {
      const [[row], base] = await Promise.all([
        db
          .select()
          .from(products)
          .where(and(eq(products.id, productId), listedProduct))
          .limit(1),
        storeBase(),
      ]);
      return row ? productPageStore(row, base) : null;
    },

    /** Whether an address is a product or category visitors can't see yet. */
    async hidden(
      at:
        | { kind: "product"; slug: string }
        | { kind: "category"; slug: string | null },
    ) {
      if (at.kind === "category" && !at.slug) return false;
      // A page made at the address first shows there instead.
      const path =
        at.kind === "product"
          ? productPath(at.slug)
          : categoryPath(at.slug ?? "");
      const [page] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.slug, path.slice(1)))
        .limit(1);
      if (page) return false;
      const table = at.kind === "product" ? products : categories;
      const [row] = await db
        .select({ status: table.status })
        .from(table)
        .where(eq(table.slug, at.slug ?? ""));
      return !!row && row.status !== "active";
    },

    /** One active product, by id or address: the Product card's and the editor's. */
    async publicProduct(ref: string) {
      const [row] = await db
        .select()
        .from(products)
        .where(
          and(or(eq(products.id, ref), eq(products.slug, ref)), listedProduct),
        )
        .limit(1);
      if (!row) throw notFound("product");
      const product = await publicProduct(row);
      const [saved, media] = await Promise.all([
        settings(),
        manifest(product.media),
      ]);
      return {
        currency: saved.currency,
        product,
        ...(media ? { media } : {}),
        ...buying(saved),
      };
    },

    /**
     * A page of products for a grid: from a category (with the ones under
     * it), tags, a hand-picked list or the whole shop, filtered by option
     * values, price and stock, and sorted. The facets are what the source's
     * products can be filtered by.
     */
    async list(
      query: z.output<typeof productListQuerySchema>,
    ): Promise<ProductList> {
      const [saved, source] = await Promise.all([settings(), sourceOf(query)]);
      const rows = query.exclude
        ? source.rows.filter((row) => row.id !== query.exclude)
        : source.rows;
      const [byProduct, bundles] = await Promise.all([
        variantsOf(rows.map((row) => row.id)),
        bundlesAmong(rows),
      ]);
      const facets = new Map<string, { name: string; values: Set<string> }>();
      const prices: number[] = [];
      const items = rows.map((row) => {
        const list = byProduct.get(row.id) ?? [];
        for (const [index, option] of row.options.entries()) {
          const key = option.name.toLowerCase();
          const facet = facets.get(key) ?? {
            name: option.name,
            values: new Set<string>(),
          };
          for (const variant of list)
            if (variant.available && variant.options[index])
              facet.values.add(variant.options[index]);
          facets.set(key, facet);
        }
        const items = bundles.get(row.id);
        const card = summary(row, list, items);
        if (card.price !== null) prices.push(card.price);
        return { row, list, card, bundled: items };
      });
      const filters = parseOptionFilter(query.options);
      const matches = ({
        row,
        list,
        card,
        bundled,
      }: (typeof items)[number]) => {
        if (query.min !== undefined && (card.price ?? 0) < query.min)
          return false;
        if (query.max !== undefined && (card.price ?? 0) > query.max)
          return false;
        const wanted = list.filter(
          (variant) =>
            variant.available &&
            (query.stock !== "in" ||
              (bundled ? !card.soldOut : variantInStock(row, variant))),
        );
        if (wanted.length === 0) return false;
        if (!filters.length) return true;
        return wanted.some((variant) =>
          filters.every((filter) => {
            const index = row.options.findIndex(
              (option) =>
                option.name.toLowerCase() === filter.name.toLowerCase(),
            );
            if (index < 0) return false;
            const value = variant.options[index]?.toLowerCase();
            return filter.values.some((v) => v.toLowerCase() === value);
          }),
        );
      };
      const sort = query.sort ?? source.sort;
      const shown = items.filter(matches);
      const price = (item: (typeof items)[number]) => item.card.price;
      if (sort === "newest")
        shown.sort(
          (a, b) => b.row.createdAt.getTime() - a.row.createdAt.getTime(),
        );
      else if (sort === "title")
        shown.sort((a, b) => a.row.title.localeCompare(b.row.title));
      else if (sort === "price-asc" || sort === "price-desc") {
        const way = sort === "price-asc" ? 1 : -1;
        shown.sort((a, b) => {
          const left = price(a);
          const right = price(b);
          if (left === null) return right === null ? 0 : 1;
          if (right === null) return -1;
          return (left - right) * way;
        });
      }
      const page = shown
        .slice(query.offset, query.offset + query.limit)
        .map((item) => item.card);
      const end = query.offset + query.limit;
      const media = await manifest(page.map((item) => item.images));
      return {
        currency: saved.currency,
        items: page,
        total: shown.length,
        next: end < shown.length ? end : null,
        sort,
        facets: {
          options: [...facets.values()]
            .filter((facet) => facet.values.size > 0)
            .map((facet) => ({ name: facet.name, values: [...facet.values] })),
          price: prices.length
            ? { min: Math.min(...prices), max: Math.max(...prices) }
            : null,
        },
        ...(media ? { media } : {}),
      };
    },

    /** Active categories, top-level or under one, with their product counts. */
    async categoryCards(parent: string) {
      const [rows, size] = await Promise.all([
        db
          .select()
          .from(categories)
          .where(
            and(
              eq(categories.status, "active"),
              parent === "top"
                ? sql`${categories.parentId} is null`
                : eq(categories.parentId, parent),
            ),
          )
          .orderBy(asc(categories.position), asc(categories.title)),
        counts(),
      ]);
      const cards = rows.map((row) => card(row, size));
      const media = await manifest(cards.map((item) => item.image));
      return { categories: cards, ...(media ? { media } : {}) };
    },

    shadowingPages,

    /**
     * What has a live page, for the sitemap and search: the products and
     * categories (by id) whose design is live (PRD 156, part A2: their
     * own, else their kind's default, else the store's page), and /shop,
     * drawn with the category default.
     */
    async livePages() {
      const [products, categories, shop] = await Promise.all([
        designs.product.withLivePage(),
        designs.category.withLivePage(),
        designs.category.defaultPage(),
      ]);
      return { products, categories, shop };
    },

    /** Active products and categories, for the sitemap, llms files and search. */
    async catalogue() {
      const [productRows, categoryRows] = await Promise.all([
        db
          .select()
          .from(products)
          .where(listedProduct)
          .orderBy(asc(products.title)),
        db
          .select()
          .from(categories)
          .where(eq(categories.status, "active"))
          .orderBy(asc(categories.position)),
      ]);
      const byProduct = await variantsOf(productRows.map((row) => row.id));
      return {
        products: productRows.map((row) => ({
          row,
          skus: (byProduct.get(row.id) ?? [])
            .map((variant) => variant.sku)
            .filter(Boolean),
        })),
        categories: categoryRows,
      };
    },
  };
}
export type Store = ReturnType<typeof createStore>;
