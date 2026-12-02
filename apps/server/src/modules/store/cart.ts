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
 */
import {
  type Cart,
  type CartChange,
  type CartDiscount,
  type CartIssue,
  type CartLine,
  cartLimits,
  formatPrice,
  type ProductKind,
  type StoreSettings,
  variantPrice,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gt,
  inArray,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { BillingTransaction } from "../billing/hooks.js";

const {
  storeCarts: carts,
  storeCartItems: items,
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeProducts: products,
  storeVariants: variants,
  storeDiscounts: discounts,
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
            },
          });
      const [kept] = await tx
        .update(carts)
        .set({
          note: own.note || visitorCart.note,
          discountId: own.discountId ?? visitorCart.discountId,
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
    await db
      .update(carts)
      .set({ updatedAt: new Date(), expiresAt: expiry() })
      .where(eq(carts.id, cartId));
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
      };
    const rows = await rowsOf(db, cart.id);
    const held = await heldStock(
      db,
      rows.map((row) => row.item.variantId),
      cart.id,
    );
    const lines: CartLine[] = [];
    let subtotal = 0;
    for (const { item, variant, product } of rows) {
      const priced = priceLine(
        product,
        variant,
        item.quantity,
        held.get(item.variantId) ?? 0,
        item.seenPrice,
      );
      subtotal += priced.price * priced.buyable;
      lines.push({
        variantId: item.variantId,
        productId: product?.id ?? null,
        slug: product?.status === "active" ? product.slug : null,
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
      });
    }
    return {
      ...base,
      lines,
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal,
      note: cart.note,
      shipping: lines.some(
        (line) => line.kind === "physical" && line.issue !== "unavailable",
      ),
      discount: (await discountOf(cart, subtotal, saved))?.shown ?? null,
    };
  }

  /** A variant on sale, with its product, and how many are free to buy. */
  async function sellable(variantId: string, cartId: string | null) {
    const [row] = await db
      .select({ variant: variants, product: products })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(variants.id, variantId));
    if (!row) throw notForSale();
    const held = await heldStock(db, [variantId], cartId);
    const priced = priceLine(
      row.product,
      row.variant,
      0,
      held.get(variantId) ?? 0,
      null,
    );
    if (priced.issue === "unavailable") throw notForSale();
    return { ...row, price: priced.price, available: priced.available };
  }

  async function quantityIn(cartId: string, variantId: string) {
    const [row] = await db
      .select({ quantity: items.quantity })
      .from(items)
      .where(and(eq(items.cartId, cartId), eq(items.variantId, variantId)));
    return row?.quantity ?? 0;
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

    /** Adds to a line, up to what's free and the per-item limit. */
    async add(owner: CartOwner, variantId: string, quantity: number) {
      const found = await ensure(owner);
      const cartId = found.cart.id;
      const { price, available, product } = await sellable(variantId, cartId);
      const had = await quantityIn(cartId, variantId);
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
        notice = shortNotice(available, had);
        wanted = available;
      } else if (had + quantity > cartLimits.quantity)
        notice = `You can buy ${cartLimits.quantity} at most`;
      await db
        .insert(items)
        .values({ cartId, variantId, quantity: wanted, seenPrice: price })
        .onConflictDoUpdate({
          target: [items.cartId, items.variantId],
          set: { quantity: wanted, seenPrice: price },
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

    /** Sets a line's quantity (0 takes it out), up to what's free. */
    async set(owner: CartOwner, variantId: string, quantity: number) {
      const found = await find(owner);
      if (!found.cart || !(await quantityIn(found.cart.id, variantId)))
        throw new HTTPException(404, { message: "That isn't in your cart" });
      const cartId = found.cart.id;
      let notice: string | null = null;
      if (quantity === 0)
        await db
          .delete(items)
          .where(and(eq(items.cartId, cartId), eq(items.variantId, variantId)));
      else {
        const { price, available } = await sellable(variantId, cartId).catch(
          () => ({ price: null, available: null }),
        );
        let wanted = quantity;
        if (available !== null && wanted > available) {
          wanted = Math.max(available, 0);
          notice =
            available > 0
              ? `Only ${available} left`
              : "That's sold out: take it out of your cart";
        }
        if (wanted > 0)
          await db
            .update(items)
            .set({
              quantity: wanted,
              ...(price !== null ? { seenPrice: price } : {}),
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
      const rows = await rowsOf(db, cartId);
      const held = await heldStock(
        db,
        rows.map((row) => row.item.variantId),
        cartId,
      );
      for (const { item, variant, product } of rows) {
        const priced = priceLine(
          product,
          variant,
          item.quantity,
          held.get(item.variantId) ?? 0,
          item.seenPrice,
        );
        const where = and(
          eq(items.cartId, cartId),
          eq(items.variantId, item.variantId),
        );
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
