/*
 * An order's invoice (PRD 147, part C3). Any order paid in one payment has
 * one (products, tickets, door sales); a plan's or instalments' orders
 * keep Stripe's invoices, one per payment, and the demo's sample orders
 * have none (removing them would free their numbers). It's issued the
 * first time it's opened: the next number (one sequence, never reused) and
 * the seller and buyer as they stand then, so a later settings change
 * doesn't rewrite it. The lines and money are the order's, which don't
 * change once it's paid, and so is whether tax was added or included; a
 * refund shows under the total and the invoice isn't reissued.
 *
 * It's read at a signed link (`/invoices/<token>`, the order's id and an
 * HMAC of it), like a ticket's, so a guest's email keeps working. Only an
 * admin corrects the buyer's company, VAT number and address on it.
 */
import {
  countryName,
  type InvoiceBuyer,
  invoicedStatuses,
  invoiceNumberText,
  invoicePath,
  isSampleData,
  type StoreInvoice,
} from "@repo/contracts";
import { asc, type Database, eq, schema, sql } from "@repo/db";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { readStoreSettings } from "./service.js";

const {
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeInvoices: invoices,
} = schema;

type OrderRow = typeof orders.$inferSelect;
type InvoiceRow = typeof invoices.$inferSelect;

const purpose = "store-invoice";

/** An order's invoice token: its id and the signature of it. */
export const invoiceToken = (secret: string, orderId: string) =>
  `${orderId}.${signatureOf(secret, purpose, orderId)}`;

/** The order a token is for, checked against its signature. */
export function invoiceOrderOf(secret: string, token: string) {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const orderId = token.slice(0, dot);
  const given = token.slice(dot + 1);
  return given && signatureMatches(given, signatureOf(secret, purpose, orderId))
    ? orderId
    : null;
}

/** An order's invoice page, absolute. */
export const invoiceUrl = (origin: string, secret: string, orderId: string) =>
  `${origin}${invoicePath(invoiceToken(secret, orderId))}`;

/**
 * Whether an order has an invoice of ours: paid in one payment, and not one
 * of the demo's sample orders. Those are deleted with their invoice when
 * the samples are removed, which would leave a gap in the numbers or hand
 * the last one out again.
 */
export function invoiceable(
  order: Pick<
    OrderRow,
    "id" | "status" | "instalments" | "stripeSubscriptionId"
  >,
) {
  return (
    (invoicedStatuses as readonly string[]).includes(order.status) &&
    !order.instalments &&
    !order.stripeSubscriptionId &&
    !isSampleData(order.id)
  );
}

/**
 * Whether the order's tax was added to its prices rather than included in
 * them, from its own amounts: Stripe charged under the store's setting at
 * checkout, which may have changed since. Added tax is what makes the parts
 * sum to the total.
 */
export function taxAdded(
  order: Pick<OrderRow, "subtotal" | "discount" | "shipping" | "tax" | "total">,
) {
  return (
    order.tax > 0 &&
    order.subtotal - order.discount + order.shipping + order.tax === order.total
  );
}

type Address = {
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
};

/** An address as printed, a line each. */
export function addressText(address: Address | null | undefined) {
  if (!address) return "";
  return [
    address.line1,
    address.line2,
    address.city,
    [address.state, address.postalCode].filter(Boolean).join(" "),
    address.country ? countryName(address.country) : "",
  ]
    .map((line) => line?.trim())
    .filter(Boolean)
    .join("\n");
}

export type InvoicesDeps = {
  /** The site's name: the seller's when the store has none. */
  siteName?: () => Promise<string>;
};

export function createInvoices(db: Database, deps: InvoicesDeps = {}) {
  /**
   * The order's invoice, issued now if it hasn't been: null for an order
   * without one. One at a time under a lock, so two first opens can't take
   * the same number or leave a gap.
   */
  async function issue(orderId: string) {
    const [had] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.orderId, orderId));
    if (had) return had;
    const settings = await readStoreSettings(db);
    const seller =
      settings.invoiceName || (await deps.siteName?.())?.trim() || "";
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('store_invoices'))`,
      );
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId));
      if (!order || !invoiceable(order)) return null;
      const [{ next } = { next: 1 }] = await tx
        .select({
          next: sql<number>`coalesce(max(${invoices.number}), 0)::int + 1`,
        })
        .from(invoices);
      const [made] = await tx
        .insert(invoices)
        .values({
          orderId,
          number: next,
          sellerName: seller,
          sellerAddress: settings.invoiceAddress,
          sellerTaxNumber: settings.taxNumber,
          note: settings.invoiceNote,
          buyerName: order.name ?? order.shippingAddress?.name ?? "",
          buyerEmail: order.email ?? "",
          buyerCompany: order.buyerCompany ?? "",
          buyerTaxId: order.buyerTaxId?.value ?? "",
          buyerAddress: addressText(
            order.billingAddress ?? order.shippingAddress,
          ),
        })
        .onConflictDoNothing({ target: invoices.orderId })
        .returning();
      if (made) return made;
      const [raced] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.orderId, orderId));
      return raced ?? null;
    });
  }

  async function shape(row: InvoiceRow): Promise<StoreInvoice | null> {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, row.orderId));
    if (!order?.paidAt) return null;
    const lines = await db
      .select({
        title: orderItems.title,
        variantTitle: orderItems.variantTitle,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.position));
    return {
      number: invoiceNumberText(row.number),
      title: row.sellerTaxNumber && order.tax > 0 ? "VAT invoice" : "Invoice",
      issuedAt: row.issuedAt.toISOString(),
      suppliedAt: order.paidAt.toISOString(),
      amendedAt: row.amendedAt?.toISOString() ?? null,
      orderNumber: order.number,
      currency: order.currency,
      seller: {
        name: row.sellerName,
        address: row.sellerAddress,
        taxNumber: row.sellerTaxNumber,
      },
      buyer: {
        name: row.buyerName,
        email: row.buyerEmail,
        company: row.buyerCompany,
        taxId: row.buyerTaxId,
        address: row.buyerAddress,
      },
      lines: lines.map((line) => ({
        title: line.variantTitle
          ? `${line.title} (${line.variantTitle})`
          : line.title,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        amount: line.unitPrice * line.quantity,
      })),
      subtotal: order.subtotal,
      discount: order.discount,
      discountCodes: order.promotionCodes.filter(
        (code) => !code.startsWith("coupon:") && !code.startsWith("promo_"),
      ),
      shipping: order.shipping,
      tax: order.tax,
      total: order.total,
      // As it was charged, not as the store's setting says today.
      pricesIncludeTax: !taxAdded(order),
      paidWith:
        order.doorPayment === "cash"
          ? "cash"
          : order.doorPayment === "card"
            ? "card"
            : "online",
      refunded: order.amountRefunded,
      refundedAt: order.amountRefunded
        ? (order.refundedAt?.toISOString() ?? null)
        : null,
      note: row.note,
    };
  }

  return {
    issue,

    /** The order's invoice, issued now if it hasn't been. */
    async view(orderId: string) {
      const row = await issue(orderId);
      return row ? shape(row) : null;
    },

    /** The invoice if it's been issued, without issuing it. */
    async issued(orderId: string) {
      const [row] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.orderId, orderId));
      return row ? shape(row) : null;
    },

    /** An admin corrects the buyer's company, VAT number and address. */
    async amend(orderId: string, buyer: InvoiceBuyer) {
      const row = await issue(orderId);
      if (!row) return null;
      const [changed] = await db
        .update(invoices)
        .set({
          buyerCompany: buyer.company,
          buyerTaxId: buyer.taxId,
          buyerAddress: buyer.address,
          amendedAt: new Date(),
        })
        .where(eq(invoices.orderId, orderId))
        .returning();
      return changed ? shape(changed) : null;
    },
  };
}

export type Invoices = ReturnType<typeof createInvoices>;
