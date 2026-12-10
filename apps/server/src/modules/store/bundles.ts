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
 *
 * A plan (part D2) is an item too: "N months of Pro", a prepaid term in
 * plan_grants, or the plan's subscription, which checkout starts with the
 * bundle on its first invoice. A bundle holds one plan at most.
 */
import {
  type AdminBundle,
  type AdminBundleItem,
  type BundleCandidates,
  type BundleItemInput,
  bundleSeparately,
  coursePath,
  isAccountKind,
  opensCourse,
  type PublicBundle,
  type PublicBundleItem,
  type PublicVariant,
  paidPlanIdSchema,
  planItemTitle,
  priceRange,
  productPath,
  readCourseAccess,
  selfGrantKinds,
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
import type { Logger } from "../../lib/logger.js";
import type { BillingTransaction } from "../billing/hooks.js";
import { revokePlanGrants } from "../billing/plan-grants.js";
import { viewerOf } from "../courses/service.js";
import { recordOrderEvent } from "./timeline.js";

const {
  storeBundleItems: bundleItems,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
  eventTickets: tickets,
  bookings,
  bookingCredits: credits,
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
  /** The item's product (null for a course or a plan, or a product since deleted). */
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
 * course's product (PRD 99, part C1), whose course is added as itself,
 * nor a page's own (PRD 94, part C), sold from its page alone.
 */
const unholdable = ["bundle", ...selfGrantKinds] as const;
const holdable = (product: Pick<ProductRow, "kind">) =>
  !(unholdable as readonly string[]).includes(product.kind);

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
  // A plan is always there to give; checkout checks it can be bought.
  if (loaded.item.plan)
    return { loaded, variant: null, choosable: false, issue: null };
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

/**
 * A sold bundle's picks, from its items' order lines: each whole product's
 * variant, in the items' order. The fixed items' lines are taken first, so
 * a pick of the same product is matched to what's left. Shared by a failed
 * payment's put-back and an abandoned checkout's resume link (PRD 151).
 */
export function picksOf(
  items: LoadedItem[],
  lines: { productId: string | null; variantId: string | null }[],
) {
  const parts = [...lines];
  const take = (match: (part: (typeof parts)[number]) => boolean) => {
    const index = parts.findIndex(match);
    return index >= 0 ? parts.splice(index, 1)[0] : undefined;
  };
  for (const { item } of items)
    if (item.productId && item.variantId)
      take(
        (part) =>
          part.productId === item.productId &&
          part.variantId === item.variantId,
      );
  const choices: Record<string, string> = {};
  for (const { item } of items) {
    if (!item.productId || item.variantId) continue;
    const part = take(
      (part) => part.productId === item.productId && !!part.variantId,
    );
    if (part?.variantId) choices[item.id] = part.variantId;
  }
  return choices;
}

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

/** A bundle item's plan and months, for a plan item (part D2). */
export function planOf(item: Pick<ItemRow, "plan" | "months">) {
  const plan = paidPlanIdSchema.safeParse(item.plan).data;
  return plan ? { plan, months: item.months ?? null } : null;
}

/** Whether a bundle starts its plan's subscription at checkout (part D2). */
export const startsSubscription = (items: LoadedItem[]) =>
  items.some((loaded) => !!loaded.item.plan && loaded.item.months === null);

/** A bundle's "What's included", for its page. */
export function publicBundle(items: LoadedItem[]): PublicBundle {
  return {
    items: items.map((loaded): PublicBundleItem => {
      const { item, product, course } = loaded;
      const plan = planOf(item);
      if (plan)
        return {
          id: item.id,
          kind: "plan",
          title: planItemTitle(plan.plan, plan.months),
          quantity: 1,
          image: null,
          path: null,
          productKind: null,
          options: [],
          variants: [],
          price: null,
          ...plan,
        };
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
    needsAccount: items.some(
      (loaded) => !!loaded.item.courseId || !!loaded.item.plan,
    ),
    startsSubscription: startsSubscription(items),
  };
}

/** A bundle's items in its editor, with what they cost on their own now. */
export function adminBundle(items: LoadedItem[]): AdminBundle {
  return {
    items: items.map((loaded): AdminBundleItem => {
      const { item, product, course } = loaded;
      const plan = planOf(item);
      if (plan)
        return {
          id: item.id,
          kind: "plan",
          productId: null,
          variantId: null,
          courseId: null,
          quantity: 1,
          title: planItemTitle(plan.plan, plan.months),
          variantTitle: "",
          productKind: null,
          status: "active",
          image: null,
          price: null,
          choice: false,
          variants: [],
          ...plan,
        };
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
  a: Pick<ItemRow, "productId" | "variantId" | "courseId" | "plan">,
  b: Pick<ItemRow, "productId" | "variantId" | "courseId" | "plan">,
) =>
  (a.productId ?? null) === (b.productId ?? null) &&
  (a.variantId ?? null) === (b.variantId ?? null) &&
  (a.courseId ?? null) === (b.courseId ?? null) &&
  (a.plan ?? null) === (b.plan ?? null);

/**
 * Saves a bundle's items, in the bundle's save (its row locked). Each must
 * be a product that isn't a bundle (and its variant one of its own), a
 * course, or a plan (part D2: one at most, and a plan that starts its
 * subscription goes with nothing to post); none twice. An item kept keeps its id, so carts' picks for it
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
    plan: input.plan ?? null,
    months: input.plan ? (input.months ?? null) : null,
    quantity: input.plan ? 1 : (input.quantity ?? 1),
  }));
  const plans = wanted.filter((item) => item.plan);
  if (plans.length > 1) throw notAllowed("A bundle gives one plan at most");
  const subscribes = plans.some((item) => item.months === null);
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
        : (item.plan ?? undefined);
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
      if (product.kind === "page")
        throw notAllowed(
          `${product.title} unlocks a page, which is sold from the page alone`,
        );
      if (product.kind === "ticket")
        throw notAllowed(
          `${product.title} is an event's tickets, which are sold from the event's page alone`,
        );
      if (product.kind === "booking")
        throw notAllowed(
          `${product.title} is a booked session, which is booked from its own page alone`,
        );
      if (subscribes && product.kind === "physical")
        throw notAllowed(
          `${product.title} is posted: a bundle that starts a subscription can't hold anything to post. Give months of the plan instead, or take it out.`,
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
        set: {
          position: row.position,
          quantity: row.quantity,
          months: row.months,
        },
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
          notInArray(products.kind, [...unholdable]),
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
        // Its plan (part D2): months of it, or the subscription it starts.
        plan:
          items.flatMap((loaded) => {
            const given = planOf(loaded.item);
            return given
              ? [
                  {
                    ...given,
                    title: planItemTitle(given.plan, given.months),
                    startsSubscription: given.months === null,
                  },
                ]
              : [];
          })[0] ?? null,
        upgradeFloor: row.upgradeFloor,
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
          // A payment plan paused or stopped short opens nothing (PRD 126).
          isNull(orders.suspendedAt),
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

/** Stripe's call that ends a subscription now (part D2). */
export type CancelSubscription = (input: {
  subscriptionId: string;
  idempotencyKey: string;
}) => Promise<void>;

/**
 * Asks Stripe to end the subscription a revoked bundle started (part D2),
 * once the transaction that revoked it has committed. Stripe's webhook
 * records the end. A failure is logged and noted on the order's timeline,
 * so someone ends it in Stripe's dashboard.
 */
export async function endSubscription(
  deps: {
    cancel?: CancelSubscription | null;
    db?: Database;
    logger?: Pick<Logger, "warn">;
  },
  orderId: string,
  subscriptionId: string,
  // What asks this time (a payment plan's invoice, PRD 126), so a later
  // ask is a new try: Stripe replays a key's first answer, failure too.
  ask?: string,
) {
  try {
    if (!deps.cancel) throw new Error("Stripe isn't set up");
    await deps.cancel({
      subscriptionId,
      idempotencyKey: `store-subscription-cancel-${subscriptionId}${ask ? `-${ask}` : ""}`,
    });
  } catch (error) {
    deps.logger?.warn(
      {
        orderId,
        subscriptionId,
        errorName: error instanceof Error ? error.name : "Error",
      },
      "The subscription a taken-back bundle started wasn't ended: end it in Stripe",
    );
    if (deps.db)
      await recordOrderEvent(deps.db, {
        orderId,
        kind: "note",
        message: `Stripe didn't end the subscription this order started (${subscriptionId}). Cancel it in Stripe's dashboard.`,
      }).catch(() => {});
  }
}

/**
 * What a buyer paid for the bundle's items they already have (part D2's
 * fair upgrade price): for each course or download they bought on its own,
 * in an order of theirs that stands, in this currency, the most one unit
 * really cost them: its price less its share of the order's discount and of
 * what's come back since. One they got free, in a plan or in another
 * bundle, paid nothing. One on a payment plan (PRD 126) counts what its
 * payments have paid so far, and nothing while it's paused or stopped
 * short. Returns the sum, the titles of the items it counted, and each
 * item's part (for crediting it once per cart).
 */
export async function paidForOwned(
  executor: Executor,
  userId: string,
  items: LoadedItem[],
  currency: string,
) {
  const owned = items.filter(
    (loaded) => loaded.item.courseId || loaded.product?.kind === "digital",
  );
  const courseIds = owned.flatMap((loaded) =>
    loaded.item.courseId ? [loaded.item.courseId] : [],
  );
  const productIds = owned.flatMap((loaded) =>
    loaded.product?.kind === "digital" ? [loaded.product.id] : [],
  );
  if (!courseIds.length && !productIds.length) return creditOf([]);
  const rows = await executor
    .select({
      courseId: orderItems.courseId,
      productId: orderItems.productId,
      kind: orderItems.kind,
      // What one unit really cost: its price less its share of the order's
      // discount code, and less its share of what's been refunded or lost
      // in a chargeback since. A payment plan's one line is priced at what
      // all its payments add up to, and its order's subtotal is what the
      // paid ones have: the lesser is what's been paid for it.
      paid: sql<number>`coalesce(max(round(
        (case when ${orders.instalments} is null then ${orderItems.unitPrice}
          else least(${orderItems.unitPrice}, ${orders.subtotal}) end)::numeric
        * greatest(${orders.subtotal} - ${orders.discount}, 0)
        / nullif(${orders.subtotal}, 0)
        * greatest(${orders.total} - ${orders.amountRefunded} - ${orders.amountDisputed}, 0)
        / nullif(${orders.total}, 0)
      )), 0)`.mapWith(Number),
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.userId, userId),
        inArray(orders.status, ["paid", "partially_refunded"]),
        isNull(orders.cancelledAt),
        // A payment plan paused or stopped short opens nothing (PRD 126).
        isNull(orders.suspendedAt),
        sql`lower(${orders.currency}) = ${currency.toLowerCase()}`,
        isNull(orderItems.bundleLineId),
        isNull(orderItems.revokedAt),
        or(
          courseIds.length
            ? and(
                eq(orderItems.kind, "course"),
                inArray(orderItems.courseId, courseIds),
              )
            : undefined,
          productIds.length
            ? and(
                eq(orderItems.kind, "digital"),
                inArray(orderItems.productId, productIds),
              )
            : undefined,
        ),
      ),
    )
    .groupBy(orderItems.courseId, orderItems.productId, orderItems.kind);
  const parts: OwnedPart[] = [];
  for (const loaded of owned) {
    const row = rows.find((each) =>
      loaded.item.courseId
        ? each.kind === "course" && each.courseId === loaded.item.courseId
        : each.kind === "digital" && each.productId === loaded.product?.id,
    );
    if (!row || row.paid <= 0) continue;
    parts.push({
      key: loaded.item.courseId
        ? `course:${loaded.item.courseId}`
        : `digital:${loaded.product?.id}`,
      paid: row.paid,
      title: loaded.course?.title ?? loaded.product?.title ?? "",
    });
  }
  return creditOf(parts);
}

/** An owned item a bundle's fair upgrade price takes off: which, and how much. */
export type OwnedPart = { key: string; paid: number; title: string };

/**
 * What these owned items take off, leaving out any already credited to an
 * earlier bundle in the same cart: each counts once per cart.
 */
export function creditOf(parts: OwnedPart[], credited?: Set<string>) {
  const counted = parts.filter((part) => !credited?.has(part.key));
  return {
    paid: counted.reduce((sum, part) => sum + part.paid, 0),
    owned: counted.map((part) => part.title),
    parts: counted,
  };
}

/**
 * The order lines that are grants, which a refund or cancel takes back: a
 * bundle's items, a course's own line (PRD 99, part C1), a page's (PRD 94,
 * part C) and an event's tickets (PRD 147, part B).
 */
export const grantLine = or(
  isNotNull(orderItems.bundleLineId),
  inArray(orderItems.kind, [...selfGrantKinds]),
);

/** "2 × Tote (Sand)", "Course: Zero to one": a grant as the timeline names it. */
export const grantText = (
  line: Pick<OrderItemRow, "kind" | "title" | "variantTitle" | "quantity">,
) =>
  isAccountKind(line.kind)
    ? `the ${line.kind} ${line.title}`
    : line.kind === "ticket"
      ? `${line.quantity} × ${line.variantTitle || "ticket"} for ${line.title}`
      : line.kind === "plan"
        ? line.title
        : `${line.quantity} × ${line.title}${line.variantTitle ? ` (${line.variantTitle})` : ""}`;

/**
 * Takes back what a paid order granted (`ids`, or every grant): a bundle's
 * items, and a course bought alone (PRD 99, part C1). A course closes
 * (unless another grant opens it: the enrolment stays) and a download
 * stops. Stock goes back as for any line, only on a cancel, which puts back
 * each line's `stock_taken`. Each grant is taken back once: doing it again
 * changes nothing. Noted on the timeline.
 *
 * A plan (part D2): its months end now; the subscription it started comes
 * back as `cancel`, for the caller to ask Stripe to end once its
 * transaction commits (Stripe's webhook then records the end).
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
  if (input.ids && !input.ids.length)
    return { revoked: [], cancel: null as string | null };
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
  if (!revoked.length) return { revoked, cancel: null as string | null };
  // An event's tickets (PRD 147, part B): a line taken back voids them.
  const ticketLines = revoked
    .filter((line) => line.kind === "ticket")
    .map((line) => line.id);
  if (ticketLines.length)
    await tx
      .update(tickets)
      .set({
        status: "void",
        voidReason: "refunded",
        voidedAt: at,
        updatedAt: at,
      })
      .where(
        and(
          inArray(tickets.orderItemId, ticketLines),
          ne(tickets.status, "void"),
        ),
      );
  // A booked session (PRD 153): a line taken back cancels it, and its
  // booker is emailed.
  const bookingLines = revoked
    .filter((line) => line.kind === "booking")
    .map((line) => line.id);
  if (bookingLines.length)
    await tx
      .update(bookings)
      .set({
        status: "cancelled",
        cancelledAt: at,
        cancelReason: "refunded",
        mailPending: "cancelled",
        updatedAt: at,
      })
      .where(
        and(
          inArray(bookings.orderItemId, bookingLines),
          inArray(bookings.status, ["held", "confirmed"]),
        ),
      );
  // A package of sessions (PRD 153, part B2): a line taken back cancels
  // the sessions it had left. Ones already booked stay booked.
  if (bookingLines.length)
    await tx
      .update(credits)
      .set({
        status: "refunded",
        voided: sql`greatest(${credits.sessions} + ${credits.added} - ${credits.used}, 0)`,
        mailPending: null,
        updatedAt: at,
      })
      .where(
        and(
          inArray(credits.orderItemId, bookingLines),
          ne(credits.status, "refunded"),
        ),
      );
  const plans = revoked.filter((line) => line.kind === "plan");
  await revokePlanGrants(
    tx,
    plans.filter((line) => line.months !== null).map((line) => line.id),
    at,
  );
  let cancel: string | null = null;
  if (plans.some((line) => line.months === null)) {
    const [order] = await tx
      .select({ subscription: orders.stripeSubscriptionId })
      .from(orders)
      .where(eq(orders.id, input.orderId));
    cancel = order?.subscription ?? null;
  }
  await recordOrderEvent(tx, {
    orderId: input.orderId,
    kind: "revoked",
    message: `${input.why}: took back ${revoked.map(grantText).join(", ")}`,
    actorId: input.actorId ?? null,
    at,
  });
  return { revoked, cancel };
}
