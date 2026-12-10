/*
 * The store's cart (PRD 93, part B): kept on the server for 30 days from
 * its last change, found by a signed cookie for a visitor and by the
 * account once they sign in (a visitor's cart joins theirs then). Every
 * price and stock figure is worked out here from the catalogue; the
 * browser only ever sends a variant and a quantity.
 *
 * Stock: a variant's `stock` is what's on the shelf. Checkout holds what an
 * order takes for 30 minutes (and while a slow payment settles), so what's
 * free to buy is the stock less what other carts' open orders hold.
 *
 * A bundle (part D1) is one line, with the buyer's picks for its items;
 * its stock is its items'. Lines take stock in the order they were added,
 * so a bundle and a line of one of its items never both count the last one.
 * A bundle with a plan (part D2) is bought one at a time, and one with its
 * fair upgrade price on costs a signed-in buyer less what they paid for the
 * items they have, at a quantity of one.
 *
 * An order bump (PRD 126, part A1) is a line marked `bump`, added with
 * checkout's tick box: one, at the bump price while a line of the product
 * offering it is in the cart, and at its own price, like any line, after.
 */
import {
  type BundleChoices,
  type Cart,
  type CartBundleItem,
  type CartChange,
  type CartDiscount,
  type CartIssue,
  type CartLine,
  cartLimits,
  fairUpgradePrice,
  formatPrice,
  isAccountKind,
  isListedKind,
  type ProductKind,
  planItemTitle,
  type StoreSettings,
  variantPrice,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { BillingTransaction } from "../billing/hooks.js";
import { bumpLineIn, bumpOffer } from "./bumps.js";
import {
  bundleUnits,
  type Component,
  cleanChoices,
  creditOf,
  type LoadedItem,
  loadBundles,
  type OwnedPart,
  paidForOwned,
  perBundle,
  planOf,
  resolveBundle,
  startsSubscription,
} from "./bundles.js";
import { cartPlan, planOnSale } from "./instalments.js";

const {
  storeCarts: carts,
  storeCartItems: items,
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeProducts: products,
  storeVariants: variants,
  storeDiscounts: discounts,
  courses,
} = schema;
export type Executor = Database | BillingTransaction;
type CartRow = typeof carts.$inferSelect;
export type DiscountRow = typeof discounts.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type VariantRow = typeof variants.$inferSelect;

/** Who's asking: the cart their cookie names, and their account. */
export type CartOwner = { cartId: string | null; userId: string | null };

const lifetime = cartLimits.days * 24 * 60 * 60 * 1000;
const expiry = () => new Date(Date.now() + lifetime);

/** "M / Blue": a variant's option values, empty without options. */
export const variantTitle = (variant: Pick<VariantRow, "options">) =>
  variant.options.join(" / ");

/** What a line costs and whether it can be bought now. */
export function priceLine(
  product: ProductRow | null,
  variant: VariantRow | null,
  quantity: number,
  held: number,
  seenPrice: number | null,
) {
  const price =
    product && variant ? (variantPrice(product, variant) ?? null) : null;
  const sold =
    !!product &&
    !!variant &&
    product.status === "active" &&
    variant.available &&
    price !== null;
  // Stock limits a line only when it's counted and not sold when out.
  const limited = !!product?.trackStock && !product.sellWhenOut;
  const available =
    limited && variant ? Math.max(0, variant.stock - held) : null;
  const issue: CartIssue | null = !sold
    ? "unavailable"
    : available === 0
      ? "sold_out"
      : available !== null && quantity > available
        ? "short"
        : null;
  return {
    price: price ?? 0,
    available,
    issue,
    wasPrice:
      sold && seenPrice !== null && seenPrice !== price ? seenPrice : null,
    /** How many of the line checkout would sell. */
    buyable:
      issue === "unavailable" || issue === "sold_out"
        ? 0
        : issue === "short"
          ? (available ?? 0)
          : quantity,
  };
}

/**
 * The courses on the site among these course products' (PRD 99, part C1):
 * a course's product sells only while its course is published.
 */
async function liveCourses(
  executor: Executor,
  list: (Pick<ProductRow, "kind" | "courseId"> | null)[],
) {
  const ids = [
    ...new Set(
      list.flatMap((product) =>
        product?.kind === "course" && product.courseId
          ? [product.courseId]
          : [],
      ),
    ),
  ];
  if (!ids.length) return new Set<string>();
  const rows = await executor
    .select({ id: courses.id })
    .from(courses)
    .where(and(inArray(courses.id, ids), eq(courses.status, "published")));
  return new Set(rows.map((row) => row.id));
}

/**
 * The pages on the site among these page products' (PRD 94, part C): a
 * page's own product sells only while the page is published.
 */
async function livePages(
  executor: Executor,
  list: (Pick<ProductRow, "kind" | "pageId"> | null)[],
) {
  const ids = [
    ...new Set(
      list.flatMap((product) =>
        product?.kind === "page" && product.pageId ? [product.pageId] : [],
      ),
    ),
  ];
  if (!ids.length) return new Set<string>();
  const rows = await executor
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      and(inArray(schema.pages.id, ids), isNotNull(schema.pages.published)),
    );
  return new Set(rows.map((row) => row.id));
}

/**
 * Whether each of these products' course or page is on the site, which a
 * course's or a page's product is sold only while it is; null for the
 * kinds that sell regardless.
 */
export async function liveOwners(
  executor: Executor,
  list: (Pick<ProductRow, "kind" | "courseId" | "pageId"> | null)[],
) {
  const [courses, pages] = await Promise.all([
    liveCourses(executor, list),
    livePages(executor, list),
  ]);
  return (
    product: Pick<ProductRow, "kind" | "courseId" | "pageId"> | null,
  ): boolean | null =>
    product?.kind === "course"
      ? courses.has(product.courseId ?? "")
      : product?.kind === "page"
        ? pages.has(product.pageId ?? "")
        : null;
}

/**
 * A course's line (PRD 99, part C1), or a page's (PRD 94, part C): bought
 * once, so one is all there is, and only while it's on the site.
 */
export function priceOnce(
  priced: ReturnType<typeof priceLine>,
  quantity: number,
  live: boolean,
): ReturnType<typeof priceLine> {
  if (!live || priced.issue === "unavailable")
    return {
      ...priced,
      available: null,
      issue: "unavailable",
      wasPrice: null,
      buyable: 0,
    };
  return {
    ...priced,
    available: 1,
    issue: quantity > 1 ? "short" : null,
    buyable: 1,
  };
}

/**
 * An order bump's line (PRD 126, part A1): at the bump price, and one,
 * which is all the tick box adds.
 */
function priceBump(
  priced: ReturnType<typeof priceLine>,
  price: number,
  quantity: number,
  seenPrice: number | null,
): ReturnType<typeof priceLine> {
  if (priced.issue === "unavailable" || priced.issue === "sold_out")
    return { ...priced, price, wasPrice: null };
  return {
    ...priced,
    price,
    available: Math.min(priced.available ?? 1, 1),
    issue: quantity > 1 ? "short" : priced.issue,
    wasPrice: seenPrice !== null && seenPrice !== price ? seenPrice : null,
    buyable: 1,
  };
}

/**
 * What open orders hold of these variants: a pending order until its
 * session expires (except one cart's own), and one whose payment is still
 * settling.
 */
export async function heldStock(
  executor: Executor,
  variantIds: string[],
  exceptCart: string | null,
) {
  const held = new Map<string, number>();
  if (!variantIds.length) return held;
  const rows = await executor
    .select({
      variantId: orderItems.variantId,
      quantity: sql<number>`sum(${orderItems.quantity})::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orderItems.holds, true),
        inArray(orderItems.variantId, variantIds),
        // A payment still settling holds against every cart, the buyer's
        // own too (they've bought it); an open checkout holds against
        // everyone's but its own cart's.
        or(
          eq(orders.status, "processing"),
          and(
            eq(orders.status, "pending"),
            gt(orders.reservedUntil, sql`now()`),
            exceptCart
              ? sql`${orders.cartId} is distinct from ${exceptCart}`
              : undefined,
          ),
        ),
      ),
    )
    .groupBy(orderItems.variantId);
  for (const row of rows)
    if (row.variantId) held.set(row.variantId, Number(row.quantity));
  return held;
}

type CartRows = {
  item: typeof items.$inferSelect;
  variant: VariantRow | null;
  product: ProductRow | null;
}[];

/** A cart's line priced now, with a bundle's items as its picks make them. */
export type PricedRow = {
  row: CartRows[number];
  priced: Omit<ReturnType<typeof priceLine>, "issue"> & {
    issue: CartIssue | null;
  };
  bundle: { items: LoadedItem[]; components: Component[] } | null;
  /** A bundle at its fair upgrade price (part D2): its own price, and what took it down. */
  upgrade?: { price: number; owned: string[] };
  /** An order bump at its bump price (PRD 126, part A1). */
  bump?: true;
};

/**
 * The payment plan a cart can be paid on (PRD 126): it's one product on a
 * plan, not a bundle, once and buyable, at the price it sells for now.
 * Null otherwise.
 */
export function planIn(lines: PricedRow[]) {
  const [only] = lines;
  if (
    lines.length !== 1 ||
    !only?.row.product ||
    only.bundle ||
    only.priced.issue ||
    only.row.item.quantity !== 1
  )
    return null;
  return planOnSale(only.row.product, only.priced.price);
}

/** A bundle with a plan is bought one at a time (part D2). */
const oneAtATime = (items: LoadedItem[], units: number | null) =>
  items.some((loaded) => !!loaded.item.plan) ? Math.min(units ?? 1, 1) : units;

/**
 * Prices a cart's lines now, in the order they were added: each takes its
 * stock from what's left after other carts' holds and the lines before it.
 * A bundle sells while its own variant is on sale and every item is (a
 * course on the site, a product on sale as its picked variant); it's as
 * short as its scarcest item. `buyer`: the signed-in buyer, for a bundle's
 * fair upgrade price (part D2), and the store's currency.
 */
export async function priceRows(
  executor: Executor,
  rows: CartRows,
  cartId: string | null,
  buyer?: { userId: string | null; currency: string },
) {
  const bundles = await loadBundles(
    executor,
    rows.flatMap((row) =>
      row.product?.kind === "bundle" ? [row.product.id] : [],
    ),
  );
  const variantIds = new Set(rows.map((row) => row.item.variantId));
  for (const list of bundles.values())
    for (const loaded of list)
      for (const variant of loaded.variants) variantIds.add(variant.id);
  const [held, liveOf] = await Promise.all([
    heldStock(executor, [...variantIds], cartId),
    liveOwners(
      executor,
      rows.map((row) => row.product),
    ),
  ]);
  const used = new Map<string, number>();
  const taken = (id: string) => (held.get(id) ?? 0) + (used.get(id) ?? 0);
  const take = (id: string, quantity: number) =>
    used.set(id, (used.get(id) ?? 0) + quantity);
  // What the buyer paid for each bundle's items they have, for its fair
  // upgrade price (part D2): only a bundle with one on, bought one at once.
  const upgrades = new Map<string, OwnedPart[]>();
  if (buyer?.userId)
    for (const { item, product } of rows)
      if (
        product?.kind === "bundle" &&
        product.upgradeFloor !== null &&
        item.quantity === 1 &&
        !upgrades.has(product.id)
      )
        upgrades.set(
          product.id,
          (
            await paidForOwned(
              executor,
              buyer.userId,
              bundles.get(product.id) ?? [],
              buyer.currency,
            )
          ).parts,
        );
  // An owned item takes its price off once per cart: the first bundle in
  // the cart that holds it gets the credit, not every one.
  const credited = new Set<string>();
  const bumpLine = await bumpLineIn(executor, rows);
  const lines = rows.map((row): PricedRow => {
    const { item, variant, product } = row;
    if (product?.kind !== "bundle") {
      const own = priceLine(
        product,
        variant,
        item.quantity,
        taken(item.variantId),
        item.seenPrice,
      );
      // An order bump (PRD 126, part A1), while what offers it is here,
      // and never above its own price, which a sale may have taken lower.
      const bump =
        bumpLine?.variantId === item.variantId
          ? Math.min(bumpLine.price ?? own.price, own.price)
          : undefined;
      const line =
        bump === undefined
          ? own
          : priceBump(own, bump, item.quantity, item.seenPrice);
      const live = liveOf(product);
      const priced =
        live === null ? line : priceOnce(line, item.quantity, live);
      take(item.variantId, priced.buyable);
      return {
        row,
        priced,
        bundle: null,
        ...(bump === undefined ? {} : { bump: true as const }),
      };
    }
    const loaded = bundles.get(product.id) ?? [];
    const components = resolveBundle(loaded, item.choices);
    const own = priceLine(product, variant, item.quantity, 0, item.seenPrice);
    const stock = new Map(
      components.flatMap((each) =>
        each.variant ? [[each.variant.id, each.variant.stock] as const] : [],
      ),
    );
    const units = oneAtATime(
      loaded,
      bundleUnits(components, (id) => stock.get(id) ?? 0, taken),
    );
    const issue: CartIssue | null =
      own.issue === "unavailable" ||
      !loaded.length ||
      components.some((each) => each.issue === "unavailable")
        ? "unavailable"
        : units === 0
          ? "sold_out"
          : units !== null && item.quantity > units
            ? "short"
            : components.some((each) => each.issue === "choose")
              ? "choose"
              : null;
    const buyable =
      issue === null ? item.quantity : issue === "short" ? (units ?? 0) : 0;
    for (const [id, need] of perBundle(components)) take(id, need * buyable);
    const parts = item.quantity === 1 ? upgrades.get(product.id) : undefined;
    const paid = parts ? creditOf(parts, credited) : undefined;
    const fair =
      paid && product.upgradeFloor !== null
        ? fairUpgradePrice(own.price, paid.paid, product.upgradeFloor)
        : own.price;
    if (paid && fair < own.price)
      for (const part of paid.parts) credited.add(part.key);
    return {
      row,
      priced: {
        price: fair,
        available: issue === "unavailable" ? null : units,
        issue,
        wasPrice: issue === "unavailable" ? null : own.wasPrice,
        buyable,
      },
      bundle: { items: loaded, components },
      ...(paid && fair < own.price
        ? { upgrade: { price: own.price, owned: paid.owned } }
        : {}),
    };
  });
  return { lines, held };
}

/** A bundle line's items as the cart shows them, with what to pick from. */
function bundleItemsOf(
  components: Component[],
  held: Map<string, number>,
): CartBundleItem[] {
  return components.map(({ loaded, variant, choosable, issue }) => {
    const { item, product, course } = loaded;
    const counted = !!product?.trackStock && !product.sellWhenOut;
    const free = (id: string, stock: number) =>
      !counted || stock - (held.get(id) ?? 0) >= item.quantity;
    const plan = planOf(item);
    return {
      id: item.id,
      kind: item.courseId ? "course" : plan ? "plan" : "product",
      title: plan
        ? planItemTitle(plan.plan, plan.months)
        : (course?.title ?? product?.title ?? "An item no longer sold"),
      quantity: item.quantity,
      variantTitle: variant ? variantTitle(variant) : "",
      variantId: variant?.id ?? null,
      choose:
        choosable && product
          ? {
              options: product.options,
              variants: loaded.variants
                .filter((each) => each.available)
                .map((each) => ({
                  id: each.id,
                  options: each.options,
                  available: free(each.id, each.stock),
                })),
            }
          : null,
      issue:
        issue ??
        (variant && !free(variant.id, variant.stock) ? "sold_out" : null),
    };
  });
}

/** Paid orders that used a discount code. */
export async function timesUsed(executor: Executor, code: string) {
  const [row] = await executor
    .select({ used: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        sql`${orders.promotionCodes} @> jsonb_build_array(${code}::text)`,
        inArray(orders.status, ["paid", "partially_refunded", "refunded"]),
      ),
    );
  return Number(row?.used ?? 0);
}

/**
 * Why a discount code doesn't apply to a cart now, or null when it does:
 * codes switched off or this one off, past its end, used up, or the
 * subtotal under its minimum.
 */
export function discountIssue(
  discount: DiscountRow,
  used: number,
  subtotal: number,
  settings: Pick<StoreSettings, "promotionCodes" | "currency">,
  now = new Date(),
): string | null {
  if (!settings.promotionCodes) return "This shop isn't taking discount codes";
  if (!discount.active) return "That code isn't valid";
  if (discount.expiresAt && discount.expiresAt <= now)
    return "That code has expired";
  if (discount.maxRedemptions !== null && used >= discount.maxRedemptions)
    return "That code has been used up";
  // Made for another currency (the store's changed since): Stripe won't take it.
  if (
    (discount.amountOff !== null || discount.minimum !== null) &&
    discount.currency.toUpperCase() !== settings.currency.toUpperCase()
  )
    return "That code doesn't work in this shop's currency";
  if (discount.minimum !== null && subtotal < discount.minimum)
    return `Spend ${formatPrice(discount.minimum, settings.currency)} to use this code`;
  return null;
}

/** What a discount takes off a subtotal, as near as the cart can tell. */
export const discountAmount = (discount: DiscountRow, subtotal: number) =>
  discount.percentOff !== null
    ? Math.round((subtotal * discount.percentOff) / 100)
    : Math.min(discount.amountOff ?? 0, subtotal);

export type CartDeps = {
  settings: () => Promise<StoreSettings>;
  /** Whether checkout is on: Stripe's keys are set. */
  checkout: () => boolean;
};

const notForSale = () =>
  new HTTPException(409, { message: "That item isn't for sale right now" });
const soldOut = () => new HTTPException(409, { message: "That's sold out" });

export function createCart(db: Database, deps: CartDeps) {
  /** A cart that hasn't expired, by id. */
  async function byId(id: string) {
    const [row] = await db
      .select()
      .from(carts)
      .where(and(eq(carts.id, id), gt(carts.expiresAt, sql`now()`)));
    return row ?? null;
  }
  async function byUser(userId: string) {
    const [row] = await db
      .select()
      .from(carts)
      .where(and(eq(carts.userId, userId), gt(carts.expiresAt, sql`now()`)));
    return row ?? null;
  }

  /**
   * A visitor's cart joining their account's at sign-in: it becomes theirs
   * if they have none, else its lines join (the larger quantity of an item
   * in both, so two devices don't double it) and it's deleted.
   */
  async function merge(visitorCart: CartRow, userId: string) {
    return db.transaction(async (tx) => {
      const [own] = await tx
        .select()
        .from(carts)
        .where(eq(carts.userId, userId))
        .for("update");
      if (!own || own.expiresAt <= new Date()) {
        if (own) await tx.delete(carts).where(eq(carts.id, own.id));
        const [adopted] = await tx
          .update(carts)
          .set({ userId, updatedAt: new Date(), expiresAt: expiry() })
          .where(and(eq(carts.id, visitorCart.id), isNull(carts.userId)))
          .returning();
        return adopted ?? null;
      }
      const lines = await tx
        .select()
        .from(items)
        .where(eq(items.cartId, visitorCart.id));
      if (lines.length)
        await tx
          .insert(items)
          .values(lines.map((line) => ({ ...line, cartId: own.id })))
          .onConflictDoUpdate({
            target: [items.cartId, items.variantId],
            set: {
              quantity: sql`greatest(${items.quantity}, excluded.quantity)`,
              // Ticked in on one side and added on the other: added.
              bump: sql`${items.bump} and excluded.bump`,
            },
          });
      await settleBumps(tx, own.id);
      const [kept] = await tx
        .update(carts)
        .set({
          note: own.note || visitorCart.note,
          discountId: own.discountId ?? visitorCart.discountId,
          instalments: own.instalments || visitorCart.instalments,
          updatedAt: new Date(),
          expiresAt: expiry(),
        })
        .where(eq(carts.id, own.id))
        .returning();
      // Its orders follow it, so a new checkout still ends theirs and a
      // paid one still takes what it bought out of the cart.
      await tx
        .update(orders)
        .set({ cartId: own.id })
        .where(eq(orders.cartId, visitorCart.id));
      await tx.delete(carts).where(eq(carts.id, visitorCart.id));
      return kept ?? own;
    });
  }

  /**
   * The asker's cart, or null. `forget` says the cookie should go: its cart
   * expired, joined the account's, or belongs to someone signed in.
   */
  async function find(owner: CartOwner) {
    const named = owner.cartId ? await byId(owner.cartId) : null;
    if (owner.userId) {
      if (named && !named.userId) {
        return { cart: await merge(named, owner.userId), forget: true };
      }
      return { cart: await byUser(owner.userId), forget: !!owner.cartId };
    }
    if (named && !named.userId) return { cart: named, forget: false };
    return { cart: null, forget: !!owner.cartId };
  }

  /** The asker's cart, made when they have none. `created` needs a cookie. */
  async function ensure(owner: CartOwner) {
    const found = await find(owner);
    if (found.cart) return { ...found, cart: found.cart, created: false };
    // Expired carts go when a new one is made, a few at a time.
    await db.execute(
      sql`delete from store_carts where id in (select id from store_carts where expires_at < now() limit 50)`,
    );
    const id = crypto.randomUUID();
    if (owner.userId) {
      await db
        .insert(carts)
        .values({ id, userId: owner.userId, expiresAt: expiry() })
        .onConflictDoUpdate({
          target: carts.userId,
          set: { expiresAt: expiry(), updatedAt: new Date() },
        });
      const cart = await byUser(owner.userId);
      if (!cart) throw new Error("The cart wasn't saved");
      return { cart, forget: found.forget, created: false };
    }
    const [cart] = await db
      .insert(carts)
      .values({ id, expiresAt: expiry() })
      .returning();
    if (!cart) throw new Error("The cart wasn't saved");
    return { cart, forget: false, created: true };
  }

  async function touch(cartId: string) {
    await settleBumps(db, cartId);
    await db
      .update(carts)
      .set({ updatedAt: new Date(), expiresAt: expiry() })
      .where(eq(carts.id, cartId));
  }

  /**
   * A line ticked in that isn't the cart's order bump any more (what
   * offered it went, or it can't be a bump now) becomes a line like any
   * other, so a cart has one bump line at most (PRD 126, part A1).
   */
  async function settleBumps(executor: Executor, cartId: string) {
    const rows = await rowsOf(executor, cartId);
    if (!rows.some((row) => row.item.bump)) return;
    const line = await bumpLineIn(executor, rows);
    await executor
      .update(items)
      .set({ bump: false })
      .where(
        and(
          eq(items.cartId, cartId),
          eq(items.bump, true),
          line ? ne(items.variantId, line.variantId) : undefined,
        ),
      );
  }

  /** The lines with their products, in the order they were added. */
  async function rowsOf(executor: Executor, cartId: string) {
    return executor
      .select({ item: items, variant: variants, product: products })
      .from(items)
      .leftJoin(variants, eq(variants.id, items.variantId))
      .leftJoin(products, eq(products.id, variants.productId))
      .where(eq(items.cartId, cartId))
      .orderBy(items.addedAt, items.variantId);
  }

  /** The discount code a cart holds, checked against its subtotal now. */
  async function discountOf(
    cart: CartRow,
    subtotal: number,
    settings: StoreSettings,
  ): Promise<{ row: DiscountRow; shown: CartDiscount } | null> {
    if (!cart.discountId) return null;
    const [row] = await db
      .select()
      .from(discounts)
      .where(eq(discounts.id, cart.discountId));
    if (!row) return null;
    const issue = discountIssue(
      row,
      await timesUsed(db, row.code),
      subtotal,
      settings,
    );
    return {
      row,
      shown: {
        code: row.code,
        amount: issue ? 0 : discountAmount(row, subtotal),
        issue,
      },
    };
  }

  /** A cart as the browser shows it, priced and checked now. */
  async function read(cart: CartRow | null): Promise<Cart> {
    const saved = await deps.settings();
    const checkout = deps.checkout();
    const base = {
      currency: saved.currency,
      pricesIncludeTax: saved.pricesIncludeTax,
      checkout,
      checkoutPreview: !checkout && saved.checkoutPreview,
      codes: saved.promotionCodes,
    };
    if (!cart)
      return {
        ...base,
        lines: [],
        count: 0,
        subtotal: 0,
        note: "",
        shipping: false,
        discount: null,
        bump: null,
      };
    const rows = await rowsOf(db, cart.id);
    const { lines: pricedRows, held } = await priceRows(db, rows, cart.id, {
      userId: cart.userId,
      currency: saved.currency,
    });
    const lines: CartLine[] = [];
    let subtotal = 0;
    let shipping = false;
    for (const { row, priced, bundle, upgrade, bump } of pricedRows) {
      const { item, variant, product } = row;
      subtotal += priced.price * priced.buyable;
      if (priced.issue !== "unavailable")
        shipping ||=
          product?.kind === "physical" ||
          !!bundle?.components.some(
            (each) => each.loaded.product?.kind === "physical",
          );
      lines.push({
        variantId: item.variantId,
        productId: product?.id ?? null,
        // A page's own product has no shop page to link to.
        slug:
          product?.status === "active" && isListedKind(product.kind)
            ? product.slug
            : null,
        title: product?.title ?? "An item no longer sold",
        variantTitle: variant ? variantTitle(variant) : "",
        image: variant?.image ?? product?.media[0]?.src ?? null,
        kind: (product?.kind ?? "physical") as ProductKind,
        unitPrice: priced.price,
        quantity: item.quantity,
        total: priced.price * item.quantity,
        wasPrice: priced.wasPrice,
        available: priced.available,
        issue: priced.issue,
        ...(bundle
          ? {
              bundle: {
                items: bundleItemsOf(bundle.components, held),
                needsAccount: bundle.items.some(
                  (loaded) => !!loaded.item.courseId || !!loaded.item.plan,
                ),
                ...(startsSubscription(bundle.items)
                  ? { startsSubscription: true }
                  : {}),
              },
            }
          : {}),
        ...(upgrade ? { upgrade } : {}),
        ...(bump ? { bump } : {}),
      });
    }
    const plan = planIn(pricedRows);
    return {
      ...base,
      lines,
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal,
      note: cart.note,
      shipping,
      discount: (await discountOf(cart, subtotal, saved))?.shown ?? null,
      bump: await bumpOffer(
        db,
        rows,
        pricedRows,
        { userId: cart.userId },
        async (product, variant) => {
          const held = await heldStock(db, [variant.id], cart.id);
          return (
            priceLine(product, variant, 1, held.get(variant.id) ?? 0, null)
              .issue === null
          );
        },
      ),
      instalments: plan ? cartPlan(plan, cart.instalments) : null,
    };
  }

  /**
   * A variant on sale, with its product, and how many are free to buy. A
   * bundle's picks are checked (`choices`: only real picks are kept), and
   * how many it has is its scarcest item's.
   */
  async function sellable(
    variantId: string,
    cartId: string | null,
    choices?: BundleChoices,
  ) {
    const [row] = await db
      .select({ variant: variants, product: products })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(variants.id, variantId));
    // An event's tickets (PRD 147, part B) are bought from its page alone,
    // and a booked session (PRD 153) from its booking page.
    if (!row || row.product.kind === "ticket" || row.product.kind === "booking")
      throw notForSale();
    if (row.product.kind === "bundle") {
      const loaded =
        (await loadBundles(db, [row.product.id])).get(row.product.id) ?? [];
      const kept = cleanChoices(loaded, choices);
      const components = resolveBundle(loaded, kept);
      const priced = priceLine(row.product, row.variant, 0, 0, null);
      if (
        priced.issue === "unavailable" ||
        !loaded.length ||
        components.some((each) => each.issue === "unavailable")
      )
        throw notForSale();
      const needs = perBundle(components);
      const held = await heldStock(db, [...needs.keys()], cartId);
      const stock = new Map(
        components.flatMap((each) =>
          each.variant ? [[each.variant.id, each.variant.stock] as const] : [],
        ),
      );
      return {
        ...row,
        price: priced.price,
        available: oneAtATime(
          loaded,
          bundleUnits(
            components,
            (id) => stock.get(id) ?? 0,
            (id) => held.get(id) ?? 0,
          ),
        ),
        choices: kept,
      };
    }
    const held = await heldStock(db, [variantId], cartId);
    const line = priceLine(
      row.product,
      row.variant,
      0,
      held.get(variantId) ?? 0,
      null,
    );
    const live = (await liveOwners(db, [row.product]))(row.product);
    const priced = live === null ? line : priceOnce(line, 0, live);
    if (priced.issue === "unavailable") throw notForSale();
    return {
      ...row,
      price: priced.price,
      available: priced.available,
      choices: undefined,
    };
  }

  async function lineIn(cartId: string, variantId: string) {
    const [row] = await db
      .select({
        quantity: items.quantity,
        choices: items.choices,
        bump: items.bump,
      })
      .from(items)
      .where(and(eq(items.cartId, cartId), eq(items.variantId, variantId)));
    return row ?? null;
  }

  /** "Only 2 left", when the line was cut to what's free. */
  const shortNotice = (available: number, had: number) =>
    had >= available
      ? `Your cart already has all ${available} we have left`
      : `Only ${available} left: your cart has all of them`;

  return {
    find,
    read,
    rowsOf,
    discountOf,

    /**
     * Puts a discount code in the cart, once it applies: an unknown, ended,
     * used-up or too-small code is refused with why, and never kept.
     */
    async applyCode(owner: CartOwner, typed: string) {
      const settings = await deps.settings();
      const code = typed.trim().toUpperCase();
      const [row] = await db
        .select()
        .from(discounts)
        .where(eq(discounts.code, code));
      if (!row)
        throw new HTTPException(400, {
          message: settings.promotionCodes
            ? "That code isn't valid"
            : "This shop isn't taking discount codes",
        });
      // A code limited to an event's tickets (PRD 147, part B2a) is typed
      // on that event's page, never here.
      if (row.eventId)
        throw new HTTPException(400, {
          message:
            "That code is for an event's tickets: use it on the event's page",
        });
      const found = await ensure(owner);
      const now = await read(found.cart);
      const issue = discountIssue(
        row,
        await timesUsed(db, row.code),
        now.subtotal,
        settings,
      );
      if (issue) throw new HTTPException(400, { message: issue });
      await db
        .update(carts)
        .set({ discountId: row.id, updatedAt: new Date(), expiresAt: expiry() })
        .where(eq(carts.id, found.cart.id));
      return { ...found, value: await read(await byId(found.cart.id)) };
    },

    async removeCode(owner: CartOwner) {
      const found = await find(owner);
      if (!found.cart) return { ...found, value: await read(null) };
      await db
        .update(carts)
        .set({ discountId: null, updatedAt: new Date() })
        .where(eq(carts.id, found.cart.id));
      return { ...found, value: await read(await byId(found.cart.id)) };
    },

    async get(owner: CartOwner) {
      const found = await find(owner);
      return { ...found, value: await read(found.cart) };
    },

    /**
     * Adds to a line, up to what's free and the per-item limit. A bundle's
     * picks replace the line's; without any, the line keeps its own.
     */
    async add(
      owner: CartOwner,
      variantId: string,
      quantity: number,
      choices?: BundleChoices,
    ) {
      const found = await ensure(owner);
      const cartId = found.cart.id;
      const line = await lineIn(cartId, variantId);
      const {
        price,
        available,
        product,
        choices: kept,
      } = await sellable(variantId, cartId, choices ?? line?.choices);
      const had = line?.quantity ?? 0;
      if (!had) {
        const [{ lines } = { lines: 0 }] = await db
          .select({ lines: sql<number>`count(*)::int` })
          .from(items)
          .where(eq(items.cartId, cartId));
        if (lines >= cartLimits.lines)
          throw new HTTPException(409, {
            message: `A cart holds ${cartLimits.lines} different items at most`,
          });
      }
      if (available === 0) throw soldOut();
      let wanted = Math.min(had + quantity, cartLimits.quantity);
      let notice: string | null = null;
      if (available !== null && wanted > available) {
        notice = isAccountKind(product.kind)
          ? `The ${product.kind} is in your cart already`
          : shortNotice(available, had);
        wanted = available;
      } else if (had + quantity > cartLimits.quantity)
        notice = `You can buy ${cartLimits.quantity} at most`;
      // An order bump's line stays one at its bump price; adding more makes
      // it a line like any other (PRD 126, part A1).
      const keepBump = !!line?.bump && wanted <= had;
      await db
        .insert(items)
        .values({
          cartId,
          variantId,
          quantity: wanted,
          seenPrice: price,
          ...(kept ? { choices: kept } : {}),
        })
        .onConflictDoUpdate({
          target: [items.cartId, items.variantId],
          set: keepBump
            ? { quantity: wanted }
            : {
                quantity: wanted,
                seenPrice: price,
                bump: false,
                ...(kept ? { choices: kept } : {}),
              },
        });
      await touch(cartId);
      const cart = await byId(cartId);
      const change: CartChange = { cart: await read(cart), notice };
      return {
        ...found,
        cart,
        change,
        added: { product, price, quantity: wanted - had },
      };
    },

    /**
     * Sets a line's quantity (0 takes it out), up to what's free, and a
     * bundle line's picks when they're sent.
     */
    async set(
      owner: CartOwner,
      variantId: string,
      quantity: number,
      choices?: BundleChoices,
    ) {
      const found = await find(owner);
      const line = found.cart ? await lineIn(found.cart.id, variantId) : null;
      if (!found.cart || !line)
        throw new HTTPException(404, { message: "That isn't in your cart" });
      const cartId = found.cart.id;
      let notice: string | null = null;
      if (quantity === 0)
        await db
          .delete(items)
          .where(and(eq(items.cartId, cartId), eq(items.variantId, variantId)));
      else {
        const {
          price,
          available,
          product,
          choices: kept,
        } = await sellable(variantId, cartId, choices ?? line.choices).catch(
          () => ({
            price: null,
            available: null,
            product: null,
            choices: undefined,
          }),
        );
        let wanted = quantity;
        if (available !== null && wanted > available) {
          wanted = Math.max(available, 0);
          notice =
            product && isAccountKind(product.kind)
              ? `A ${product.kind} is bought once`
              : available > 0
                ? `Only ${available} left`
                : "That's sold out: take it out of your cart";
        }
        // An order bump's line is one at its bump price; more than one
        // makes it a line like any other (PRD 126, part A1).
        const keepBump = line.bump && wanted <= 1;
        if (wanted > 0)
          await db
            .update(items)
            .set({
              quantity: wanted,
              ...(price !== null && !keepBump
                ? { seenPrice: price, bump: false }
                : {}),
              ...(choices && kept ? { choices: kept } : {}),
            })
            .where(
              and(eq(items.cartId, cartId), eq(items.variantId, variantId)),
            );
      }
      await touch(cartId);
      const change: CartChange = {
        cart: await read(await byId(cartId)),
        notice,
      };
      return { ...found, change };
    },

    /**
     * Ticks or unticks checkout's order bump (PRD 126, part A1): its line
     * goes in, one at the bump price, or comes out. Ticking it when the
     * cart offers none is refused.
     */
    async bump(owner: CartOwner, added: boolean) {
      const found = await find(owner);
      if (!found.cart)
        throw new HTTPException(404, { message: "Your cart is empty" });
      const cartId = found.cart.id;
      if (added) {
        const offer = (await read(found.cart)).bump;
        if (!offer)
          throw new HTTPException(409, {
            message: "There's nothing to add to this order now",
          });
        if (!offer.added) {
          const [{ lines } = { lines: 0 }] = await db
            .select({ lines: sql<number>`count(*)::int` })
            .from(items)
            .where(eq(items.cartId, cartId));
          if (lines >= cartLimits.lines)
            throw new HTTPException(409, {
              message: `A cart holds ${cartLimits.lines} different items at most`,
            });
          await db
            .insert(items)
            .values({
              cartId,
              variantId: offer.variantId,
              quantity: 1,
              seenPrice: offer.price,
              bump: true,
            })
            .onConflictDoNothing();
        }
      } else {
        // The cart's bump line only, sold out or not: a line ticked in that
        // isn't one any more is a line like any other.
        const line = await bumpLineIn(db, await rowsOf(db, cartId));
        if (line)
          await db
            .delete(items)
            .where(
              and(
                eq(items.cartId, cartId),
                eq(items.variantId, line.variantId),
                eq(items.bump, true),
              ),
            );
      }
      await touch(cartId);
      return { ...found, value: await read(await byId(cartId)) };
    },

    /**
     * Pays for the cart in instalments, or not (PRD 126). Only a cart that
     * is one product on a plan, once, can choose it; the choice is kept,
     * and used whenever the cart is that again.
     */
    async instalments(owner: CartOwner, chosen: boolean) {
      const found = chosen ? await ensure(owner) : await find(owner);
      if (!found.cart) return { ...found, value: await read(null) };
      if (chosen && !(await read(found.cart)).instalments)
        throw new HTTPException(409, {
          message:
            "Only one product with a payment plan, on its own and once, can be paid for in instalments.",
          cause: { code: "CONFLICT" },
        });
      await db
        .update(carts)
        .set({
          instalments: chosen,
          updatedAt: new Date(),
          expiresAt: expiry(),
        })
        .where(eq(carts.id, found.cart.id));
      return { ...found, value: await read(await byId(found.cart.id)) };
    },

    async note(owner: CartOwner, note: string) {
      const found = await ensure(owner);
      await db
        .update(carts)
        .set({ note, updatedAt: new Date(), expiresAt: expiry() })
        .where(eq(carts.id, found.cart.id));
      return { ...found, value: await read(await byId(found.cart.id)) };
    },

    /**
     * Takes out what can't be bought, cuts short lines to what's left and
     * accepts changed prices: the cart as checkout would sell it.
     */
    async fix(owner: CartOwner) {
      const found = await find(owner);
      if (!found.cart) return { ...found, value: await read(null) };
      const cartId = found.cart.id;
      const { lines } = await priceRows(db, await rowsOf(db, cartId), cartId);
      for (const { row, priced } of lines) {
        const { item } = row;
        const where = and(
          eq(items.cartId, cartId),
          eq(items.variantId, item.variantId),
        );
        // A bundle waiting for its picks stays: the buyer makes them.
        if (priced.issue === "choose") continue;
        if (priced.buyable === 0) await db.delete(items).where(where);
        else
          await db
            .update(items)
            .set({ quantity: priced.buyable, seenPrice: priced.price })
            .where(where);
      }
      await touch(cartId);
      return { ...found, value: await read(await byId(cartId)) };
    },
  };
}
export type CartService = ReturnType<typeof createCart>;

/** "2 × Tote (Sand)": a line as an email or notice names it. */
export function lineText(line: {
  title: string;
  variantTitle: string;
  quantity: number;
}) {
  return `${line.quantity} × ${line.title}${line.variantTitle ? ` (${line.variantTitle})` : ""}`;
}

/** Notices for prices that changed since the items were added. */
export function priceNotices(cart: Cart) {
  return cart.lines.flatMap((line) =>
    line.wasPrice !== null
      ? [
          `${line.title}${line.variantTitle ? ` (${line.variantTitle})` : ""} is now ${formatPrice(line.unitPrice, cart.currency)}, was ${formatPrice(line.wasPrice, cart.currency)}`,
        ]
      : [],
  );
}
