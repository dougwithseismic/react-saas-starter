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
 */
import { randomUUID } from "node:crypto";
import {
  categoryInputSchema,
  productInputSchema,
  type SampleCategory,
  type SampleProduct,
  type StoreSamplesRemoved,
  templateStore,
} from "@repo/contracts";
import {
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
  auditLog,
} = schema;
// A description an agent suggested (PRD 93, part C) isn't the product's
// content until someone uses it.
type ProductRow = Omit<
  typeof products.$inferSelect,
  "suggestedDescription" | "suggestedAt"
>;
type VariantRow = typeof variants.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;
type LinkRow = { productId: string; categoryId: string; position: number };

export type SampleCounts = { products: number; categories: number };
export type SampleCatalogue = {
  products: SampleProduct[];
  categories: SampleCategory[];
};
/** Who added the samples, for the audit log. */
export type SampleActor = { actorId: string; actorEmail: string };

const day = 24 * 60 * 60 * 1000;
const productIds = (catalogue: SampleCatalogue) =>
  catalogue.products.map((product) => product.id);
const categoryIds = (catalogue: SampleCatalogue) =>
  catalogue.categories.map((category) => category.id);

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

/**
 * The samples nobody has edited, by id: what carries the Sample badge and
 * what Remove sample products deletes. `rows` are the store's rows with
 * sample ids, every category (to find the ones under a sample) and the
 * links of either.
 */
export function untouchedSamples(
  rows: {
    products: ProductRow[];
    variants: VariantRow[];
    categories: CategoryRow[];
    links: LinkRow[];
  },
  catalogue: SampleCatalogue = templateStore,
): { products: Set<string>; categories: Set<string> } {
  const untouchedProducts = new Set<string>();
  for (const sample of catalogue.products) {
    const row = rows.products.find((each) => each.id === sample.id);
    if (!row) continue;
    const expected = sampleProductRow(sample);
    const own = rows.variants
      .filter((variant) => variant.productId === row.id)
      .sort((a, b) => a.position - b.position);
    if (
      productShape(row, own) !==
      productShape(expected.product, expected.variants)
    )
      continue;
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
      continue;
    untouchedProducts.add(row.id);
  }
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
   * transaction they share one connection.
   */
  async function sampleRows(within: Database = db) {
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
    return {
      products: productRows,
      variants: variantRows,
      categories: categoryRows,
      links: linkRows,
    };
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
    products: catalogue.products.length,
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
      await tx.insert(auditLog).values({
        id: randomUUID(),
        actorId: actor.actorId,
        actorEmail: actor.actorEmail,
        action: "store.samples_added",
        targetType: null,
        details: { ...counts },
      });
      return { added: counts, reason: null };
    });
  }

  return {
    counts,
    install,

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
    ) {
      if (!result.added)
        return `Store: no sample products added, because ${result.reason}.`;
      const what = `${result.added.products} sample products in ${result.added.categories} categories`;
      return apply
        ? `Store: added ${what}. Admin → Store can remove them.`
        : `Store: adds ${what}. Admin → Store can remove them.`;
    },
  };
}
export type StoreSamples = ReturnType<typeof createStoreSamples>;
