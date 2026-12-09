/*
 * The store's overlay starters (PRD 95, part C), on the server: what a
 * visitor's rules ask of the store (whether they've ordered, and the order
 * total that ships free to them), the discount codes overlays show, and
 * back in stock: addresses waiting for a sold-out product, each sent one
 * email once it can be bought again, and then forgotten.
 */
import {
  escapeHtml,
  freeDeliveryFor,
  type PublicDiscount,
  productPath,
  productSlugFromPath,
  productSoldOut,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  eq,
  inArray,
  isNull,
  lt,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { TransactionalEmail } from "../auth/email.js";
import { type DiscountRow, discountIssue, timesUsed } from "./cart.js";
import { readStoreSettings, type Store } from "./service.js";

const {
  storeOrders: orders,
  storeDiscounts: discounts,
  storeStockAlerts: alerts,
} = schema;

/** Orders that were paid for, refunded since or not. */
const orderedStatuses = ["paid", "partially_refunded", "refunded"];

/** Whether they've ordered from the store: the "Has ordered" rule. */
export async function hasOrdered(
  db: Database,
  user: { id: string; email: string; emailVerified: boolean } | null,
) {
  if (!user) return false;
  // As owned products count them: theirs, or a guest order to an address
  // their account has verified.
  const theirs = user.emailVerified
    ? or(
        eq(orders.userId, user.id),
        and(
          isNull(orders.userId),
          sql`lower(${orders.email}) = ${user.email.toLowerCase()}`,
        ),
      )
    : eq(orders.userId, user.id);
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(theirs, inArray(orders.status, orderedStatuses)))
    .limit(1);
  return !!row;
}

/** The order total that ships free to a country: "Free delivery reaches them". */
export async function freeDeliveryTo(db: Database, country: string | null) {
  const settings = await readStoreSettings(db);
  const amount = freeDeliveryFor(settings.shippingZones, country);
  return amount === null ? null : { amount, currency: settings.currency };
}

/** The codes among these that work now, by code, as a visitor may see them. */
export type DiscountLookup = (
  codes: string[],
) => Promise<Map<string, PublicDiscount>>;

/**
 * A DiscountLookup on the store's discounts: a code is there while it's
 * on, unexpired, not used up and in the store's currency, and codes are
 * switched on. Its minimum stays a term the block states.
 */
export function usableDiscounts(db: Database): DiscountLookup {
  return async (codes) => {
    const found = new Map<string, PublicDiscount>();
    if (!codes.length) return found;
    const [rows, settings] = await Promise.all([
      // A code limited to an event's tickets isn't the shop's to show.
      db
        .select()
        .from(discounts)
        .where(and(inArray(discounts.code, codes), isNull(discounts.eventId))),
      readStoreSettings(db),
    ]);
    const now = new Date();
    const checked = await Promise.all(
      rows.map(async (row) => {
        const used =
          row.maxRedemptions === null ? 0 : await timesUsed(db, row.code);
        // Any cart reaches the minimum here: it's said, not checked.
        const issue = discountIssue(
          row,
          used,
          Number.MAX_SAFE_INTEGER,
          settings,
          now,
        );
        return issue ? null : publicDiscount(row, settings.currency);
      }),
    );
    for (const discount of checked)
      if (discount) found.set(discount.code, discount);
    return found;
  };
}

const publicDiscount = (
  row: DiscountRow,
  currency: string,
): PublicDiscount => ({
  code: row.code,
  kind: row.percentOff !== null ? "percent" : "amount",
  value: row.percentOff ?? row.amountOff ?? 0,
  currency,
  minimum: row.minimum,
  expiresAt: row.expiresAt?.toISOString() ?? null,
});

// --- Back in stock -----------------------------------------------------------

/** What saving an address for a product came to. */
export type StockAlertSaved = "saved" | "not-a-product" | "in-stock";

export type StockAlertsDeps = {
  /** The product as its page shows it, by id or address. */
  products: Pick<Store, "publicProduct">;
  appOrigin: string;
  /** Sends through the order template; unset or unconfigured, nothing goes. */
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  emailReady?: boolean;
  logger?: Pick<Logger, "warn">;
};

/** A send that never finished (the server stopped) waits again after this. */
const stuckAfter = 60 * 60 * 1000;

/** The email: "Linen shirt is back in stock". */
export function backInStockEmail(title: string, url: string) {
  const lines = [
    `Good news: ${title} is back in stock.`,
    `You asked us to tell you when it came back, so here it is: ${url}`,
    "This is the only email we'll send about it.",
  ];
  return {
    subject: `${title} is back in stock`,
    body: lines.join("\n\n"),
    html: [
      `<p>Good news: ${escapeHtml(title)} is back in stock.</p>`,
      `<p>You asked us to tell you when it came back, so here it is: <a href="${escapeHtml(url)}">${escapeHtml(title)}</a></p>`,
      `<p>${escapeHtml(lines[2] ?? "")}</p>`,
    ].join(""),
  };
}

export function createStockAlerts(db: Database, deps: StockAlertsDeps) {
  const origin = deps.appOrigin.replace(/\/$/, "");
  /** The product, or null for one that isn't on the site. */
  const productAt = (ref: string) =>
    deps.products.publicProduct(ref).then(
      (found) => found.product,
      (error) => {
        if (error instanceof HTTPException && error.status === 404) return null;
        throw error;
      },
    );

  /** Emails everyone waiting for a product, if it can be bought now. */
  async function sendFor(productId: string): Promise<number> {
    if (!deps.sendEmail || !deps.emailReady) return 0;
    const product = await productAt(productId);
    if (!product || productSoldOut(product)) return 0;
    // Taken by this send, so another (the sweep, a save) never sends twice.
    const claimed = await db
      .update(alerts)
      .set({ sentAt: new Date() })
      .where(and(eq(alerts.productId, productId), isNull(alerts.sentAt)))
      .returning({ id: alerts.id, email: alerts.email });
    const url = `${origin}${productPath(product.slug)}`;
    const email = backInStockEmail(product.title, url);
    let sent = 0;
    for (const row of claimed) {
      try {
        await deps.sendEmail({
          kind: "order",
          email: row.email,
          name: "there",
          url,
          ...email,
        });
      } catch (error) {
        deps.logger?.warn(
          {
            productId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A back in stock email wasn't sent",
        );
        // Waits for the next try.
        await db
          .update(alerts)
          .set({ sentAt: null })
          .where(eq(alerts.id, row.id));
        continue;
      }
      // Sent: the address isn't kept.
      await db.delete(alerts).where(eq(alerts.id, row.id));
      sent += 1;
    }
    return sent;
  }

  return {
    /**
     * Saves an address against the product whose page a form was sent
     * from. Only a sold-out product takes one; asking twice keeps one.
     */
    async save({
      page,
      email,
    }: {
      page: string | null;
      email: string;
    }): Promise<StockAlertSaved> {
      const slug = page ? productSlugFromPath(page) : null;
      const product = slug ? await productAt(slug) : null;
      if (!product) return "not-a-product";
      if (!productSoldOut(product)) return "in-stock";
      await db
        .insert(alerts)
        .values({
          id: crypto.randomUUID(),
          productId: product.id,
          email: email.trim().toLowerCase(),
        })
        .onConflictDoNothing();
      return "saved";
    },

    sendFor,

    /**
     * Every product someone's waiting for, sent to where it's back: the
     * server runs it every few minutes, so stock that comes back any way
     * (a save, a cancelled order) is told.
     */
    async sweep(now = new Date()) {
      // Until email is set up, addresses only wait.
      if (!deps.sendEmail || !deps.emailReady) return 0;
      await db
        .update(alerts)
        .set({ sentAt: null })
        .where(lt(alerts.sentAt, new Date(now.getTime() - stuckAfter)));
      const waiting = await db
        .selectDistinct({ productId: alerts.productId })
        .from(alerts)
        .where(isNull(alerts.sentAt));
      let sent = 0;
      for (const { productId } of waiting) sent += await sendFor(productId);
      return sent;
    },

    /** How many addresses wait for a product: its editor's count. */
    async waiting(productId: string) {
      const [row] = await db
        .select({ n: count() })
        .from(alerts)
        .where(and(eq(alerts.productId, productId), isNull(alerts.sentAt)));
      return Number(row?.n ?? 0);
    },
  };
}
export type StockAlerts = ReturnType<typeof createStockAlerts>;
