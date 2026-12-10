/*
 * Running the store's orders (PRD 93, part C): Admin → Store → Orders, an
 * order's page and what an admin does with it (fulfil, cancel, refund and
 * notes), the buyer's own orders in Account → Orders, the time-limited
 * download links of digital products, and the store's funnel in Admin →
 * Analytics. Stripe's webhook stays the only writer of an order's payment:
 * a refund asked for here is marked on the order when Stripe confirms it.
 * Money is in the currency's smallest unit.
 */
import { z } from "zod";
import {
  type OrderStatus,
  orderAddressSchema,
  orderGrantKinds,
  orderItemSchema,
  orderPlanSchema,
  orderPlanStates,
  orderStatuses,
  publicOrderSchema,
} from "./store-checkout.js";
import { orderRecoveredSchema, orderRecoverySchema } from "./store-recovery.js";

export const orderLimits = {
  note: 2000,
  reason: 500,
  trackingNumber: 100,
  trackingUrl: 500,
  /** Days a download link opens for after it's made. */
  downloadDays: 7,
} as const;

/** The admin list's filters, besides every order. */
export const orderFilters = [
  "paid",
  "fulfilled",
  "refunded",
  "cancelled",
] as const;
export type OrderFilter = (typeof orderFilters)[number];
export const orderFilterLabels: Record<OrderFilter, string> = {
  paid: "To fulfil",
  fulfilled: "Fulfilled",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

/** Where an order stands once it's paid: what's left to do with it. */
export const orderStages = [
  "awaiting",
  "unfulfilled",
  "fulfilled",
  "cancelled",
] as const;
export type OrderStage = (typeof orderStages)[number];
export const orderStageLabels: Record<OrderStage, string> = {
  awaiting: "Not paid",
  unfulfilled: "Unfulfilled",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled",
};

/** An order's stage, from its status and what's been done with it. */
export function orderStage(order: {
  status: OrderStatus;
  fulfilledAt: string | Date | null;
  cancelledAt: string | Date | null;
}): OrderStage {
  if (order.cancelledAt) return "cancelled";
  if (order.fulfilledAt) return "fulfilled";
  return order.status === "paid" || order.status === "partially_refunded"
    ? "unfulfilled"
    : "awaiting";
}

/** Shown when an admin tries something the order's stage doesn't allow. */
export const orderActionRules = {
  fulfil:
    "Only a paid order that isn't cancelled or fulfilled can be fulfilled",
  cancel:
    "Only a paid order that isn't fulfilled or cancelled can be cancelled",
  refund:
    "Only a paid order with money left on it, beyond refunds Stripe is still making, can be refunded",
  resendDownloads:
    "Only a paid order that isn't cancelled, with an email and a file to download, can have its links sent",
} as const;

/**
 * What can still be refunded: the total less what Stripe says came back
 * and the refunds asked of it that it hasn't confirmed yet.
 */
export const orderRefundable = (order: {
  total: number;
  amountRefunded: number;
  refundPending?: number;
}) =>
  Math.max(order.total - order.amountRefunded - (order.refundPending ?? 0), 0);

/** What an admin can do with an order now (the server checks again). */
export function orderActions(order: {
  status: OrderStatus;
  total: number;
  amountRefunded: number;
  /** Refunds asked of Stripe that it hasn't confirmed yet. */
  refundPending?: number;
  fulfilledAt: string | Date | null;
  cancelledAt: string | Date | null;
  paymentIntent: string | null;
}) {
  const paid =
    order.status === "paid" ||
    order.status === "partially_refunded" ||
    order.status === "refunded";
  return {
    fulfil:
      (order.status === "paid" || order.status === "partially_refunded") &&
      !order.cancelledAt &&
      !order.fulfilledAt,
    cancel: paid && !order.fulfilledAt && !order.cancelledAt,
    refund: paid && !!order.paymentIntent && orderRefundable(order) > 0,
  };
}

// --- Admin -----------------------------------------------------------------

export const adminOrderPageSize = 25;
export const adminOrderListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(orderFilters).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type AdminOrderListQuery = z.input<typeof adminOrderListQuerySchema>;

export const adminOrderRowSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: z.enum(orderStatuses),
  stage: z.enum(orderStages),
  name: z.string().nullable(),
  email: z.string().nullable(),
  currency: z.string(),
  total: z.number().int(),
  amountRefunded: z.number().int(),
  /** Units bought, across its lines. */
  items: z.number().int(),
  oversold: z.boolean(),
  /** Paid in instalments (PRD 126): where its plan is. */
  plan: z.enum(orderPlanStates).nullable().optional(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminOrderRow = z.infer<typeof adminOrderRowSchema>;

export const adminOrderListSchema = z.object({
  items: z.array(adminOrderRowSchema),
  total: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({
    all: z.number().int(),
    paid: z.number().int(),
    fulfilled: z.number().int(),
    refunded: z.number().int(),
    cancelled: z.number().int(),
  }),
  /**
   * Abandoned checkouts and the orders their resume links won back (PRD
   * 151), over the last 30 days.
   */
  recovery: orderRecoverySchema.optional(),
});
export type AdminOrderList = z.infer<typeof adminOrderListSchema>;

/** What an order's timeline records. */
export const orderEventKinds = [
  "placed",
  "paid",
  "refund_requested",
  "refunded",
  "fulfilled",
  "cancelled",
  "note",
  "email",
  // A bundle's grants taken back by a refund or cancel (part D1).
  "revoked",
  // A payment plan's payments, pauses and end (PRD 126).
  "plan",
] as const;
export type OrderEventKind = (typeof orderEventKinds)[number];

export const orderEventSchema = z.object({
  id: z.string(),
  kind: z.enum(orderEventKinds),
  message: z.string(),
  /** Who did it: null for the buyer, Stripe or the system. */
  actor: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
});
export type OrderEvent = z.infer<typeof orderEventSchema>;

/** One thing a bundle on the order granted, as its admin sees it (part D1). */
export const adminOrderGrantSchema = z.object({
  id: z.string(),
  kind: z.enum(orderGrantKinds),
  title: z.string(),
  variantTitle: z.string(),
  sku: z.string(),
  quantity: z.number().int(),
  productId: z.string().nullable(),
  variantId: z.string().nullable(),
  courseId: z.string().nullable(),
  /** A digital item whose product has a file to download. */
  download: z.boolean(),
  /** The stock paying took for it, which revoking puts back. */
  stockTaken: z.number().int().nullable(),
  revokedAt: z.string().nullable(),
  /** A prepaid plan term's end (part D2), once it's granted. */
  endsAt: z.string().nullable().optional(),
});
export type AdminOrderGrant = z.infer<typeof adminOrderGrantSchema>;

export const adminOrderItemSchema = orderItemSchema.extend({
  id: z.string(),
  sku: z.string(),
  productId: z.string().nullable(),
  variantId: z.string().nullable(),
  /** A digital item whose product has a file to download. */
  download: z.boolean(),
  /** A bundle's line: what it granted, each revocable (part D1). */
  grants: z.array(adminOrderGrantSchema).optional(),
});
export type AdminOrderItem = z.infer<typeof adminOrderItemSchema>;

/** One of a payment plan's payments, as its admin sees it (PRD 126). */
export const adminInstalmentSchema = z.object({
  invoiceId: z.string(),
  status: z.enum(["paid", "failed"]),
  /** What it charged, any tax included. */
  amount: z.number().int(),
  paidAt: z.string().nullable(),
  failedAt: z.string().nullable(),
  /** Stripe's page for the invoice, test or live. */
  stripeUrl: z.string().nullable(),
});
export type AdminInstalment = z.infer<typeof adminInstalmentSchema>;

export const adminOrderSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: z.enum(orderStatuses),
  stage: z.enum(orderStages),
  currency: z.string(),
  items: z.array(adminOrderItemSchema),
  subtotal: z.number().int(),
  shipping: z.number().int(),
  discount: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
  /** The plan's first period a bundle's subscription charged with it (part D2). */
  firstPeriod: publicOrderSchema.shape.firstPeriod,
  /** Paid in instalments (PRD 126): the plan and each payment so far. */
  plan: orderPlanSchema
    .extend({
      instalments: z.array(adminInstalmentSchema),
      /**
       * Payments taken after Stripe stopped the plan short: kept, opening
       * nothing, for the admin to refund.
       */
      paidAfterStop: z.number().int(),
    })
    .optional(),
  amountRefunded: z.number().int(),
  amountDisputed: z.number().int(),
  /**
   * Refunds asked of Stripe from here that it hasn't confirmed yet: the
   * order shows them as pending until its webhook says they're done.
   */
  refundPending: z.number().int(),
  /** What can still be refunded: the total less what's come back or is pending. */
  refundable: z.number().int(),
  pricesIncludeTax: z.boolean(),
  customer: z.object({
    userId: z.string().nullable(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    country: z.string().nullable(),
    /** Their paid orders, this one included (by account, else email). */
    orders: z.number().int(),
  }),
  shippingAddress: orderAddressSchema.nullable(),
  shippingRate: z.string().nullable(),
  promotionCodes: z.array(z.string()),
  /** Paid through an abandoned checkout's resume link (PRD 151). */
  recovered: orderRecoveredSchema.nullable().optional(),
  /** The buyer's note from the cart. */
  note: z.string(),
  payment: z.object({
    paymentIntent: z.string().nullable(),
    /** Stripe's page for the payment, test or live. */
    stripeUrl: z.string().nullable(),
    /**
     * Paid at an event's door (PRD 147, part C1), in cash or on the
     * venue's card reader: Stripe never saw it, so it can't refund it.
     */
    door: z.enum(["cash", "card"]).nullable().optional(),
  }),
  oversold: z.boolean(),
  /**
   * Its invoice's signed link (PRD 147, part C3): an order paid in one
   * payment has one. None for a read-only account.
   */
  invoiceUrl: z.string().nullable().optional(),
  fulfilledAt: z.string().nullable(),
  trackingNumber: z.string(),
  trackingUrl: z.string(),
  cancelledAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  refundedAt: z.string().nullable(),
  createdAt: z.string(),
  timeline: z.array(orderEventSchema),
  actions: z.object({
    fulfil: z.boolean(),
    cancel: z.boolean(),
    refund: z.boolean(),
    /** Email the buyer fresh download links. */
    resendDownloads: z.boolean(),
  }),
});
export type AdminOrder = z.infer<typeof adminOrderSchema>;

const trackingUrlSchema = z
  .string()
  .trim()
  .max(orderLimits.trackingUrl)
  .refine(
    (value) => value === "" || /^https?:\/\/[^\s]+$/i.test(value),
    "Use a web address (https://…)",
  );

export const orderFulfilSchema = z.object({
  trackingNumber: z.string().trim().max(orderLimits.trackingNumber).default(""),
  trackingUrl: trackingUrlSchema.default(""),
  /** Email the buyer that it's on its way. */
  notify: z.boolean().default(true),
});
export type OrderFulfil = z.input<typeof orderFulfilSchema>;

export const orderCancelSchema = z.object({
  reason: z.string().trim().max(orderLimits.reason).default(""),
  /** Refund what's left of the payment through Stripe. */
  refund: z.boolean().default(true),
  /** Put tracked items back in stock. */
  restock: z.boolean().default(true),
});
export type OrderCancel = z.input<typeof orderCancelSchema>;

export const orderRefundReasons = [
  "requested_by_customer",
  "duplicate",
  "fraudulent",
] as const;
export const orderRefundReasonLabels: Record<
  (typeof orderRefundReasons)[number],
  string
> = {
  requested_by_customer: "Asked for by the customer",
  duplicate: "A duplicate order",
  fraudulent: "Fraudulent",
};

export const orderRefundSchema = z.object({
  amount: z
    .number()
    .int("Use the smallest unit, like pence")
    .min(1, "Refund at least 1")
    .max(100_000_000),
  reason: z.enum(orderRefundReasons).default("requested_by_customer"),
  note: z.string().trim().max(orderLimits.reason).default(""),
  /**
   * The refund dialog's own id for this refund: sent again (a double
   * click, a retry after no answer), it's the same request to Stripe, so
   * it can't refund twice.
   */
  key: z
    .string()
    .regex(/^[\w-]{8,64}$/, "Use letters, digits and dashes")
    .optional(),
  /**
   * A bundle's grants to take back with this refund (part D1), by their
   * ids on the order: a course closes, a download stops. Stock stays, as
   * for any refunded line. A full refund takes back every one by itself.
   */
  revoke: z.array(z.string().min(1).max(100)).max(100).default([]),
});
export type OrderRefund = z.input<typeof orderRefundSchema>;

export const orderNoteSchema = z.object({
  note: z.string().trim().min(1, "Write a note").max(orderLimits.note),
});

export const orderChangeSchema = z.object({
  order: adminOrderSchema,
  /** What happened, to show the admin: "Stripe is refunding £5.00…". */
  message: z.string(),
});
export type OrderChange = z.infer<typeof orderChangeSchema>;

// --- The buyer's own orders -------------------------------------------------

export const accountOrderRowSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: z.enum(orderStatuses),
  stage: z.enum(orderStages),
  currency: z.string(),
  total: z.number().int(),
  amountRefunded: z.number().int(),
  items: z.number().int(),
  /** The first item's title and image, for the list. */
  title: z.string(),
  image: z.string().nullable(),
  /** Paid in instalments (PRD 126). */
  plan: orderPlanSchema.optional(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AccountOrderRow = z.infer<typeof accountOrderRowSchema>;

export const accountOrderListSchema = z.object({
  items: z.array(accountOrderRowSchema),
});
export type AccountOrderList = z.infer<typeof accountOrderListSchema>;

export const orderDownloadSchema = z.object({
  title: z.string(),
  url: z.string(),
  expiresAt: z.string(),
});
export type OrderDownload = z.infer<typeof orderDownloadSchema>;

export const accountOrderSchema = publicOrderSchema.extend({
  stage: z.enum(orderStages),
  amountRefunded: z.number().int(),
  fulfilledAt: z.string().nullable(),
  trackingNumber: z.string(),
  trackingUrl: z.string(),
  cancelledAt: z.string().nullable(),
  /** Fresh links for its digital items, while the order stands. */
  downloads: z.array(orderDownloadSchema),
  /** Its invoice (PRD 147, part C3), when it was paid in one payment. */
  invoiceUrl: z.string().nullable().optional(),
});
export type AccountOrder = z.infer<typeof accountOrderSchema>;

/** What a signed-in buyer already has of a bundle's items (part D1). */
export const bundleOwnedSchema = z.object({
  /** The items they have: a course they can open, or a download they bought. */
  owned: z.array(z.object({ id: z.string(), title: z.string() })),
  /**
   * The bundle's fair upgrade price for them (part D2), when it's on and
   * takes something off: what they'd pay, and the bundle's own price.
   */
  upgrade: z
    .object({ price: z.number().int(), was: z.number().int() })
    .optional(),
});
export type BundleOwned = z.infer<typeof bundleOwnedSchema>;

/** A digital item's download, by a signed link's token. */
export const storeDownloadPath = (token: string) =>
  `/api/store/downloads/${encodeURIComponent(token)}`;

// --- The store's funnel -----------------------------------------------------

export const storeFunnelSchema = z.object({
  /** The window it covers: 7, 30 or 90. */
  days: z.number().int(),
  /** Visitors who did each, in the window. */
  steps: z.object({
    viewed: z.number().int(),
    added: z.number().int(),
    started: z.number().int(),
    purchased: z.number().int(),
  }),
  /** Orders paid in the window, and what they took less refunds. */
  orders: z.number().int(),
  revenue: z.array(
    z.object({ currency: z.string(), amount: z.number().int() }),
  ),
  /**
   * Bundles (part D1): paid orders with one, their share of all paid
   * orders (0 to 1), and what the bundles sold for (their lines, before
   * discounts), in orders not cancelled or refunded in full.
   */
  bundles: z.object({
    orders: z.number().int(),
    attachRate: z.number(),
    revenue: z.array(
      z.object({ currency: z.string(), amount: z.number().int() }),
    ),
  }),
  /**
   * The most viewed products, with how often they were added and sold
   * (on their own: units a bundle gave count for the bundle).
   */
  products: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      views: z.number().int(),
      added: z.number().int(),
      sold: z.number().int(),
    }),
  ),
});
export type StoreFunnel = z.infer<typeof storeFunnelSchema>;

// --- Invoices (PRD 147, part C3) ---------------------------------------------

/** The statuses an order has an invoice in: paid, whatever came back since. */
export const invoicedStatuses = [
  "paid",
  "partially_refunded",
  "refunded",
] as const satisfies readonly OrderStatus[];

/** An invoice's number as printed: INV-0001. */
export const invoiceNumberText = (number: number) =>
  `INV-${String(number).padStart(4, "0")}`;

/** An order's invoice, at its signed link `/invoices/<token>`. */
export const storeInvoiceSchema = z.object({
  number: z.string(),
  /** "VAT invoice" when the seller has a VAT number and tax was charged. */
  title: z.enum(["Invoice", "VAT invoice"]),
  issuedAt: z.string(),
  /** When it was paid: the date of supply. */
  suppliedAt: z.string(),
  /** An admin corrected the buyer's details since. */
  amendedAt: z.string().nullable(),
  orderNumber: z.number().int(),
  currency: z.string(),
  seller: z.object({
    name: z.string(),
    address: z.string(),
    taxNumber: z.string(),
  }),
  buyer: z.object({
    name: z.string(),
    email: z.string(),
    company: z.string(),
    taxId: z.string(),
    address: z.string(),
  }),
  lines: z.array(
    z.object({
      title: z.string(),
      quantity: z.number().int(),
      unitPrice: z.number().int(),
      amount: z.number().int(),
    }),
  ),
  subtotal: z.number().int(),
  discount: z.number().int(),
  discountCodes: z.array(z.string()),
  shipping: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
  /** Prices include the tax (shown as "includes"), or it was added. */
  pricesIncludeTax: z.boolean(),
  paidWith: z.enum(["online", "cash", "card"]),
  /** What's come back since, shown under the total; it isn't reissued. */
  refunded: z.number().int(),
  refundedAt: z.string().nullable(),
  note: z.string(),
});
export type StoreInvoice = z.infer<typeof storeInvoiceSchema>;

/** What an admin can correct on an issued invoice. */
export const invoiceBuyerSchema = z.object({
  company: z.string().trim().max(200),
  taxId: z.string().trim().max(60),
  address: z.string().trim().max(1000),
});
export type InvoiceBuyer = z.infer<typeof invoiceBuyerSchema>;

/** Admin → Store → Orders: an order's invoice link, and the invoice once issued. */
export const adminOrderInvoiceSchema = z.object({
  /** Its signed link; none for the demo viewer, or an order without one. */
  url: z.string().nullable(),
  invoice: storeInvoiceSchema.nullable(),
});
export type AdminOrderInvoice = z.infer<typeof adminOrderInvoiceSchema>;

/** An invoice's page, at its signed token. */
export const invoicePath = (token: string) => `/invoices/${token}`;
