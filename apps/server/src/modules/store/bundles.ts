/*
 * Bundles (PRD 93, part D1): a product of kind `bundle` sells several
 * products, variants and courses as one, at its own price. Its items are
 * rows of store_bundle_items; this file reads them, works out what a bundle
 * can be bought as now (every item on sale, the buyer's picks, the
 * smallest stock), saves an editor's items, and takes back what a paid
 * bundle granted when an order is refunded or cancelled.
 *
 * A bundle's own variant never counts stock: its stock is its items'. At
 * checkout its items become lines of their own under the bundle's line
 * (priced at 0), so paying takes each one's stock, recording what it took,
 * and a course line opens the course for as long as the line stands.
 */
import {
  type AdminBundle,
  type AdminBundleItem,
  type BundleCandidates,
  type BundleItemInput,
  bundleSeparately,
  coursePath,
  opensCourse,
  type PublicBundle,
  type PublicBundleItem,
  type PublicVariant,
  priceRange,
  productPath,
  readCourseAccess,
  storeLimits,
  variantInStock,
  variantPrice,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { BillingTransaction } from "../billing/hooks.js";
import { viewerOf } from "../courses/service.js";
import { recordOrderEvent } from "./timeline.js";

const {
  storeBundleItems: bundleItems,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
  courses,
} = schema;
type Executor = Database | BillingTransaction;
type ProductRow = typeof products.$inferSelect;
type VariantRow = typeof variants.$inferSelect;
type ItemRow = typeof bundleItems.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;
export type BundleCourse = {
  id: string;
  slug: string;
  title: string;
  status: string;
  cover: { src: string; alt: string } | null;
  access: unknown;
  /** Its price sold alone (PRD 99, part C1), while its product is active. */
  price: number | null;
};

/** One of a bundle's items, with what it is now. */
export type LoadedItem = {
  item: ItemRow;
  /** The item's product (null for a course, or a product since deleted). */
  product: ProductRow | null;
  /** The product's variants, in order. */
  variants: VariantRow[];
  course: BundleCourse | null;
};

/** Why a bundle's item can't be bought now: off sale, or its variant not picked. */
export type ItemIssue = "unavailable" | "choose";

/** An item as these picks make it: the variant it comes as, or why there's none. */
export type Component = {
  loaded: LoadedItem;
  variant: VariantRow | null;
  /** The buyer picks its variant: a whole product with several on sale. */
  choosable: boolean;
  issue: ItemIssue | null;
};

const notAllowed = (message: string) => new HTTPException(400, { message });

/** "M / Blue": a variant's option values, empty without options. */
const optionsText = (variant: Pick<VariantRow, "options"> | null | undefined) =>
  variant?.options.join(" / ") ?? "";

/** The variants an item can come as: the one fixed, else every one on sale. */
function offeredOf(loaded: LoadedItem) {
  if (loaded.item.variantId)
    return loaded.variants.filter(
      (variant) => variant.id === loaded.item.variantId && variant.available,
    );
  return loaded.variants.filter((variant) => variant.available);
}

/**
 * Whether a product can be a bundle's product item: not a bundle, nor a
 * course's product (PRD 99, part C1), whose course is added as itself.
 */
const holdable = (product: Pick<ProductRow, "kind">) =>
  product.kind !== "bundle" && product.kind !== "course";

/** Whether a product's stock limits what can be bought. */
const limited = (product: ProductRow | null) =>
  !!product?.trackStock && !product.sellWhenOut;

/** Bundles' items, with their products, variants and courses, by bundle id. */
export async function loadBundles(executor: Executor, bundleIds: string[]) {
  const out = new Map<string, LoadedItem[]>();
  const ids = [...new Set(bundleIds)];
  if (!ids.length) return out;
  const rows = await executor
    .select()
    .from(bundleItems)
    .where(inArray(bundleItems.bundleId, ids))
    .orderBy(asc(bundleItems.bundleId), asc(bundleItems.position));
  const productIds = [
    ...new Set(rows.flatMap((row) => (row.productId ? [row.productId] : []))),
  ];
  const courseIds = [
    ...new Set(rows.flatMap((row) => (row.courseId ? [row.courseId] : []))),
  ];
  const [productRows, variantRows, courseRows] = await Promise.all([
    productIds.length
      ? executor.select().from(products).where(inArray(products.id, productIds))
      : [],
    productIds.length
      ? executor
          .select()
          .from(variants)
          .where(inArray(variants.productId, productIds))
          .orderBy(asc(variants.position))
      : [],
    courseIds.length
      ? executor
          .select({
            id: courses.id,
            slug: courses.slug,
            title: courses.title,
            status: courses.status,
            cover: courses.cover,
            access: courses.access,
            price: products.price,
          })
          .from(courses)
          .leftJoin(
            products,
            and(
              eq(products.courseId, courses.id),
              eq(products.status, "active"),
            ),
          )
          .where(inArray(courses.id, courseIds))
      : [],
  ]);
  const productOf = new Map(productRows.map((row) => [row.id, row]));
  const courseOf = new Map(courseRows.map((row) => [row.id, row]));
  const variantsOf = new Map<string, VariantRow[]>();
  for (const row of variantRows)
    variantsOf.set(row.productId, [
      ...(variantsOf.get(row.productId) ?? []),
      row,
    ]);
  for (const id of ids) out.set(id, []);
  for (const item of rows)
    out.get(item.bundleId)?.push({
      item,
      product: item.productId ? (productOf.get(item.productId) ?? null) : null,
      variants: item.productId ? (variantsOf.get(item.productId) ?? []) : [],
      course: item.courseId ? (courseOf.get(item.courseId) ?? null) : null,
    });
  return out;
}

/**
 * An item with the buyer's pick: a course on the site, or a product on
 * sale (never a bundle, nor a course's product: the course is the item) as
 * its fixed variant, its only one on sale, or the one picked.
 */
export function resolveItem(
  loaded: LoadedItem,
  chosen: string | undefined,
): Component {
  const off = (issue: ItemIssue): Component => ({
    loaded,
    variant: null,
    choosable: issue === "choose",
    issue,
  });
  if (loaded.item.courseId)
    return loaded.course?.status === "published"
      ? { loaded, variant: null, choosable: false, issue: null }
      : off("unavailable");
  const product = loaded.product;
  if (product?.status !== "active" || !holdable(product))
    return off("unavailable");
  const offered = offeredOf(loaded);
  if (!offered.length) return off("unavailable");
  if (loaded.item.variantId || offered.length === 1)
    return {
      loaded,
      variant: offered[0] ?? null,
      choosable: false,
      issue: null,
    };
  const picked = offered.find((variant) => variant.id === chosen);
  return picked
    ? { loaded, variant: picked, choosable: true, issue: null }
    : off("choose");
}

/** A bundle's items with these picks. */
export const resolveBundle = (
  items: LoadedItem[],
  choices: Record<string, string>,
) => items.map((loaded) => resolveItem(loaded, choices[loaded.item.id]));

/** The picks that mean something for this bundle: a whole product's variant on sale. */
export function cleanChoices(
  items: LoadedItem[],
  choices: Record<string, string> | undefined,
) {
  const kept: Record<string, string> = {};
  for (const loaded of items) {
    const chosen = choices?.[loaded.item.id];
    if (!chosen || loaded.item.variantId || loaded.item.courseId) continue;
    if (offeredOf(loaded).some((variant) => variant.id === chosen))
      kept[loaded.item.id] = chosen;
  }
  return kept;
}

/**
 * What one bundle takes of each variant whose stock is counted: the
 * items' quantities, added up when two items are the same variant.
 */
export function perBundle(components: Component[]) {
  const needs = new Map<string, number>();
  for (const { loaded, variant } of components)
    if (variant && limited(loaded.product))
      needs.set(
        variant.id,
        (needs.get(variant.id) ?? 0) + loaded.item.quantity,
      );
  return needs;
}

/**
 * How many bundles the shelf holds: the fewest any item's stock allows,
 * after what's already taken (`taken`: holds and earlier cart lines). Null
 * when no item counts stock.
 */
export function bundleUnits(
  components: Component[],
  stockOf: (variantId: string) => number,
  taken: (variantId: string) => number,
) {
  let units: number | null = null;
  for (const [variantId, need] of perBundle(components)) {
    const free = Math.max(0, stockOf(variantId) - taken(variantId));
    const fits = Math.floor(free / need);
    units = units === null ? fits : Math.min(units, fits);
  }
  return units;
}

/**
 * The most bundles that could be bought with the best picks, for its page
 * and cards (holds left out, as a product page leaves them out): every item
 * must be on sale, and each counted item's best variant decides.
 */
export function bestUnits(items: LoadedItem[]) {
  let units: number | null = null;
  for (const loaded of items) {
    if (resolveItem(loaded, undefined).issue === "unavailable") return 0;
    if (!loaded.product || !limited(loaded.product)) continue;
    const most = Math.max(
      0,
      ...offeredOf(loaded).map((variant) =>
        Math.floor(Math.max(variant.stock, 0) / loaded.item.quantity),
      ),
    );
    units = units === null ? most : Math.min(units, most);
  }
  return units;
}

/** A variant as a product page shows it. */
export function publicVariantOf(
  product: ProductRow,
  variant: VariantRow,
): PublicVariant {
  return {
    id: variant.id,
    options: variant.options,
    sku: variant.sku,
    price: variant.price,
    compareAtPrice: variant.compareAtPrice,
    image: variant.image,
    available: variant.available,
    inStock: variantInStock(product, variant),
    left:
      product.trackStock && variant.stock <= storeLimits.lowStock
        ? variant.stock
        : null,
  };
}

/** A bundle's own variant on its page and cards: in stock when its items are. */
export function bundleVariant(
  product: ProductRow,
  variant: VariantRow,
  items: LoadedItem[],
): PublicVariant {
  const units = bestUnits(items);
  return {
    ...publicVariantOf(product, variant),
    inStock: units === null || units > 0,
    left: units !== null && units <= storeLimits.lowStock ? units : null,
  };
}

/** A bundle's "What's included", for its page. */
export function publicBundle(items: LoadedItem[]): PublicBundle {
  return {
    items: items.map((loaded): PublicBundleItem => {
      const { item, product, course } = loaded;
      // Only what's live shows its title, image and price: a draft
      // product or an unpublished course is a placeholder.
      if (item.courseId) {
        const live = course?.status === "published" ? course : null;
        return {
          id: item.id,
          kind: "course",
          title: live?.title ?? "A course no longer offered",
          quantity: 1,
          image: live?.cover?.src ?? null,
          path: live ? coursePath(live.slug) : null,
          productKind: null,
          options: [],
          variants: [],
          price: live?.price ?? null,
        };
      }
      const sold =
        product && product.status === "active" && holdable(product)
          ? product
          : null;
      const offered = sold ? offeredOf(loaded) : [];
      const choosable = !item.variantId && offered.length > 1;
      const fixed = item.variantId
        ? loaded.variants.find((variant) => variant.id === item.variantId)
        : undefined;
      return {
        id: item.id,
        kind: "product",
        title: sold?.title ?? "A product no longer sold",
        quantity: item.quantity,
        image: sold ? (fixed?.image ?? sold.media[0]?.src ?? null) : null,
        path: sold ? productPath(sold.slug) : null,
        productKind: sold
          ? sold.kind === "digital"
            ? "digital"
            : "physical"
          : null,
        options: choosable && sold ? sold.options : [],
        variants: sold
          ? offered.map((variant) => publicVariantOf(sold, variant))
          : [],
        price: sold?.price ?? null,
      };
    }),
    needsAccount: items.some((loaded) => !!loaded.item.courseId),
  };
}

/** A bundle's items in its editor, with what they cost on their own now. */
export function adminBundle(items: LoadedItem[]): AdminBundle {
  return {
    items: items.map((loaded): AdminBundleItem => {
      const { item, product, course } = loaded;
      if (item.courseId)
        return {
          id: item.id,
          kind: "course",
          productId: null,
          variantId: null,
          courseId: item.courseId,
          quantity: item.quantity,
          title: course?.title ?? "A deleted course",
          variantTitle: "",
          productKind: null,
          status: course?.status ?? "deleted",
          image: course?.cover?.src ?? null,
          price: course?.price ?? null,
          choice: false,
          variants: [],
        };
      const fixed = item.variantId
        ? loaded.variants.find((variant) => variant.id === item.variantId)
        : undefined;
      const range = product
        ? priceRange(product, fixed ? [fixed] : loaded.variants)
        : null;
      return {
        id: item.id,
        kind: "product",
        productId: item.productId,
        variantId: item.variantId,
        courseId: null,
        quantity: item.quantity,
        title: product?.title ?? "A deleted product",
        variantTitle: optionsText(fixed),
        productKind: product?.kind === "digital" ? "digital" : "physical",
        status: product?.status ?? "deleted",
        image: fixed?.image ?? product?.media[0]?.src ?? null,
        price:
          range?.min ??
          (fixed && product ? variantPrice(product, fixed) : null),
        choice: !item.variantId && loaded.variants.length > 1,
        variants: product
          ? loaded.variants.map((variant) => ({
              id: variant.id,
              title: optionsText(variant),
              price: variantPrice(product, variant),
              available: variant.available,
            }))
          : [],
      };
    }),
    separately: bundleSeparately(publicBundle(items).items),
  };
}

const sameItem = (
  a: Pick<ItemRow, "productId" | "variantId" | "courseId">,
  b: Pick<ItemRow, "productId" | "variantId" | "courseId">,
) =>
  (a.productId ?? null) === (b.productId ?? null) &&
  (a.variantId ?? null) === (b.variantId ?? null) &&
  (a.courseId ?? null) === (b.courseId ?? null);

/**
 * Saves a bundle's items, in the bundle's save (its row locked). Each must
 * be a product that isn't a bundle (and its variant one of its own), or a
 * course; none twice. An item kept keeps its id, so carts' picks for it
 * still stand. The products are share-locked, so one can't become a
 * bundle while it's added.
 */
export async function saveBundleItems(
  tx: BillingTransaction,
  bundleId: string,
  inputs: BundleItemInput[],
) {
  if (inputs.length > storeLimits.bundleItems)
    throw notAllowed(`A bundle holds ${storeLimits.bundleItems} items at most`);
  const wanted = inputs.map((input) => ({
    productId: input.productId ?? null,
    variantId: input.variantId ?? null,
    courseId: input.courseId ?? null,
    quantity: input.quantity ?? 1,
  }));
  const productIds = [
    ...new Set(
      wanted.flatMap((item) => (item.productId ? [item.productId] : [])),
    ),
  ].sort();
  const courseIds = [
    ...new Set(
      wanted.flatMap((item) => (item.courseId ? [item.courseId] : [])),
    ),
  ];
  if (productIds.includes(bundleId))
    throw notAllowed("A bundle can't hold itself");
  const [found, variantRows, courseRows] = await Promise.all([
    productIds.length
      ? tx
          .select({
            id: products.id,
            title: products.title,
            kind: products.kind,
          })
          .from(products)
          .where(inArray(products.id, productIds))
          .orderBy(asc(products.id))
          .for("share")
      : [],
    productIds.length
      ? tx
          .select({ id: variants.id, productId: variants.productId })
          .from(variants)
          .where(inArray(variants.productId, productIds))
      : [],
    courseIds.length
      ? tx
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .where(inArray(courses.id, courseIds))
      : [],
  ]);
  const productOf = new Map(found.map((row) => [row.id, row]));
  const courseOf = new Map(courseRows.map((row) => [row.id, row]));
  for (const [index, item] of wanted.entries()) {
    const title = item.productId
      ? productOf.get(item.productId)?.title
      : item.courseId
        ? courseOf.get(item.courseId)?.title
        : undefined;
    if (item.productId) {
      const product = productOf.get(item.productId);
      if (!product)
        throw notAllowed(
          "One of its products was deleted. Reload and try again.",
        );
      if (product.kind === "bundle")
        throw notAllowed(
          `${product.title} is a bundle: a bundle can't hold another bundle`,
        );
      if (product.kind === "course")
        throw notAllowed(
          `${product.title} sells a course: add the course itself instead`,
        );
      if (
        item.variantId &&
        !variantRows.some(
          (row) => row.id === item.variantId && row.productId === product.id,
        )
      )
        throw notAllowed(
          `That variant isn't one of ${product.title}'s. Reload and try again.`,
        );
    } else if (item.courseId && !courseOf.has(item.courseId))
      throw notAllowed("One of its courses was deleted. Reload and try again.");
    if (wanted.slice(0, index).some((other) => sameItem(other, item)))
      throw notAllowed(
        `${title ?? "An item"} is in the bundle twice: give it a quantity instead`,
      );
  }
  const current = await tx
    .select()
    .from(bundleItems)
    .where(eq(bundleItems.bundleId, bundleId));
  const used = new Set<string>();
  const rows = wanted.map((item, position) => {
    const kept = current.find(
      (row) => !used.has(row.id) && sameItem(row, item),
    );
    if (kept) used.add(kept.id);
    return { id: kept?.id ?? crypto.randomUUID(), bundleId, position, ...item };
  });
  const gone = current.filter((row) => !used.has(row.id)).map((row) => row.id);
  if (gone.length)
    await tx.delete(bundleItems).where(inArray(bundleItems.id, gone));
  for (const row of rows)
    await tx
      .insert(bundleItems)
      .values(row)
      .onConflictDoUpdate({
        target: bundleItems.id,
        set: { position: row.position, quantity: row.quantity },
      });
}

/** Whether a product is an item of any bundle (so it can't become one). */
export async function inAnyBundle(executor: Executor, productId: string) {
  const [row] = await executor
    .select({ id: bundleItems.id })
    .from(bundleItems)
    .where(eq(bundleItems.productId, productId))
    .limit(1);
  return !!row;
}

/**
 * The bundles on sale holding a product, for "Get it in a bundle": a
 * course's product (PRD 99, part C1) by its course.
 */
export async function bundlesHolding(
  executor: Executor,
  product: Pick<ProductRow, "id" | "courseId">,
) {
  const rows = await executor
    .selectDistinct({
      id: products.id,
      slug: products.slug,
      title: products.title,
      price: products.price,
    })
    .from(bundleItems)
    .innerJoin(products, eq(products.id, bundleItems.bundleId))
    .where(
      and(
        product.courseId
          ? eq(bundleItems.courseId, product.courseId)
          : eq(bundleItems.productId, product.id),
        eq(products.status, "active"),
        eq(products.kind, "bundle"),
      ),
    )
    .orderBy(asc(products.title))
    .limit(6);
  return rows.map(({ slug, title, price }) => ({ slug, title, price }));
}

/**
 * What the bundle editor's search finds: products that aren't bundles or a
 * course's product, and courses.
 */
export async function bundleCandidates(
  db: Database,
  q: string | undefined,
  exclude?: string,
): Promise<BundleCandidates> {
  const term = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
  const [productRows, courseRows] = await Promise.all([
    db
      .select()
      .from(products)
      .where(
        and(
          notInArray(products.kind, ["bundle", "course"]),
          ne(products.status, "archived"),
          exclude ? ne(products.id, exclude) : undefined,
          term
            ? or(
                ilike(products.title, term),
                ilike(products.slug, term),
                sql`exists (select 1 from ${variants} where ${variants.productId} = ${products.id} and ${variants.sku} ilike ${term})`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(products.updatedAt))
      .limit(20),
    db
      .select({
        id: courses.id,
        title: courses.title,
        slug: courses.slug,
        status: courses.status,
        cover: courses.cover,
      })
      .from(courses)
      .where(
        term
          ? or(ilike(courses.title, term), ilike(courses.slug, term))
          : undefined,
      )
      .orderBy(desc(courses.updatedAt))
      .limit(10),
  ]);
  const variantRows = productRows.length
    ? await db
        .select()
        .from(variants)
        .where(
          inArray(
            variants.productId,
            productRows.map((row) => row.id),
          ),
        )
        .orderBy(asc(variants.position))
    : [];
  return {
    products: productRows.map((row) => {
      const list = variantRows.filter(
        (variant) => variant.productId === row.id,
      );
      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        kind: row.kind === "digital" ? "digital" : "physical",
        status: row.status as BundleCandidates["products"][number]["status"],
        image: row.media[0]?.src ?? null,
        price: priceRange(row, list)?.min ?? row.price,
        variants: list.map((variant) => ({
          id: variant.id,
          title: optionsText(variant),
          price: variantPrice(row, variant),
          available: variant.available,
        })),
      };
    }),
    courses: courseRows.map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      image: row.cover?.src ?? null,
    })),
  };
}

/**
 * How the bundles have sold over the last `days` (for the agents'
 * bundle_results): paid orders with each, units, what their lines took
 * (less orders refunded in full or cancelled), and the share of the
 * store's paid orders with a bundle. Every bundle is listed, sold or not.
 */
export async function bundleResults(
  db: Database,
  input: { days: number; bundleId?: string },
  now = new Date(),
) {
  const since = new Date(now.getTime() - input.days * 86_400_000);
  const paid = sql`o.status in ('paid', 'partially_refunded', 'refunded') and o.paid_at >= ${since}`;
  const [rows, sold, [all]] = await Promise.all([
    db
      .select()
      .from(products)
      .where(
        and(
          eq(products.kind, "bundle"),
          input.bundleId ? eq(products.id, input.bundleId) : undefined,
        ),
      )
      .orderBy(desc(products.updatedAt))
      .limit(50),
    db.execute<{
      id: string;
      currency: string;
      orders: unknown;
      units: unknown;
      amount: unknown;
      taken_back: unknown;
    }>(sql`
      select i.product_id as id, o.currency,
        count(distinct o.id) as orders,
        coalesce(sum(i.quantity), 0) as units,
        coalesce(sum(i.unit_price * i.quantity) filter (
          where o.cancelled_at is null and o.status <> 'refunded'), 0) as amount,
        count(distinct o.id) filter (
          where o.cancelled_at is not null or o.status = 'refunded') as taken_back
      from store_order_items i
      join store_orders o on o.id = i.order_id
      where i.kind = 'bundle' and i.product_id is not null and ${paid}
      group by 1, 2`),
    db.execute<{ orders: unknown; bundled: unknown }>(sql`
      select count(*) as orders,
        count(*) filter (where exists (
          select 1 from store_order_items i
          where i.order_id = o.id and i.kind = 'bundle')) as bundled
      from store_orders o
      where ${paid}`),
  ]).then(([list, money, totals]) => [list, money.rows, totals.rows] as const);
  const loaded = await loadBundles(
    db,
    rows.map((row) => row.id),
  );
  const orders = Number(all?.orders ?? 0);
  const bundled = Number(all?.bundled ?? 0);
  return {
    days: input.days,
    orders,
    ordersWithBundle: bundled,
    attachRate: orders ? bundled / orders : 0,
    bundles: rows.map((row) => {
      const items = loaded.get(row.id) ?? [];
      const mine = sold.filter((each) => each.id === row.id);
      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        path: productPath(row.slug),
        status: row.status,
        price: row.price,
        separately: adminBundle(items).separately,
        items: items.length,
        orders: mine.reduce((sum, each) => sum + Number(each.orders), 0),
        units: mine.reduce((sum, each) => sum + Number(each.units), 0),
        takenBack: mine.reduce((sum, each) => sum + Number(each.taken_back), 0),
        revenue: mine.map((each) => ({
          currency: each.currency,
          amount: Number(each.amount),
        })),
      };
    }),
  };
}

/**
 * What a signed-in buyer already has of a bundle's items: a course they
 * can open (by any grant: a plan, a purchase, free), or a download they
 * bought in an order that stands. A note for the page; it never stops a sale.
 */
export async function ownedOf(
  db: Database,
  userId: string,
  items: LoadedItem[],
) {
  const owned: { id: string; title: string }[] = [];
  const courseItems = items.filter((loaded) => loaded.course);
  if (courseItems.length) {
    const found = await viewerOf(db, userId);
    // As a visitor sees it: an admin opens everything, which isn't owning.
    const viewer = found ? { ...found.viewer, staff: false } : null;
    for (const { item, course } of courseItems)
      if (
        viewer &&
        course &&
        opensCourse(
          { id: course.id, access: readCourseAccess(course.access) },
          viewer,
        )
      )
        owned.push({ id: item.id, title: course.title });
  }
  const digital = items.filter((loaded) => loaded.product?.kind === "digital");
  if (digital.length) {
    const bought = await db
      .selectDistinct({ productId: orderItems.productId })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orders.userId, userId),
          inArray(orders.status, ["paid", "partially_refunded"]),
          isNull(orders.cancelledAt),
          isNull(orderItems.revokedAt),
          inArray(
            orderItems.productId,
            digital.map((loaded) => loaded.product?.id ?? ""),
          ),
        ),
      );
    const ids = new Set(bought.map((row) => row.productId));
    for (const { item, product } of digital)
      if (product && ids.has(product.id))
        owned.push({ id: item.id, title: product.title });
  }
  const order = new Map(items.map((loaded, index) => [loaded.item.id, index]));
  return owned.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/**
 * The order lines that are grants, which a refund or cancel takes back: a
 * bundle's items, and a course's own line (PRD 99, part C1).
 */
export const grantLine = or(
  isNotNull(orderItems.bundleLineId),
  eq(orderItems.kind, "course"),
);

/** "2 × Tote (Sand)", "Course: Zero to one": a grant as the timeline names it. */
export const grantText = (
  line: Pick<OrderItemRow, "kind" | "title" | "variantTitle" | "quantity">,
) =>
  line.kind === "course"
    ? `the course ${line.title}`
    : `${line.quantity} × ${line.title}${line.variantTitle ? ` (${line.variantTitle})` : ""}`;

/**
 * Takes back what a paid order granted (`ids`, or every grant): a bundle's
 * items, and a course bought alone (PRD 99, part C1). A course closes
 * (unless another grant opens it: the enrolment stays) and a download
 * stops. Stock goes back as for any line, only on a cancel, which puts back
 * each line's `stock_taken`. Each grant is taken back once: doing it again
 * changes nothing. Noted on the timeline.
 */
export async function revokeGrants(
  tx: BillingTransaction,
  input: {
    orderId: string;
    ids: string[] | null;
    why: string;
    actorId?: string | null;
    at?: Date;
  },
) {
  if (input.ids && !input.ids.length) return { revoked: [] };
  const at = input.at ?? new Date();
  const revoked = await tx
    .update(orderItems)
    .set({ revokedAt: at })
    .where(
      and(
        eq(orderItems.orderId, input.orderId),
        grantLine,
        isNull(orderItems.revokedAt),
        input.ids ? inArray(orderItems.id, input.ids) : undefined,
      ),
    )
    .returning();
  if (!revoked.length) return { revoked };
  await recordOrderEvent(tx, {
    orderId: input.orderId,
    kind: "revoked",
    message: `${input.why}: took back ${revoked.map(grantText).join(", ")}`,
    actorId: input.actorId ?? null,
    at,
  });
  return { revoked };
}
