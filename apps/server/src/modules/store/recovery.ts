/*
 * Win back abandoned checkouts (PRD 151).
 *
 * Recording: when Stripe says a store checkout expired unpaid, the webhook
 * (after the order writer marked the order expired, in the same
 * transaction) keeps it in `store_abandoned_checkouts` for someone who may
 * be emailed about it: they ticked Stripe's promotional-email box, or
 * they're a confirmed newsletter subscriber (who agreed to marketing).
 * A session that a newer checkout of the same cart replaced, an order with
 * no cart (an event's tickets) and an address that paid for an order since
 * are left out. A replayed event finds the row there already.
 *
 * The `checkout_abandoned` trigger reads that table (the flow engine's
 * cursor), and each of its emails asks `prepare` here for its resume link:
 * one per email (its step row), good once for 30 days, with a single-use
 * code from the store's discounts when the step makes one. The link fills
 * the visitor's cart from the order's lines at today's prices and stock
 * (`Checkout.restart`), and the order checkout makes from that cart
 * carries the link: paid, it's recovered.
 */
import { randomUUID } from "node:crypto";
import {
  type BundleChoices,
  type CheckoutResume,
  type CheckoutResumeLine,
  checkoutRecoveryMessage,
  checkoutResumePath,
  formatPrice,
  type OrderRecovered,
  type OrderRecovery,
  type RecoveryConsent,
  recoveryLimits,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  schema,
  sql,
} from "@repo/db";
import type Stripe from "stripe";
import type { BillingTransaction } from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { loadBundles, picksOf } from "./bundles.js";
import { priceRows } from "./cart.js";
import type { RestartLine } from "./checkout.js";
import { readStoreSettings } from "./service.js";

const {
  storeAbandonedCheckouts: abandoned,
  storeDiscounts: discounts,
  storeOrderItems: orderItems,
  storeOrders: orders,
  storeProducts: products,
  storeRecoveryLinks: links,
  storeVariants: variants,
  subscribers,
} = schema;

const day = 24 * 60 * 60 * 1000;
const purpose = "checkout-resume";
/** Orders a buyer got as far as paying for (or is paying for, by bank). */
const placed = ["processing", "paid", "partially_refunded", "refunded"];

/* Recording ------------------------------------------------------------ */

/**
 * After the order writer marked a store checkout's order expired: keeps it
 * for the abandoned-checkout trigger when its buyer may be emailed. True
 * when it was kept now. `writtenAt` is the server's time, not the
 * event's: the automations read these rows behind a cursor, so one Stripe
 * delivered late (after an outage, say) must still be ahead of it.
 */
export async function recordAbandonedCheckout(
  tx: BillingTransaction,
  session: Stripe.Checkout.Session,
  writtenAt: Date,
) {
  const orderId = session.metadata?.storeOrderId;
  if (
    !orderId ||
    session.status !== "expired" ||
    session.payment_status === "paid"
  )
    return false;
  const [order] = await tx
    .select({
      id: orders.id,
      cartId: orders.cartId,
      email: orders.email,
      status: orders.status,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.id, orderId));
  // Expired by this event (not paid, not cancelled), from a cart: an
  // event's tickets are bought on its page, with nothing to fill again.
  if (order?.status !== "expired" || !order.cartId) return false;
  // A newer checkout of the same cart replaced it: that one's the cart now.
  // (Compared in the database: a Date drops the microseconds.)
  const [newer] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.cartId, order.cartId),
        sql`${orders.createdAt} > (select o.created_at from store_orders o where o.id = ${order.id})`,
      ),
    )
    .limit(1);
  if (newer) return false;
  const email = (session.customer_details?.email ?? order.email ?? "")
    .trim()
    .toLowerCase();
  if (!email.includes("@")) return false;
  const consent = await consentOf(tx, session, email);
  if (!consent) return false;
  // Paid for an order since (another tab, another cart): nothing to win back.
  if (await paidSince(tx, email, order.id)) return false;
  const kept = await tx
    .insert(abandoned)
    .values({ orderId, email, consent, createdAt: writtenAt })
    .onConflictDoNothing()
    .returning({ orderId: abandoned.orderId });
  return kept.length > 0;
}

/** Why they may be emailed about it, or null: they may not. */
async function consentOf(
  tx: BillingTransaction,
  session: Stripe.Checkout.Session,
  email: string,
): Promise<RecoveryConsent | null> {
  if (session.consent?.promotions === "opt_in") return "checkout";
  // Otherwise (no box where the law needs none, or left unticked) only a
  // subscriber who already agreed to marketing: the box starts unticked,
  // so leaving it so takes nothing back.
  const [subscriber] = await tx
    .select({ status: subscribers.status })
    .from(subscribers)
    .where(eq(subscribers.email, email))
    .limit(1);
  return subscriber?.status === "confirmed" ? "subscriber" : null;
}

/**
 * Whether an order by this address (or from the abandoned order's cart)
 * was paid for, or is being paid by bank, since the abandoned order was
 * made: they've bought since.
 */
export async function paidSince(
  executor: Database | BillingTransaction,
  email: string,
  orderId: string,
) {
  const [found] = await executor
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        inArray(orders.status, placed),
        // In the database: a Date drops the microseconds.
        sql`${orders.createdAt} > (select o.created_at from store_orders o where o.id = ${orderId})`,
        sql`(lower(${orders.email}) = ${email.toLowerCase()} or ${orders.cartId} = (select o.cart_id from store_orders o where o.id = ${orderId}))`,
      ),
    )
    .limit(1);
  return !!found;
}

/* The link ------------------------------------------------------------- */

/** A resume link's token: the link's id, signed. */
export const resumeToken = (secret: string, linkId: string) =>
  `${linkId}.${signatureOf(secret, purpose, linkId)}`;

/** The link a token names; null when it isn't one of ours. */
export function readResumeToken(secret: string, token: string) {
  const [linkId, given, extra] = token.split(".");
  if (!linkId || !given || extra !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, purpose, linkId))
    ? linkId
    : null;
}

export type RecoveryDeps = {
  secret: string;
  origin: string;
  /** Stripe's store gateway, for a code's coupon; null without Stripe. */
  gateway: () => StoreCheckoutGateway | null;
  now?: () => Date;
};

/** What an abandoned checkout's email carries, or why it can't go. */
export type PreparedRecovery =
  | {
      url: string;
      /** The message block's words: the lines, the total and the code. */
      message: string;
      code: string | null;
    }
  | { skip: string };

export function createRecovery(db: Database, deps: RecoveryDeps) {
  const now = deps.now ?? (() => new Date());
  const origin = deps.origin.replace(/\/+$/, "");

  /**
   * The order's lines as they were: the top-level ones, which were charged,
   * each bundle with the picks its items were sold as (its item rows: the
   * product names the bundle's item, the variant the pick).
   */
  async function linesOf(orderId: string) {
    const rows = await db
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        variantId: orderItems.variantId,
        kind: orderItems.kind,
        title: orderItems.title,
        variantTitle: orderItems.variantTitle,
        image: orderItems.image,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
        bump: orderItems.bump,
        bundleLineId: orderItems.bundleLineId,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(orderItems.position);
    const top = rows.filter((row) => !row.bundleLineId);
    const bundles = await loadBundles(
      db,
      top.flatMap((row) =>
        row.kind === "bundle" && row.productId ? [row.productId] : [],
      ),
    );
    // A bundle's picks, as the failed payment's put-back reads them.
    return top.map((line) => {
      const loaded = line.productId ? bundles.get(line.productId) : undefined;
      const choices: BundleChoices | undefined = loaded
        ? picksOf(
            loaded,
            rows.filter((row) => row.bundleLineId === line.id),
          )
        : undefined;
      return { ...line, choices };
    });
  }

  /**
   * The order's lines as they'd come back now, priced as the cart prices
   * them (`priceRows`): each at today's price and stock, a bundle with its
   * picks and its items' stock, an order bump at its bump price while the
   * same product is still the bump on offer; or why it won't come back
   * (gone, sold out, no longer the bump), and what changed. `currency` is
   * the store's now: a price is said to have changed only when the order
   * was in the same one.
   */
  async function todayOf(
    orderId: string,
    order: { currency: string },
    currency: string,
  ): Promise<CheckoutResumeLine[]> {
    const sold = await linesOf(orderId);
    const ids = sold.flatMap((line) =>
      line.variantId ? [line.variantId] : [],
    );
    const found = ids.length
      ? await db
          .select({ variant: variants, product: products })
          .from(variants)
          .innerJoin(products, eq(products.id, variants.productId))
          .where(inArray(variants.id, ids))
      : [];
    const byId = new Map(found.map((row) => [row.variant.id, row]));
    // The lines as a cart would hold them. An event's tickets are bought
    // from its own page, never a cart.
    const rows = sold.flatMap((line) => {
      const row = line.variantId ? byId.get(line.variantId) : undefined;
      if (!row || row.product.kind === "ticket") return [];
      return [
        {
          item: {
            cartId: "",
            variantId: row.variant.id,
            quantity: line.quantity,
            seenPrice: line.unitPrice,
            choices: line.choices ?? {},
            bump: line.bump,
            addedAt: new Date(0),
          },
          variant: row.variant,
          product: row.product,
        },
      ];
    });
    const { lines: priced } = await priceRows(db, rows, null);
    const pricedOf = new Map(
      priced.map((line) => [line.row.item.variantId, line]),
    );
    const sameCurrency = order.currency === currency;
    return sold.map((line): CheckoutResumeLine => {
      const row = line.variantId ? pricedOf.get(line.variantId) : undefined;
      const base = {
        title: line.title,
        variantTitle: line.variantTitle,
        image: row?.row.variant?.image ?? line.image,
        quantity: line.quantity,
      };
      const gone = (note: string) => ({ ...base, price: null, note });
      if (!row || row.priced.issue === "unavailable")
        return gone("No longer sold, so it's left out.");
      if (row.priced.issue === "sold_out")
        return gone("Sold out, so it's left out.");
      // Ticked at checkout as the order's bump: it comes back only while
      // the same product is still the bump on offer.
      if (line.bump && !row.bump)
        return gone("No longer offered with this order, so it's left out.");
      const notes = [
        row.priced.issue === "short"
          ? `Only ${row.priced.buyable} left, so that many come back.`
          : null,
        row.priced.issue === "choose"
          ? "Its choices have changed: pick them again in your cart."
          : null,
        sameCurrency && row.priced.price !== line.unitPrice
          ? `The price has changed since: it was ${formatPrice(line.unitPrice, currency)}.`
          : null,
      ].filter(Boolean);
      return {
        ...base,
        quantity:
          row.priced.issue === "short" ? row.priced.buyable : line.quantity,
        price: row.priced.price,
        note: notes.length ? notes.join(" ") : null,
      };
    });
  }

  /**
   * Whether the person a checkout was abandoned by has bought since it was
   * (the address it was kept for, or the order's, or the same cart).
   */
  async function boughtSince(orderId: string) {
    const [row] = await db
      .select({ kept: abandoned.email, email: orders.email })
      .from(orders)
      .leftJoin(abandoned, eq(abandoned.orderId, orders.id))
      .where(eq(orders.id, orderId));
    const email = (row?.kept ?? row?.email ?? "").trim().toLowerCase();
    return paidSince(db, email, orderId);
  }

  /**
   * A code for one email: a store discount, once, for this percentage,
   * ending with the link. Its id and code come from the email's step row,
   * so a retry makes the same one (and Stripe's idempotency key agrees).
   * Null, with why, when the store can't make one now.
   */
  async function codeFor(
    stepRowId: string,
    percentOff: number,
    expiresAt: Date,
  ): Promise<{ id: string; code: string } | { none: string }> {
    const settings = await readStoreSettings(db);
    if (!settings.promotionCodes)
      return { none: "the store isn't taking discount codes" };
    const gateway = deps.gateway();
    if (!gateway) return { none: "Stripe isn't set up" };
    const id = `recovery-${stepRowId}`;
    const [made] = await db
      .select({ id: discounts.id, code: discounts.code })
      .from(discounts)
      .where(eq(discounts.id, id));
    if (made) return made;
    const code = `COMEBACK-${signatureOf(
      deps.secret,
      "checkout-code",
      stepRowId,
    )
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 8)
      .toUpperCase()}`;
    const { couponId } = await gateway.createDiscount({
      discountId: id,
      code,
      percentOff,
      amountOff: null,
      currency: settings.currency,
      maxRedemptions: 1,
    });
    await db
      .insert(discounts)
      .values({
        id,
        code,
        percentOff,
        amountOff: null,
        currency: settings.currency,
        minimum: null,
        maxRedemptions: 1,
        expiresAt,
        active: true,
        stripeCouponId: couponId,
        createdBy: null,
      })
      .onConflictDoNothing();
    return { id, code };
  }

  return {
    /**
     * One abandoned checkout's email: its link (made once per email, so a
     * retry sends the same one), the message block's words and, when the
     * step makes one, its code. Says why it can't go when the order's gone.
     */
    async prepare(input: {
      stepRowId: string;
      orderId: string;
      percentOff: number | null;
    }): Promise<PreparedRecovery & { note?: string }> {
      const [order] = await db
        .select({ id: orders.id, currency: orders.currency })
        .from(orders)
        .where(eq(orders.id, input.orderId));
      if (!order)
        return { skip: "Not sent: the checkout it was about was deleted." };
      // As the link would bring it back now, in the store's currency: a
      // cart with nothing left to buy isn't worth an email.
      const { currency } = await readStoreSettings(db);
      const lines = await todayOf(order.id, order, currency);
      if (!lines.length)
        return {
          skip: "Not sent: the checkout it was about had nothing in it.",
        };
      if (lines.every((line) => line.price === null))
        return {
          skip: "Not sent: nothing in the checkout it was about can be bought now.",
        };
      let [link] = await db
        .select()
        .from(links)
        .where(eq(links.stepRowId, input.stepRowId));
      let note: string | undefined;
      if (!link) {
        const expiresAt = new Date(
          now().getTime() + recoveryLimits.linkDays * day,
        );
        let discountId: string | null = null;
        if (input.percentOff) {
          const code = await codeFor(
            input.stepRowId,
            input.percentOff,
            expiresAt,
          );
          if ("none" in code) note = `It went without its code: ${code.none}.`;
          else discountId = code.id;
        }
        await db
          .insert(links)
          .values({
            id: randomUUID(),
            orderId: order.id,
            stepRowId: input.stepRowId,
            discountId,
            expiresAt,
          })
          .onConflictDoNothing();
        [link] = await db
          .select()
          .from(links)
          .where(eq(links.stepRowId, input.stepRowId));
      }
      if (!link) return { skip: "Not sent: its link couldn't be kept." };
      const [discount] = link.discountId
        ? await db
            .select({ code: discounts.code, percentOff: discounts.percentOff })
            .from(discounts)
            .where(eq(discounts.id, link.discountId))
        : [];
      const code =
        discount?.percentOff != null
          ? {
              code: discount.code,
              percentOff: discount.percentOff,
              expiresAt: link.expiresAt,
            }
          : null;
      const amounts = lines.map((line) =>
        line.price === null ? null : line.price * line.quantity,
      );
      return {
        url: `${origin}${checkoutResumePath}/${resumeToken(deps.secret, link.id)}`,
        message: checkoutRecoveryMessage({
          lines: lines.map((line, index) => ({
            title: line.title,
            variantTitle: line.variantTitle,
            quantity: line.quantity,
            amount: amounts[index] ?? null,
          })),
          total: amounts.reduce<number>((sum, each) => sum + (each ?? 0), 0),
          currency,
          code,
        }),
        code: code?.code ?? null,
        note,
      };
    },

    /**
     * What a resume link would bring back, read only (mail scanners open
     * links): each line at today's price, or why it won't come back.
     */
    async view(token: string): Promise<CheckoutResume> {
      const linkId = readResumeToken(deps.secret, token);
      if (!linkId) return { status: "missing" };
      const [link] = await db.select().from(links).where(eq(links.id, linkId));
      if (!link) return { status: "missing" };
      if (link.usedAt) return { status: "used" };
      if (link.expiresAt <= now()) return { status: "expired" };
      const [order] = await db
        .select({ currency: orders.currency })
        .from(orders)
        .where(eq(orders.id, link.orderId));
      if (!order) return { status: "missing" };
      if (await boughtSince(link.orderId)) return { status: "bought" };
      const { currency } = await readStoreSettings(db);
      const shown = await todayOf(link.orderId, order, currency);
      const [discount] = link.discountId
        ? await db
            .select({ code: discounts.code, percentOff: discounts.percentOff })
            .from(discounts)
            .where(eq(discounts.id, link.discountId))
        : [];
      return {
        status: "ready",
        currency,
        lines: shown,
        code:
          discount?.percentOff != null
            ? { code: discount.code, percentOff: discount.percentOff }
            : null,
        expiresAt: link.expiresAt.toISOString(),
      };
    },

    /**
     * Takes a link, once: marked used in one statement, so two opens can't
     * both fill a cart. Its lines and code, or why it can't be taken.
     */
    async claim(token: string): Promise<
      | {
          status: "ready";
          linkId: string;
          lines: RestartLine[];
          code: string | null;
        }
      | { status: "used" | "expired" | "missing" | "bought" }
    > {
      const linkId = readResumeToken(deps.secret, token);
      if (!linkId) return { status: "missing" };
      // Bought since the email: nothing to win back, and the link and its
      // code stay as they are.
      const [named] = await db
        .select({ orderId: links.orderId, usedAt: links.usedAt })
        .from(links)
        .where(eq(links.id, linkId));
      if (named && !named.usedAt && (await boughtSince(named.orderId)))
        return { status: "bought" };
      const at = now();
      const [taken] = await db
        .update(links)
        .set({ usedAt: at })
        .where(
          and(
            eq(links.id, linkId),
            isNull(links.usedAt),
            gt(links.expiresAt, at),
          ),
        )
        .returning();
      if (!taken) {
        const [link] = await db
          .select({ usedAt: links.usedAt })
          .from(links)
          .where(eq(links.id, linkId));
        return { status: !link ? "missing" : link.usedAt ? "used" : "expired" };
      }
      const lines = await linesOf(taken.orderId);
      const [discount] = taken.discountId
        ? await db
            .select({ code: discounts.code })
            .from(discounts)
            .where(eq(discounts.id, taken.discountId))
        : [];
      return {
        status: "ready",
        linkId: taken.id,
        lines: lines.map((line) => ({
          variantId: line.variantId,
          title: line.variantTitle
            ? `${line.title} (${line.variantTitle})`
            : line.title,
          quantity: line.quantity,
          bump: line.bump,
          choices: line.choices,
        })),
        code: discount?.code ?? null,
      };
    },

    /** Gives a link back after filling the cart failed, so it can be tried again. */
    async release(linkId: string) {
      await db.update(links).set({ usedAt: null }).where(eq(links.id, linkId));
    },

    /**
     * Admin → Store → Orders: the last 30 days' checkouts that ended unpaid
     * (once per cart, and not when the cart was paid for later), how many
     * of them may be asked back, the orders paid through a resume link and
     * what they brought after refunds, and the newest that may be asked
     * back. Emails unmasked: the route masks them for a read-only account.
     */
    async summary(): Promise<OrderRecovery> {
      const since = new Date(
        now().getTime() - recoveryLimits.summaryDays * day,
      );
      const iso = since.toISOString();
      const [counts] = (
        await db.execute<{ abandoned: number; askable: number }>(sql`
          select
            (select count(distinct o.cart_id)::int from store_orders o
              where o.status = 'expired' and o.cart_id is not null
                and coalesce(o.closed_at, o.updated_at) > ${iso}
                and not exists (
                  select 1 from store_orders later
                  where later.cart_id = o.cart_id
                    and later.created_at > o.created_at
                    and later.status in ('processing', 'paid', 'partially_refunded', 'refunded')
                )) as abandoned,
            (select count(*)::int from store_abandoned_checkouts a
              where a.created_at > ${iso}) as askable
        `)
      ).rows;
      const recovered = await db
        .select({
          currency: orders.currency,
          count: sql<number>`count(*)::int`,
          amount: sql<number>`coalesce(sum(${orders.total} - ${orders.amountRefunded}), 0)::int`,
        })
        .from(orders)
        .where(
          and(
            isNotNull(orders.recoveryLinkId),
            inArray(orders.status, placed),
            sql`coalesce(${orders.paidAt}, ${orders.createdAt}) > ${iso}`,
          ),
        )
        .groupBy(orders.currency);
      const recent = await db
        .select({
          orderId: abandoned.orderId,
          email: abandoned.email,
          createdAt: abandoned.createdAt,
          total: orders.total,
          currency: orders.currency,
          recovered: sql<boolean>`exists (
            select 1 from store_orders r
            join store_recovery_links l on l.id = r.recovery_link_id
            where l.order_id = ${abandoned.orderId}
              and r.status in ('processing', 'paid', 'partially_refunded', 'refunded')
          )`,
        })
        .from(abandoned)
        .innerJoin(orders, eq(orders.id, abandoned.orderId))
        .where(gt(abandoned.createdAt, since))
        .orderBy(desc(abandoned.createdAt))
        .limit(recoveryLimits.recent);
      const { currency } = await readStoreSettings(db);
      return {
        days: recoveryLimits.summaryDays,
        currency,
        abandoned: Number(counts?.abandoned ?? 0),
        askable: Number(counts?.askable ?? 0),
        recovered: recovered.reduce((sum, row) => sum + Number(row.count), 0),
        revenue: recovered
          .filter((row) => Number(row.amount) > 0)
          .map((row) => ({
            currency: row.currency,
            amount: Number(row.amount),
          })),
        recent: recent.map((row) => ({
          orderId: row.orderId,
          email: row.email,
          total: row.total,
          currency: row.currency,
          abandonedAt: row.createdAt.toISOString(),
          recovered: !!row.recovered,
        })),
      };
    },

    /** On an order's page: the abandoned checkout it was recovered from. */
    async recoveredOf(linkId: string | null): Promise<OrderRecovered | null> {
      if (!linkId) return null;
      const [row] = await db
        .select({
          orderId: links.orderId,
          number: orders.number,
          sentAt: links.createdAt,
          code: discounts.code,
        })
        .from(links)
        .innerJoin(orders, eq(orders.id, links.orderId))
        .leftJoin(discounts, eq(discounts.id, links.discountId))
        .where(eq(links.id, linkId));
      return row
        ? {
            fromOrder: { id: row.orderId, number: row.number },
            sentAt: row.sentAt.toISOString(),
            code: row.code ?? null,
          }
        : null;
    },
  };
}

export type Recovery = ReturnType<typeof createRecovery>;
