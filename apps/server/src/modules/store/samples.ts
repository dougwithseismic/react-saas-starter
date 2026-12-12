/*
 * The site template's sample store (PRD 98): twelve products in five
 * categories, each with a fixed `sample_` id, installed on a store that has
 * nothing in it yet.
 *
 * A sample nobody has edited carries the Sample badge in Admin → Store, and
 * Remove sample products deletes exactly those. "Edited" is read from the
 * row itself, not from timestamps: a product is untouched while its fields,
 * variants (stock included) and categories match the template's, and a
 * category while its own fields match, it holds the template's products in
 * the template's order, and everything in it (products and the categories
 * under it) is an untouched sample too. Deleting a sample isn't an edit of
 * what held it. Timestamps can't tell, because store writes move other
 * rows' updatedAt (a product saved into a category moves the category's).
 * Opening and saving a sample without changing it leaves it a sample;
 * changing anything makes it the admin's.
 *
 * The sample bundle (PRD 93, part D1) comes with them, holding two of the
 * guides and the sample course (when the site has it). Untouched, it goes
 * with the rest; a sample product a kept bundle holds stays with it. A
 * store that had the samples before the bundle existed gets it from the
 * site patch (addMissing), unless its samples were removed: on sale
 * when everything it holds is still an untouched sample, and as a draft
 * when an admin has made any of it their own.
 *
 * The sample course sold alone (PRD 99, part C1) comes the same way, where
 * the site has the sample course: on sale while the course is the
 * template's, published and unedited, otherwise as a draft.
 *
 * Two samples show PRD 126: one can be paid for in monthly payments, and
 * one offers another as checkout's order bump. A store that had the samples
 * before gets them from the site patch (addOffers), once, on a product
 * that's still as it was added; until then such a product is a sample as
 * it was added. The audit log says which products have had theirs
 * (`store.samples_added` lists them, `store.sample_offers_added` names
 * one), so one an admin took the plan or the bump off is theirs, and the
 * patch never puts it back.
 */
import { randomUUID } from "node:crypto";
import {
  categoryInputSchema,
  productInputSchema,
  type SampleCategory,
  type SampleProduct,
  type StoreSamplesRemoved,
  sampleCourse,
  templateStore,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  or,
  schema,
  sql,
} from "@repo/db";

const {
  storeProducts: products,
  storeVariants: variants,
  storeCategories: categories,
  storeProductCategories: links,
  storeBundleItems: bundleItems,
  courses,
  auditLog,
} = schema;
// A description an agent suggested (PRD 93, part C) isn't the product's
// content until someone uses it, and the design its page is drawn with
// (PRD 156, part A2) is how it looks, not what it is.
type ProductRow = Omit<
  typeof products.$inferSelect,
  "suggestedDescription" | "suggestedAt" | "designId"
>;
type VariantRow = typeof variants.$inferSelect;
type CategoryRow = Omit<typeof categories.$inferSelect, "designId">;
type LinkRow = { productId: string; categoryId: string; position: number };
type BundleItemRow = Pick<
  typeof bundleItems.$inferSelect,
  "bundleId" | "position" | "productId" | "variantId" | "courseId" | "quantity"
>;

export type SampleCounts = { products: number; categories: number };
/** What the site patch did about one sample's payment plan or order bump. */
export type SampleOffer = {
  id: string;
  title: string;
  /** What it gets, as the report says it. */
  offer: string;
  /** Why it was left as it is, or null when it got it (or would). */
  reason: string | null;
};
export type SampleCatalogue = {
  products: SampleProduct[];
  categories: SampleCategory[];
  /** Sample bundles (PRD 93, part D1), counted as products. */
  bundles?: SampleProduct[];
  /** Sample courses sold alone (PRD 99, part C1), counted as products. */
  courseProducts?: SampleProduct[];
};
/** Who added the samples, for the audit log. */
export type SampleActor = { actorId: string; actorEmail: string };

const day = 24 * 60 * 60 * 1000;
/** What comes after the products: the bundles and the courses sold alone. */
const extras = (catalogue: SampleCatalogue) => [
  ...(catalogue.bundles ?? []),
  ...(catalogue.courseProducts ?? []),
];
const productIds = (catalogue: SampleCatalogue) =>
  [...catalogue.products, ...extras(catalogue)].map((product) => product.id);
const bundleKey = (item: {
  productId?: string | null;
  variantId?: string | null;
  courseId?: string | null;
  quantity?: number;
}) =>
  [
    item.productId ?? "",
    item.variantId ?? "",
    item.courseId ?? "",
    item.quantity ?? 1,
  ].join("|");
const categoryIds = (catalogue: SampleCatalogue) =>
  catalogue.categories.map((category) => category.id);

/** The audit entry for a sample given its payment plan or order bump. */
const offersAdded = "store.sample_offers_added";
/** Whether the template gives a sample a payment plan or an order bump. */
const hasOffers = (sample: SampleProduct) =>
  !!sample.input.bump || !!sample.input.instalments;
/** The sample as it was added before it had them (PRD 126). */
const withoutOffers = (sample: SampleProduct): SampleProduct => ({
  ...sample,
  input: { ...sample.input, bump: null, instalments: null },
});
/** No order bump, as the store holds it. */
const noBump = { bumpProductId: null, bumpPrice: null, bumpText: "" };

/** A product's content, the same shape from the template as from its rows. */
function productShape(
  row: Omit<
    ProductRow,
    "id" | "createdBy" | "updatedBy" | "createdAt" | "updatedAt" | "publishedAt"
  >,
  rows: Pick<
    VariantRow,
    | "id"
    | "options"
    | "sku"
    | "price"
    | "compareAtPrice"
    | "stock"
    | "weight"
    | "image"
    | "available"
  >[],
) {
  return JSON.stringify([
    row.title,
    row.slug,
    row.description,
    row.status,
    row.kind,
    row.media.map((each) => [each.src, each.alt ?? ""]),
    row.price,
    row.compareAtPrice,
    row.seoTitle,
    row.seoDescription,
    row.shareImage,
    row.tags,
    row.options.map((option) => [option.name, option.values]),
    row.trackStock,
    row.sellWhenOut,
    row.download,
    row.upgradeFloor,
    // An order bump an admin gave it (PRD 126, part A1) makes it theirs.
    row.bumpProductId,
    row.bumpPrice,
    row.bumpText,
    // A payment plan (PRD 126) an admin gave it makes it theirs.
    row.instalments,
    row.instalmentPrice,
    rows.map((variant) => [
      variant.id,
      variant.options,
      variant.sku,
      variant.price,
      variant.compareAtPrice,
      variant.stock,
      variant.weight,
      variant.image || null,
      variant.available,
    ]),
  ]);
}

/** A sample product as the store holds it, parsed like an admin's save. */
export function sampleProductRow(sample: SampleProduct) {
  const input = productInputSchema.parse(sample.input);
  return {
    product: {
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
      download: input.download ?? "",
      courseId: sample.courseId ?? null,
      pageId: null,
      eventId: null,
      upgradeFloor: input.upgradeFloor ?? null,
      bumpProductId: input.bump?.productId ?? null,
      bumpPrice: input.bump?.price ?? null,
      bumpText: input.bump?.text ?? "",
      instalments: input.instalments?.payments ?? null,
      instalmentPrice: input.instalments?.price ?? null,
      taxCode: null as string | null,
    },
    variants: input.variants.map((variant, position) => ({
      id: variant.id ?? `${sample.id}_${position}`,
      position,
      options: variant.options,
      sku: variant.sku,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      stock: variant.stock,
      weight: variant.weight,
      image: variant.image || null,
      available: variant.available,
    })),
  };
}

/** A sample category as the store holds it. */
export function sampleCategoryRow(sample: SampleCategory) {
  const input = categoryInputSchema.parse(sample.input);
  return {
    title: input.title,
    slug: input.slug,
    description: input.description,
    image: input.image,
    parentId: sample.input.parentId,
    status: input.status,
    sort: input.sort,
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
  };
}

const categoryShape = (row: {
  title: string;
  slug: string;
  description: string;
  image: string;
  status: string;
  sort: string;
  seoTitle: string;
  seoDescription: string;
}) =>
  JSON.stringify([
    row.title,
    row.slug,
    row.description,
    row.image,
    row.status,
    row.sort,
    row.seoTitle,
    row.seoDescription,
  ]);

/** The store's rows the samples are read from (see untouchedSamples). */
export type SampleRows = {
  products: ProductRow[];
  variants: VariantRow[];
  categories: CategoryRow[];
  links: LinkRow[];
  /** The items of the sample bundles and of any bundle holding a sample. */
  bundleItems?: BundleItemRow[];
  /**
   * The samples that have had the template's payment plan or order bump
   * (PRD 126), from the audit log: without it since, they're the admin's.
   */
  offered?: string[];
};

/**
 * How a sample product's own row stands against the template: `template`
 * as the template has it, `added` as it was added before the template gave
 * it a payment plan or an order bump (and it never had them), or null once
 * an admin changed its fields, its variants or its categories.
 */
export function sampleState(
  sample: SampleProduct,
  rows: SampleRows,
): "template" | "added" | null {
  const row = rows.products.find((each) => each.id === sample.id);
  if (!row) return null;
  // In the template's categories, less any deleted since; taken out of
  // one that's still there, or put in another, it's the admin's.
  const expectedCategories = sample.input.categoryIds.filter((id) =>
    rows.categories.some((each) => each.id === id),
  );
  const inCategories = rows.links
    .filter((link) => link.productId === row.id)
    .map((link) => link.categoryId);
  if (
    inCategories.length !== expectedCategories.length ||
    inCategories.some((id) => !expectedCategories.includes(id))
  )
    return null;
  const own = rows.variants
    .filter((variant) => variant.productId === row.id)
    .sort((a, b) => a.position - b.position);
  const expected = sampleProductRow(sample);
  // Its bump product deleted since takes the offer with it (the row keeps
  // the price and the line until it's saved), which isn't an edit of it.
  const target = expected.product.bumpProductId;
  const lost =
    !!target &&
    !row.bumpProductId &&
    !rows.products.some((each) => each.id === target);
  const shape = productShape(lost ? { ...row, ...noBump } : row, own);
  if (
    shape ===
    productShape(
      lost ? { ...expected.product, ...noBump } : expected.product,
      expected.variants,
    )
  )
    return "template";
  if (!hasOffers(sample) || rows.offered?.includes(sample.id)) return null;
  const before = sampleProductRow(withoutOffers(sample));
  return shape === productShape(before.product, before.variants)
    ? "added"
    : null;
}

/**
 * The samples nobody has edited, by id: what carries the Sample badge and
 * what Remove sample products deletes. `rows` are the store's rows with
 * sample ids, every category (to find the ones under a sample) and the
 * links of either.
 */
export function untouchedSamples(
  rows: SampleRows,
  catalogue: SampleCatalogue = templateStore,
): { products: Set<string>; categories: Set<string> } {
  const untouchedProducts = new Set<string>();
  for (const sample of [...catalogue.products, ...extras(catalogue)]) {
    const row = rows.products.find((each) => each.id === sample.id);
    if (!row || !sampleState(sample, rows)) continue;
    // A bundle holds the template's items, in order: its course only
    // where the site had the sample course when it was added.
    if (sample.input.kind === "bundle") {
      const held = (rows.bundleItems ?? [])
        .filter((item) => item.bundleId === row.id)
        .sort((a, b) => a.position - b.position)
        .map(bundleKey);
      const expected = (sample.input.bundleItems ?? [])
        .filter((item) => !item.courseId || held.includes(bundleKey(item)))
        .map(bundleKey);
      if (held.join() !== expected.join()) continue;
    }
    untouchedProducts.add(row.id);
  }
  // A sample a bundle holds stays while the bundle does: an edited sample
  // bundle, or the admin's own.
  for (const item of rows.bundleItems ?? [])
    if (item.productId && !untouchedProducts.has(item.bundleId))
      untouchedProducts.delete(item.productId);
  // A category's own fields, and that it holds the template's products in
  // the template's order (less any deleted since), each an untouched
  // sample; then that every category under it passes too.
  const own = new Set<string>();
  for (const sample of catalogue.categories) {
    const row = rows.categories.find((each) => each.id === sample.id);
    if (!row) continue;
    const expected = sampleCategoryRow(sample);
    const parentGone =
      !!expected.parentId &&
      !rows.categories.some((each) => each.id === expected.parentId);
    // Deleting its parent moves it to the top level; that isn't an edit.
    const parentOk =
      row.parentId === expected.parentId || (parentGone && !row.parentId);
    if (!parentOk || categoryShape(row) !== categoryShape(expected)) continue;
    const holds = rows.links
      .filter((link) => link.categoryId === row.id)
      .sort((a, b) => a.position - b.position)
      .map((link) => link.productId);
    const expectedProducts = sample.input.productIds.filter((id) =>
      rows.products.some((each) => each.id === id),
    );
    if (
      holds.join() !== expectedProducts.join() ||
      holds.some((id) => !untouchedProducts.has(id))
    )
      continue;
    own.add(row.id);
  }
  const untouchedCategories = new Set(
    [...own].filter((id) =>
      rows.categories
        .filter((each) => each.parentId === id)
        .every((child) => own.has(child.id)),
    ),
  );
  return { products: untouchedProducts, categories: untouchedCategories };
}

export function createStoreSamples(
  db: Database,
  catalogue: SampleCatalogue = templateStore,
) {
  /**
   * The rows untouchedSamples reads. One query after another: inside a
   * transaction they share one connection. The audit log is read for
   * `offered` only when it can matter (a sample the template gives a plan
   * or a bump has neither), or when `log` asks.
   */
  async function sampleRows(within: Database = db, { log = false } = {}) {
    const productList = productIds(catalogue);
    const categoryList = categoryIds(catalogue);
    const productRows = await within
      .select()
      .from(products)
      .where(inArray(products.id, productList));
    const variantRows = await within
      .select()
      .from(variants)
      .where(inArray(variants.productId, productList))
      .orderBy(asc(variants.productId), asc(variants.position));
    const categoryRows = await within.select().from(categories);
    const itemRows = await within
      .select({
        bundleId: bundleItems.bundleId,
        position: bundleItems.position,
        productId: bundleItems.productId,
        variantId: bundleItems.variantId,
        courseId: bundleItems.courseId,
        quantity: bundleItems.quantity,
      })
      .from(bundleItems)
      .where(
        or(
          inArray(bundleItems.bundleId, productList),
          inArray(bundleItems.productId, productList),
        ),
      );
    const linkRows = await within
      .select({
        productId: links.productId,
        categoryId: links.categoryId,
        position: links.position,
      })
      .from(links)
      .where(
        or(
          inArray(links.productId, productList),
          inArray(links.categoryId, categoryList),
        ),
      );
    // The samples that have had their payment plan or order bump: the ones
    // the install came with, and the ones the site patch gave theirs.
    const bare = [...catalogue.products, ...extras(catalogue)]
      .filter(hasOffers)
      .some((sample) => {
        const row = productRows.find((each) => each.id === sample.id);
        return !!row && !row.bumpProductId && row.instalments === null;
      });
    const offerRows =
      log || bare
        ? await within
            .select({
              action: auditLog.action,
              targetId: auditLog.targetId,
              details: auditLog.details,
            })
            .from(auditLog)
            .where(
              inArray(auditLog.action, ["store.samples_added", offersAdded]),
            )
        : [];
    const offered = offerRows.flatMap((entry) => {
      if (entry.action === offersAdded)
        return entry.targetId ? [entry.targetId] : [];
      const listed = (entry.details as { offers?: unknown } | null)?.offers;
      return Array.isArray(listed)
        ? listed.filter((id): id is string => typeof id === "string")
        : [];
    });
    return {
      products: productRows,
      variants: variantRows,
      categories: categoryRows,
      links: linkRows,
      bundleItems: itemRows,
      offered,
    };
  }

  /**
   * Adds a sample bundle with its variant and items: each product item
   * (that's there), and its course where the site has it. Returns false,
   * adding nothing, when fewer than two of its items are there. `draft`
   * adds it as a draft whatever the template says.
   */
  async function addBundle(
    tx: Database,
    sample: SampleProduct,
    {
      at,
      createdBy,
      draft = false,
    }: { at: Date; createdBy: string | null; draft?: boolean },
  ) {
    const wanted = sample.input.bundleItems ?? [];
    const productList = wanted.flatMap((item) =>
      item.productId ? [item.productId] : [],
    );
    const courseList = wanted.flatMap((item) =>
      item.courseId ? [item.courseId] : [],
    );
    const [haveProducts, haveVariants, haveCourses] = await Promise.all([
      productList.length
        ? tx
            .select({ id: products.id })
            .from(products)
            .where(inArray(products.id, productList))
        : [],
      productList.length
        ? tx
            .select({ id: variants.id })
            .from(variants)
            .where(inArray(variants.productId, productList))
        : [],
      courseList.length
        ? tx
            .select({ id: courses.id })
            .from(courses)
            .where(inArray(courses.id, courseList))
        : [],
    ]);
    const there = new Set(
      [...haveProducts, ...haveVariants, ...haveCourses].map((row) => row.id),
    );
    const items = wanted.filter((item) =>
      item.courseId
        ? there.has(item.courseId)
        : !!item.productId &&
          there.has(item.productId) &&
          (!item.variantId || there.has(item.variantId)),
    );
    if (items.length < 2) return false;
    const row = sampleProductRow(sample);
    const status = draft ? "draft" : row.product.status;
    const added = new Date(at.getTime() - sample.daysAgo * day);
    await tx.insert(products).values({
      id: sample.id,
      ...row.product,
      status,
      createdBy,
      updatedBy: createdBy,
      createdAt: added,
      updatedAt: added,
      publishedAt: status === "active" ? added : null,
    });
    await tx.insert(variants).values(
      row.variants.map((variant) => ({
        ...variant,
        productId: sample.id,
        createdAt: added,
        updatedAt: added,
      })),
    );
    await tx.insert(bundleItems).values(
      items.map((item, position) => ({
        id: `${sample.id}_item_${position}`,
        bundleId: sample.id,
        position,
        productId: item.productId ?? null,
        variantId: item.variantId ?? null,
        courseId: item.courseId ?? null,
        quantity: item.quantity ?? 1,
      })),
    );
    return true;
  }

  /**
   * Adds a sample course's product with its variant (PRD 99, part C1).
   * Returns false, adding nothing, when the site hasn't the course or
   * another product sells it already. `draft` adds it as a draft.
   */
  async function addCourseProduct(
    tx: Database,
    sample: SampleProduct,
    {
      at,
      createdBy,
      draft = false,
    }: { at: Date; createdBy: string | null; draft?: boolean },
  ) {
    if (!sample.courseId) return false;
    const [course] = await tx
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.id, sample.courseId));
    const [selling] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.courseId, sample.courseId));
    if (!course || selling) return false;
    const row = sampleProductRow(sample);
    const status = draft ? "draft" : row.product.status;
    const added = new Date(at.getTime() - sample.daysAgo * day);
    await tx.insert(products).values({
      id: sample.id,
      ...row.product,
      status,
      createdBy,
      updatedBy: createdBy,
      createdAt: added,
      updatedAt: added,
      publishedAt: status === "active" ? added : null,
    });
    await tx.insert(variants).values(
      row.variants.map((variant) => ({
        ...variant,
        productId: sample.id,
        createdAt: added,
        updatedAt: added,
      })),
    );
    return true;
  }

  /**
   * Why the samples wouldn't be added, or null when they would: only to a
   * store with no products or categories, and only once. After they've
   * been added (or removed) they never come back on their own.
   */
  async function blocked(within: Database): Promise<string | null> {
    const [history] = await within
      .select({ value: count() })
      .from(auditLog)
      .where(
        inArray(auditLog.action, [
          "store.samples_added",
          "store.samples_removed",
        ]),
      );
    const [productCount] = await within
      .select({ value: count() })
      .from(products);
    const [categoryCount] = await within
      .select({ value: count() })
      .from(categories);
    if (history?.value) return "they were added before";
    if (productCount?.value) return "the store already has products";
    if (categoryCount?.value) return "the store already has categories";
    return null;
  }

  const counts: SampleCounts = {
    products: productIds(catalogue).length,
    categories: catalogue.categories.length,
  };

  /**
   * Adds the samples to an empty store, once, in one transaction, with a
   * `store.samples_added` audit entry; with `apply` false, only says
   * whether it would. Returns what it added (or would), or why not.
   */
  async function install(
    actor: SampleActor,
    {
      apply = true,
      at = new Date(),
      createdBy = null,
    }: { apply?: boolean; at?: Date; createdBy?: string | null } = {},
  ): Promise<
    { added: SampleCounts; reason: null } | { added: null; reason: string }
  > {
    return db.transaction(async (tx) => {
      const within = tx as unknown as Database;
      // One install at a time, so two can't both find the store empty.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('store-samples'))`,
      );
      const reason = await blocked(within);
      if (reason) return { added: null, reason };
      if (!apply) return { added: counts, reason: null };
      const earliest = new Date(
        at.getTime() -
          (Math.max(0, ...catalogue.products.map((p) => p.daysAgo)) + 1) * day,
      );
      // Top-level categories first, then the ones under them.
      const ordered = [...catalogue.categories].sort(
        (a, b) => Number(!!a.input.parentId) - Number(!!b.input.parentId),
      );
      for (const sample of ordered)
        await tx.insert(categories).values({
          id: sample.id,
          position: sample.position,
          ...sampleCategoryRow(sample),
          createdAt: earliest,
          updatedAt: earliest,
        });
      for (const sample of catalogue.products) {
        const row = sampleProductRow(sample);
        const added = new Date(at.getTime() - sample.daysAgo * day);
        await tx.insert(products).values({
          id: sample.id,
          ...row.product,
          // Its order bump once the product it offers is in (below).
          ...noBump,
          createdBy,
          updatedBy: createdBy,
          createdAt: added,
          updatedAt: added,
          publishedAt: row.product.status === "active" ? added : null,
        });
        await tx.insert(variants).values(
          row.variants.map((variant) => ({
            ...variant,
            productId: sample.id,
            createdAt: added,
            updatedAt: added,
          })),
        );
      }
      const linkRows = catalogue.categories.flatMap((category) =>
        category.input.productIds.map((productId, position) => ({
          productId,
          categoryId: category.id,
          position,
        })),
      );
      if (linkRows.length) await tx.insert(links).values(linkRows);
      // The order bumps (PRD 126), now that every product is in.
      for (const sample of catalogue.products) {
        const { bumpProductId, bumpPrice, bumpText } =
          sampleProductRow(sample).product;
        if (bumpProductId)
          await tx
            .update(products)
            .set({ bumpProductId, bumpPrice, bumpText })
            .where(eq(products.id, sample.id));
      }
      // The bundles, once what they hold is in.
      let extra = 0;
      for (const sample of catalogue.bundles ?? [])
        if (await addBundle(within, sample, { at, createdBy })) extra++;
      // The courses sold alone, where the site has them.
      for (const sample of catalogue.courseProducts ?? [])
        if (await addCourseProduct(within, sample, { at, createdBy })) extra++;
      const added = {
        ...counts,
        products: counts.products - extras(catalogue).length + extra,
      };
      const offers = catalogue.products.filter(hasOffers).map((p) => p.id);
      await tx.insert(auditLog).values({
        id: randomUUID(),
        actorId: actor.actorId,
        actorEmail: actor.actorEmail,
        action: "store.samples_added",
        targetType: null,
        // With the samples that came with a payment plan or an order bump.
        details: { ...added, ...(offers.length ? { offers } : {}) },
      });
      return { added, reason: null };
    });
  }

  /**
   * The site patch's step for a store that had the samples before the
   * sample bundles (PRD 93, part D1) and the sample course's product (PRD
   * 99, part C1) existed: adds each one that isn't there, if the samples
   * were added and never removed, it was never deleted, its address is
   * free and what it holds (or sells) is there. A bundle goes on sale only
   * while each item it holds is an untouched sample (the sample course
   * included), and the course's product only while the course is the
   * template's, published and unedited, and no other product sells it;
   * otherwise it's a draft, so nothing an admin made their own is sold
   * without them saying so. Returns the titles added (or that would be,
   * with `apply` false), each draft saying so.
   */
  async function addMissing(
    actor: SampleActor,
    { apply = true, at = new Date() }: { apply?: boolean; at?: Date } = {},
  ): Promise<string[]> {
    const wanted = extras(catalogue);
    if (!wanted.length) return [];
    return db.transaction(async (tx) => {
      const within = tx as unknown as Database;
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('store-samples'))`,
      );
      const history = await tx
        .select({ action: auditLog.action, targetId: auditLog.targetId })
        .from(auditLog)
        .where(
          or(
            inArray(auditLog.action, [
              "store.samples_added",
              "store.samples_removed",
            ]),
            and(
              eq(auditLog.action, "store.product_deleted"),
              inArray(
                auditLog.targetId,
                wanted.map((sample) => sample.id),
              ),
            ),
          ),
        );
      if (
        !history.some((entry) => entry.action === "store.samples_added") ||
        history.some((entry) => entry.action === "store.samples_removed")
      )
        return [];
      const taken = await tx
        .select({ id: products.id, slug: products.slug })
        .from(products)
        .where(
          or(
            inArray(
              products.id,
              wanted.map((sample) => sample.id),
            ),
            inArray(
              products.slug,
              wanted.map((sample) => sample.input.slug),
            ),
          ),
        );
      // What's still the template's: the untouched sample products, and
      // the sample course while it's published as the template has it.
      const rows = await sampleRows(within);
      const fresh = untouchedSamples(rows, catalogue);
      const courseList = wanted.flatMap((sample) => [
        ...(sample.courseId ? [sample.courseId] : []),
        ...(sample.input.bundleItems ?? []).flatMap((item) =>
          item.courseId ? [item.courseId] : [],
        ),
      ]);
      // Courses a product sells already: theirs isn't added.
      const sold = courseList.length
        ? (
            await tx
              .select({ courseId: products.courseId })
              .from(products)
              .where(inArray(products.courseId, courseList))
          ).map((row) => row.courseId)
        : [];
      const courseRows = courseList.length
        ? await tx
            .select({
              id: courses.id,
              slug: courses.slug,
              title: courses.title,
              summary: courses.summary,
              status: courses.status,
            })
            .from(courses)
            .where(inArray(courses.id, courseList))
        : [];
      const untouchedItem = (item: {
        productId?: string | null;
        courseId?: string | null;
      }) => {
        if (item.courseId) {
          const course = courseRows.find((row) => row.id === item.courseId);
          return (
            !course ||
            (course.id === sampleCourse.id &&
              course.status === "published" &&
              course.slug === sampleCourse.slug &&
              course.title === sampleCourse.title &&
              course.summary === sampleCourse.summary)
          );
        }
        // One that isn't there isn't added (see addBundle).
        return (
          !item.productId ||
          !rows.products.some((row) => row.id === item.productId) ||
          fresh.products.has(item.productId)
        );
      };
      const added: string[] = [];
      for (const sample of wanted) {
        if (
          history.some((entry) => entry.targetId === sample.id) ||
          taken.some(
            (row) => row.id === sample.id || row.slug === sample.input.slug,
          )
        )
          continue;
        const { courseId } = sample;
        if (
          courseId &&
          (sold.includes(courseId) ||
            !courseRows.some((row) => row.id === courseId))
        )
          continue;
        const draft = courseId
          ? !untouchedItem({ courseId })
          : !(sample.input.bundleItems ?? []).every(untouchedItem);
        const title = !draft
          ? sample.input.title
          : courseId
            ? `${sample.input.title} (as a draft, as the course was edited)`
            : `${sample.input.title} (as a draft, as some of what it holds was edited)`;
        if (!apply) {
          added.push(title);
          continue;
        }
        const options = { at, createdBy: null, draft };
        if (
          !(courseId
            ? await addCourseProduct(within, sample, options)
            : await addBundle(within, sample, options))
        )
          continue;
        added.push(title);
        await tx.insert(auditLog).values({
          id: randomUUID(),
          actorId: actor.actorId,
          actorEmail: actor.actorEmail,
          action: "store.product_created",
          targetType: "product",
          targetId: sample.id,
          targetLabel: sample.input.title,
          details: {
            slug: sample.input.slug,
            status: draft ? "draft" : sample.input.status,
            sample: true,
            sitePatch: true,
          },
        });
      }
      return added;
    });
  }

  /**
   * The site patch's step for a store that had the samples before two of
   * them showed PRD 126: gives each such sample the template's payment plan
   * or order bump, once, with a `store.sample_offers_added` audit entry.
   * Only where the samples were added and never removed, the product never
   * had them, and its own row is still as it was added: its fields, its
   * variants and its categories. An order bump also needs the product it
   * offers to be there, unedited. Anything else is the admin's and stays
   * as it is. Returns what each got (or would, with `apply` false) or why
   * not; a product that has had them, or that's gone, isn't listed.
   */
  async function addOffers(
    actor: SampleActor,
    { apply = true, at = new Date() }: { apply?: boolean; at?: Date } = {},
  ): Promise<SampleOffer[]> {
    const all = [...catalogue.products, ...extras(catalogue)];
    const wanted = all.filter(hasOffers);
    if (!wanted.length) return [];
    return db.transaction(async (tx) => {
      const within = tx as unknown as Database;
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('store-samples'))`,
      );
      const history = await tx
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(
          inArray(auditLog.action, [
            "store.samples_added",
            "store.samples_removed",
          ]),
        );
      if (
        !history.some((entry) => entry.action === "store.samples_added") ||
        history.some((entry) => entry.action === "store.samples_removed")
      )
        return [];
      // Locked in id order, as every store write takes them, so a save at
      // the same time lands first (and the product is the admin's) or waits.
      await tx
        .select({ id: products.id })
        .from(products)
        .where(inArray(products.id, productIds(catalogue)))
        .orderBy(asc(products.id))
        .for("update");
      const rows = await sampleRows(within, { log: true });
      const results: SampleOffer[] = [];
      for (const sample of wanted) {
        const row = rows.products.find((each) => each.id === sample.id);
        if (!row || rows.offered.includes(sample.id)) continue;
        const state = sampleState(sample, rows);
        // It has them already, though nothing on record says how.
        if (state === "template") continue;
        const expected = sampleProductRow(sample).product;
        const plan = sample.input.instalments;
        const target = all.find((each) => each.id === expected.bumpProductId);
        const offer = [
          ...(plan
            ? [`a payment plan of ${plan.payments} monthly payments`]
            : []),
          ...(expected.bumpProductId
            ? [
                `an order bump offering ${target?.input.title ?? "another product"}`,
              ]
            : []),
        ].join(" and ");
        const result = (reason: string | null) =>
          results.push({
            id: sample.id,
            title: sample.input.title,
            offer,
            reason,
          });
        if (!state) {
          result("it was edited");
          continue;
        }
        if (expected.bumpProductId) {
          const there = rows.products.some(
            (each) => each.id === expected.bumpProductId,
          );
          if (!target || !there || !sampleState(target, rows)) {
            result(
              `${target?.input.title ?? "the product it offers"} ${
                there ? "was edited" : "isn't in the store"
              }`,
            );
            continue;
          }
        }
        result(null);
        if (!apply) continue;
        await tx
          .update(products)
          .set({
            bumpProductId: expected.bumpProductId,
            bumpPrice: expected.bumpPrice,
            bumpText: expected.bumpText,
            instalments: expected.instalments,
            instalmentPrice: expected.instalmentPrice,
            // An editor holding the old copy reloads rather than saving
            // over it.
            updatedAt: new Date(
              Math.max(at.getTime(), row.updatedAt.getTime() + 1),
            ),
          })
          .where(eq(products.id, sample.id));
        await tx.insert(auditLog).values({
          id: randomUUID(),
          actorId: actor.actorId,
          actorEmail: actor.actorEmail,
          action: offersAdded,
          targetType: "product",
          targetId: sample.id,
          targetLabel: sample.input.title,
          details: {
            sample: true,
            sitePatch: true,
            ...(plan ? { instalments: plan } : {}),
            ...(expected.bumpProductId
              ? {
                  bump: {
                    productId: expected.bumpProductId,
                    price: expected.bumpPrice,
                    text: expected.bumpText,
                  },
                }
              : {}),
          },
        });
      }
      return results;
    });
  }

  return {
    counts,
    install,
    addMissing,
    addOffers,

    /** Install, by the admin who installed the site template. */
    async installFor(userId: string) {
      const [found] = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, userId));
      return install(
        { actorId: userId, actorEmail: found?.email ?? userId },
        { createdBy: found ? userId : null },
      );
    },

    /** The untouched samples' ids (see untouchedSamples). */
    async untouched() {
      return untouchedSamples(await sampleRows(), catalogue);
    },

    /**
     * Deletes every untouched sample product and category, and keeps the
     * edited ones, which then lose their badge. Rows are locked first,
     * categories then products in id order as every store write takes
     * them, so a save at the same time either lands first (and the row
     * counts as edited) or waits. Categories that lose a product count as
     * saved, so an editor holding the old list reloads.
     */
    async remove(): Promise<StoreSamplesRemoved> {
      return db.transaction(async (tx) => {
        const within = tx as unknown as Database;
        await tx
          .select({ id: categories.id })
          .from(categories)
          .orderBy(asc(categories.id))
          .for("update");
        await tx
          .select({ id: products.id })
          .from(products)
          .where(inArray(products.id, productIds(catalogue)))
          .orderBy(asc(products.id))
          .for("update");
        const rows = await sampleRows(within);
        const gone = untouchedSamples(rows, catalogue);
        const removedProducts = [...gone.products];
        // A bundle first, then what it held (its items go with it).
        const removedBundles = (catalogue.bundles ?? [])
          .map((sample) => sample.id)
          .filter((id) => gone.products.has(id));
        const removedCategories = [...gone.categories];
        // Categories that stay but lose a product.
        const losing = [
          ...new Set(
            rows.links
              .filter(
                (link) =>
                  gone.products.has(link.productId) &&
                  !gone.categories.has(link.categoryId),
              )
              .map((link) => link.categoryId),
          ),
        ];
        if (losing.length) {
          const touched = rows.categories.filter((row) =>
            losing.includes(row.id),
          );
          const savedAt = new Date(
            Math.max(
              Date.now(),
              ...touched.map((row) => row.updatedAt.getTime() + 1),
            ),
          );
          await tx
            .update(categories)
            .set({ updatedAt: savedAt })
            .where(inArray(categories.id, losing));
        }
        if (removedBundles.length)
          await tx.delete(products).where(inArray(products.id, removedBundles));
        if (removedProducts.length)
          await tx
            .delete(products)
            .where(inArray(products.id, removedProducts));
        if (removedCategories.length)
          await tx
            .delete(categories)
            .where(inArray(categories.id, removedCategories));
        return {
          removed: {
            products: removedProducts.length,
            categories: removedCategories.length,
          },
          kept: {
            products: rows.products.length - removedProducts.length,
            categories:
              rows.categories.filter((row) =>
                categoryIds(catalogue).includes(row.id),
              ).length - removedCategories.length,
          },
        };
      });
    },

    /** The dry run's and the patch's one line about the store. */
    describe(
      result: { added: SampleCounts | null; reason: string | null },
      apply: boolean,
      missing: string[] = [],
      offers: SampleOffer[] = [],
    ) {
      const extra = [
        ...(missing.length
          ? [
              `${apply ? "Added" : "Adds"} the sample product${missing.length > 1 ? "s" : ""} ${missing.join(", ")}.`,
            ]
          : []),
        // A sample's payment plan or order bump (PRD 126), each in a
        // sentence: given, or left out and why.
        ...offers.map(({ title, offer, reason }) =>
          reason
            ? `Left the sample product ${title} without ${offer}, because ${reason}.`
            : `${apply ? "Gave" : "Gives"} the sample product ${title} ${offer}.`,
        ),
      ]
        .map((sentence) => ` ${sentence}`)
        .join("");
      if (!result.added)
        return `Store: no sample products added, because ${result.reason}.${extra}`;
      const what = `${result.added.products} sample products in ${result.added.categories} categories`;
      return apply
        ? `Store: added ${what}. Admin → Store can remove them.`
        : `Store: adds ${what}. Admin → Store can remove them.`;
    },
  };
}
export type StoreSamples = ReturnType<typeof createStoreSamples>;
