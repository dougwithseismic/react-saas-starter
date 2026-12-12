/*
 * The store's cart and checkout (PRD 93, part B). The cart lives on the
 * server, keyed by a signed cookie for a visitor and by the account once
 * they sign in; every price and stock figure in it is worked out on the
 * server, never sent by the browser. Checkout is Stripe's embedded form on
 * the site's own /checkout page, and Stripe's webhook is the only thing
 * that marks an order paid. Money is in the currency's smallest unit.
 */
import { z } from "zod";
import { checkoutVisitSchema } from "./analytics.js";
import { countryName } from "./countries.js";
import {
  moneySchema,
  productKinds,
  productOptionSchema,
  type ShippingZone,
  type StoreSettings,
  storeLimits,
} from "./store.js";
import { orderTicketSchema } from "./tickets.js";

export const cartLimits = {
  /** Different items a cart holds. */
  lines: 50,
  /** Of one item. */
  quantity: 99,
  note: 500,
  /** Days a cart is kept after its last change. */
  days: 30,
} as const;

/** The site's cart and checkout addresses (app routes, never pages). */
export const cartPath = "/cart";
export const checkoutPath = "/checkout";
export const checkoutCompletePath = "/checkout/complete";

const variantIdSchema = z.string().min(1).max(100);

/**
 * A bundle's picks (part D1): its item's id → the variant chosen, for each
 * item that's a whole product with several variants.
 */
export const bundleChoicesSchema = z
  .record(z.string().min(1).max(100), variantIdSchema)
  .refine(
    (choices) => Object.keys(choices).length <= storeLimits.bundleItems,
    "Too many picks",
  );
export type BundleChoices = z.infer<typeof bundleChoicesSchema>;

export const cartAddSchema = z.object({
  variantId: variantIdSchema,
  quantity: z.number().int().min(1).max(cartLimits.quantity).default(1),
  /** A bundle's picks; they replace the line's when it's in the cart already. */
  choices: bundleChoicesSchema.optional(),
});
export type CartAdd = z.input<typeof cartAddSchema>;
export const cartQuantitySchema = z.object({
  /** 0 takes the item out. */
  quantity: z.number().int().min(0).max(cartLimits.quantity),
  /** A bundle line's picks, changed in the cart. */
  choices: bundleChoicesSchema.optional(),
});
export const cartNoteSchema = z.object({
  note: z.string().trim().max(cartLimits.note),
});
/** A discount code typed into the cart. */
export const cartCodeSchema = z.object({
  code: z.string().trim().min(1).max(40),
});
export type CartCode = z.infer<typeof cartCodeSchema>;

/**
 * What stands between a line and checkout: the item is no longer sold
 * (deleted, archived or switched off), none are left, fewer are left than
 * the line asks for, or a bundle's item still needs its variant picked.
 */
export const cartIssues = [
  "unavailable",
  "sold_out",
  "short",
  "choose",
] as const;
export type CartIssue = (typeof cartIssues)[number];

/** One of a bundle line's items (part D1), as the cart shows it. */
export const cartBundleItemSchema = z.object({
  id: z.string(),
  kind: z.enum(["product", "course", "plan"]),
  title: z.string(),
  /** How many each bundle gives. */
  quantity: z.number().int(),
  /** The variant it comes as, "M / Blue"; empty before a pick or without options. */
  variantTitle: z.string(),
  variantId: z.string().nullable(),
  /** The buyer picks from these: a whole product with several variants. */
  choose: z
    .object({
      options: z.array(productOptionSchema),
      variants: z.array(
        z.object({
          id: z.string(),
          options: z.array(z.string()),
          available: z.boolean(),
        }),
      ),
    })
    .nullable(),
  issue: z.enum(cartIssues).nullable(),
});
export type CartBundleItem = z.infer<typeof cartBundleItemSchema>;

export const cartLineSchema = z.object({
  variantId: z.string(),
  productId: z.string().nullable(),
  /** The product's address, for a link; null once it's gone. */
  slug: z.string().nullable(),
  title: z.string(),
  /** The options picked, "M / Blue"; empty for a product without options. */
  variantTitle: z.string(),
  image: z.string().nullable(),
  kind: z.enum(productKinds),
  unitPrice: z.number().int(),
  quantity: z.number().int(),
  /** unitPrice × quantity. */
  total: z.number().int(),
  /** The price when it was put in the cart, when it has changed since. */
  wasPrice: z.number().int().nullable(),
  /** How many can be bought now; null when there's no limit. */
  available: z.number().int().nullable(),
  issue: z.enum(cartIssues).nullable(),
  /** A bundle's items, with their picks (part D1). */
  bundle: z
    .object({
      items: z.array(cartBundleItemSchema),
      /** It grants a course or a plan, so checkout needs the buyer signed in. */
      needsAccount: z.boolean(),
      /** Its plan starts a subscription at checkout (part D2). */
      startsSubscription: z.boolean().optional(),
    })
    .optional(),
  /**
   * A bundle at its fair upgrade price (part D2): its own price, and the
   * items the buyer has that took it down.
   */
  upgrade: z
    .object({ price: z.number().int(), owned: z.array(z.string()) })
    .optional(),
  /** Added with checkout's tick box (PRD 126, part A1). */
  bump: z.boolean().optional(),
});
export type CartLine = z.infer<typeof cartLineSchema>;

/**
 * The order bump checkout offers (PRD 126, part A1): one product, one tick
 * box, in the same payment. `added` once it's ticked: its line is in the
 * cart at `price`.
 */
export const cartBumpSchema = z.object({
  variantId: z.string(),
  productId: z.string(),
  title: z.string(),
  image: z.string().nullable(),
  kind: z.enum(productKinds),
  price: z.number().int(),
  /** Its own price, shown as "was" when the bump's is lower. */
  regularPrice: z.number().int(),
  /** The tick box's line. */
  text: z.string(),
  added: z.boolean(),
});
export type CartBump = z.infer<typeof cartBumpSchema>;
export const cartBumpToggleSchema = z.object({ added: z.boolean() });

/** The discount code in a cart, checked against the cart as it is now. */
export const cartDiscountSchema = z.object({
  code: z.string(),
  /**
   * What it takes off the subtotal, as near as the cart can tell (Stripe
   * works out the exact amount at checkout); 0 while it doesn't apply.
   */
  amount: z.number().int(),
  /** Why it doesn't apply now ("Spend £50.00 to use this code"); null when it does. */
  issue: z.string().nullable(),
});
export type CartDiscount = z.infer<typeof cartDiscountSchema>;

/**
 * A payment plan the cart can be paid on (PRD 126): offered while the cart
 * is one product on a plan, once. `price` is each monthly payment, the
 * first at checkout; `total` what they add up to. `chosen`: checkout uses
 * it.
 */
export const cartInstalmentsSchema = z.object({
  payments: z.number().int(),
  price: z.number().int(),
  total: z.number().int(),
  chosen: z.boolean(),
});
export type CartInstalments = z.infer<typeof cartInstalmentsSchema>;
export const cartInstalmentsInputSchema = z.object({ chosen: z.boolean() });

export const cartSchema = z.object({
  lines: z.array(cartLineSchema),
  /** Items in all, for the header's count. */
  count: z.number().int(),
  /** Lines that can be bought, before shipping, tax and discounts. */
  subtotal: z.number().int(),
  currency: z.string(),
  pricesIncludeTax: z.boolean(),
  note: z.string(),
  /** Whether checkout is on: Stripe's keys are set. */
  checkout: z.boolean(),
  /**
   * Checkout is off but shows its preview (PRD 104): the cart goes to
   * checkout's layout, where nothing can be paid for.
   */
  checkoutPreview: z.boolean(),
  /** Whether anything in it is posted, so checkout asks for an address. */
  shipping: z.boolean(),
  /** Whether the shop takes discount codes (Settings → Discount codes). */
  codes: z.boolean(),
  discount: cartDiscountSchema.nullable(),
  /** The order bump on offer, ticked or not; null when there's none. */
  bump: cartBumpSchema.nullish(),
  /** The payment plan it can be paid on (PRD 126), or null. */
  instalments: cartInstalmentsSchema.nullable().optional(),
});
export type Cart = z.infer<typeof cartSchema>;

/** Adding, with what happened when fewer were left than asked for. */
export const cartChangeSchema = z.object({
  cart: cartSchema,
  /** "Only 2 left: your cart has all of them." */
  notice: z.string().nullable(),
});
export type CartChange = z.infer<typeof cartChangeSchema>;

/** A cart with lines that have an issue can't go to checkout. */
export const cartReady = (cart: Pick<Cart, "lines">) =>
  cart.lines.length > 0 && cart.lines.every((line) => !line.issue);

// --- Checkout ----------------------------------------------------------------

export const shipCountrySchema = z.object({
  code: z.string(),
  name: z.string(),
});
export type ShipCountry = z.infer<typeof shipCountrySchema>;

/** What the checkout page needs before it starts a session. Public. */
export const checkoutInfoSchema = z.object({
  enabled: z.boolean(),
  /** `"embedded"` for Stripe Embedded Checkout; `"hosted"` for Paddle, Lemon Squeezy & Whop (PRD 181). */
  mode: z.enum(["embedded", "hosted"]).optional(),
  /** Active payment provider id (`stripe`, `stripe_managed`, `paddle`, `lemonsqueezy`, `whop`). */
  provider: z.string().optional(),
  /** Stripe's publishable key, for Stripe.js; null while checkout is off or hosted. */
  publishableKey: z.string().nullable(),
  /**
   * Where the store ships, by name; null when it ships anywhere (no zones),
   * so checkout asks for no country first.
   */
  countries: z.array(shipCountrySchema).nullable(),
  /** The visitor's country, when the site knows it and the store ships there. */
  country: z.string().nullable(),
  /**
   * Checkout is off and the store shows its preview (PRD 104): the page
   * draws checkout's layout with a disabled card form and starts nothing.
   */
  checkoutPreview: z.boolean(),
  /**
   * For an admin while checkout is off: the server settings Stripe still
   * needs, by name. Null for everyone else, and once checkout is on.
   */
  missing: z.array(z.string()).nullable(),
});
export type CheckoutInfo = z.infer<typeof checkoutInfoSchema>;

/** What every view of the checkout preview says (PRD 104). */
export const checkoutPreviewLabel = "Preview: payments aren't connected yet";

/** What a paywall's store sale counts as in its results: its plan. */
export const paywallSalePlan = "product";

/**
 * The paywall a store purchase started from (PRD 94, part C follow-up):
 * Buy on a "Bought a product" paywall remembers it, checkout keeps it with
 * the order, and once the order is paid the products it offered count as
 * that paywall's conversion (plan "product"), with what they sold for.
 */
export const paywallSaleSchema = z.strictObject({
  // The paywall's id; null for the plain message, counted as "default".
  paywall: z.string().min(1).max(200).nullish(),
  // The page it was on.
  path: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site"),
  device: z.enum(["desktop", "tablet", "phone"]).optional(),
  source: z.string().max(40).optional(),
  // The products it sold: only their lines count, not the rest of the cart.
  products: z.array(z.string().min(1).max(100)).min(1).max(50),
});
export type PaywallSale = z.infer<typeof paywallSaleSchema>;

export const checkoutStartSchema = z.object({
  /** Where to ship, when the store has shipping zones and the cart posts. */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  /** The page checkout was started from, kept with the order. */
  pageUrl: z.string().max(2000).optional(),
  /** The paywall whose Buy sent them here, if one did. */
  paywall: paywallSaleSchema.optional(),
  /** The visit it started in: its referrer and campaign tags. */
  visit: checkoutVisitSchema.optional(),
});
export type CheckoutStart = z.infer<typeof checkoutStartSchema>;

export const checkoutSessionSchema = z.object({
  /** Stripe's embedded checkout mounts with this (empty string when `checkoutUrl` is used). */
  clientSecret: z.string(),
  publishableKey: z.string(),
  /** Hosted checkout redirect URL for Paddle, Lemon Squeezy, or Whop (PRD 181). */
  checkoutUrl: z.url().optional(),
  orderId: z.string(),
  /** The cart as checkout charges it. */
  cart: cartSchema,
  /** Where it ships, when the store has zones. */
  country: z.string().nullable(),
  /** The rates checkout offers there, cheapest first. */
  rates: z.array(z.object({ name: z.string(), amount: z.number().int() })),
  /** Prices that changed since the items were added. */
  notices: z.array(z.string()),
  /** When the reserved stock is let go: the session's expiry. */
  reservedUntil: z.string(),
});
export type CheckoutSession = z.infer<typeof checkoutSessionSchema>;

/** The error code when the cart changed under checkout: reload the cart. */
export const cartChangedCode = "CART_CHANGED";

/**
 * How Stripe's form is drawn, to sit in the site's look: the template's ink
 * button on white, its rounded corners and Inter. Stripe takes these
 * fonts only; edit here with the site's theme.
 */
export const storeCheckoutBranding = {
  buttonColor: "#111111",
  backgroundColor: "#ffffff",
  borderStyle: "rounded",
  fontFamily: "inter",
} as const;

// --- Orders ------------------------------------------------------------------

export const orderStatuses = [
  "pending",
  "processing",
  "paid",
  "partially_refunded",
  "refunded",
  "expired",
  "failed",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const orderStatusLabels: Record<OrderStatus, string> = {
  pending: "Awaiting payment",
  processing: "Payment processing",
  paid: "Paid",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
  expired: "Expired",
  failed: "Payment failed",
};
/** Whether an order's money has been taken (some may since be refunded). */
export const orderPaid = (status: OrderStatus) =>
  status === "paid" || status === "partially_refunded" || status === "refunded";

export const orderAddressSchema = z.object({
  name: z.string(),
  line1: z.string(),
  line2: z.string(),
  city: z.string(),
  state: z.string(),
  postalCode: z.string(),
  country: z.string(),
});
export type OrderAddress = z.infer<typeof orderAddressSchema>;

/**
 * What a bundle's line grants (part D1): a product to ship or download, or a
 * course. A course's or a page's own line (PRD 94, part C) is its grant.
 */
export const orderGrantKinds = [
  "physical",
  "digital",
  "course",
  "plan",
  "page",
  "ticket",
  "booking",
] as const;
export type OrderGrantKind = (typeof orderGrantKinds)[number];

/** One thing a bundle on an order granted, as its buyer sees it. */
export const orderIncludedSchema = z.object({
  title: z.string(),
  variantTitle: z.string(),
  kind: z.enum(orderGrantKinds),
  quantity: z.number().int(),
  /** Taken back by a refund or cancel. */
  revoked: z.boolean(),
  /** Where to open it: a course's page, for its buyer; else null. */
  href: z.string().nullable(),
  /** A prepaid plan term's end (part D2), once it's granted. */
  endsAt: z.string().nullable().optional(),
});
export type OrderIncluded = z.infer<typeof orderIncludedSchema>;

export const orderItemSchema = z.object({
  title: z.string(),
  variantTitle: z.string(),
  image: z.string().nullable(),
  slug: z.string().nullable(),
  kind: z.enum(productKinds),
  unitPrice: z.number().int(),
  quantity: z.number().int(),
  total: z.number().int(),
  /** A bundle's line: what it granted (part D1). */
  includes: z.array(orderIncludedSchema).optional(),
  /**
   * A course's line (PRD 99, part C1): its page while the order opens it,
   * else null.
   */
  href: z.string().nullable().optional(),
  /** A course's line taken back by a refund or cancel. */
  revoked: z.boolean().optional(),
  /** Added at checkout as an order bump (PRD 126, part A1). */
  bump: z.boolean().optional(),
  /** An event's tickets (PRD 147, part B): one per attendee, with its page. */
  tickets: z.array(orderTicketSchema).optional(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

/** An order as its buyer sees it on the completion page. */
export const publicOrderSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: z.enum(orderStatuses),
  currency: z.string(),
  items: z.array(orderItemSchema),
  subtotal: z.number().int(),
  shipping: z.number().int(),
  discount: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
  /**
   * A bundle that started a subscription (part D2): the plan's first
   * period, charged with the order (in its subtotal), and the plan.
   */
  firstPeriod: z
    .object({ amount: z.number().int(), plan: z.string() })
    .optional(),
  /** Paid in instalments (PRD 126): its totals are what's been paid. */
  plan: z.lazy(() => orderPlanSchema).optional(),
  pricesIncludeTax: z.boolean(),
  email: z.string().nullable(),
  shippingAddress: orderAddressSchema.nullable(),
  shippingRate: z.string().nullable(),
  promotionCodes: z.array(z.string()),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PublicOrder = z.infer<typeof publicOrderSchema>;

/**
 * Where a payment plan is (PRD 126): paying, paused (a payment's retries
 * all failed: what it bought is closed until it's paid), paid in full, or
 * stopped before the last payment (refunded, cancelled, or Stripe gave up).
 */
export const orderPlanStates = [
  "paying",
  "paused",
  "complete",
  "stopped",
] as const;
export type OrderPlanState = (typeof orderPlanStates)[number];
export const orderPlanStateLabels: Record<OrderPlanState, string> = {
  paying: "Paying in instalments",
  paused: "Paused: a payment is due",
  complete: "Paid in full",
  stopped: "Plan stopped",
};

export const orderPlanSchema = z.object({
  /** Payments in all, and how many have been made. */
  payments: z.number().int(),
  paid: z.number().int(),
  /** Each payment, before any tax added to it. */
  amount: z.number().int(),
  state: z.enum(orderPlanStates),
  /** Stripe's page to pay the payment that failed, while it's paused. */
  payUrl: z.string().nullable(),
});
export type OrderPlan = z.infer<typeof orderPlanSchema>;

/** A plan's state from its order's columns. */
export function orderPlanState(order: {
  instalments: number;
  instalmentsPaid: number;
  suspendedAt: unknown;
  planEndedAt: unknown;
}): OrderPlanState {
  if (order.instalmentsPaid >= order.instalments) return "complete";
  if (order.planEndedAt) return "stopped";
  if (order.suspendedAt) return "paused";
  return "paying";
}

/** "2 of 3 payments made". */
export const orderPlanProgress = (plan: Pick<OrderPlan, "paid" | "payments">) =>
  `${plan.paid} of ${plan.payments} payments made`;

/** One line of an address, "1 High St, Leeds, LS1 1AA, United Kingdom". */
export function addressLines(address: OrderAddress): string[] {
  return [
    address.name,
    address.line1,
    address.line2,
    [address.city, address.state, address.postalCode]
      .filter(Boolean)
      .join(", "),
    countryName(address.country),
  ].filter(Boolean);
}

// --- Shipping ----------------------------------------------------------------

/** The zone that ships to a country, if any. */
export function zoneFor(zones: ShippingZone[], country: string) {
  return (
    zones.find((zone) => zone.countries.some((code) => code === country)) ??
    null
  );
}

/**
 * A zone's rates for a subtotal, cheapest first: a rate with a `freeOver`
 * the subtotal reaches costs nothing.
 */
export function shippingRates(zone: ShippingZone, subtotal: number) {
  return zone.rates
    .map((rate) => ({
      name: rate.name,
      amount:
        rate.freeOver !== null && subtotal >= rate.freeOver ? 0 : rate.amount,
    }))
    .sort((a, b) => a.amount - b.amount);
}

/** Every country the store ships to, by name; null when it ships anywhere. */
export function shipCountries(
  settings: Pick<StoreSettings, "shippingZones">,
): ShipCountry[] | null {
  if (!settings.shippingZones.length) return null;
  return [...new Set(settings.shippingZones.flatMap((zone) => zone.countries))]
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

// --- Discounts (Admin → Store → Discounts) -----------------------------------

export const discountKinds = ["percent", "amount"] as const;
export type DiscountKind = (typeof discountKinds)[number];

export const discountInputSchema = z
  .object({
    /** What a buyer types: letters, digits, - and _, kept upper case. */
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z0-9_-]{3,40}$/,
        "Use 3 to 40 letters, digits, dashes or underscores",
      ),
    kind: z.enum(discountKinds),
    /** A percentage (1–100) or an amount off in the smallest unit. */
    value: z.number().int().min(1),
    /** The smallest subtotal it applies to; null for any. */
    minimum: moneySchema.nullable().default(null),
    /** How many orders may use it; null for no limit. */
    maxRedemptions: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .nullable()
      .default(null),
    expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
    /**
     * Limits it to one event's tickets (PRD 147, part B2a), and to some of
     * its tiers (empty: every tier). Such a code works in that event's
     * ticket checkout only, never the cart.
     */
    eventId: z.string().min(1).nullable().default(null),
    tierIds: z.array(z.string().min(1)).max(20).default([]),
  })
  .superRefine((value, context) => {
    if (!value.eventId && value.tierIds.length)
      context.addIssue({
        code: "custom",
        path: ["tierIds"],
        message: "Choose the event its tickets are for",
      });
    if (value.kind === "percent" && value.value > 100)
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: "A percentage is 100 at most",
      });
    if (value.kind === "amount" && value.value > 100_000_000)
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: "That amount is too high",
      });
  });
export type DiscountInput = z.input<typeof discountInputSchema>;

export const discountSchema = z.object({
  id: z.string(),
  code: z.string(),
  kind: z.enum(discountKinds),
  value: z.number().int(),
  currency: z.string().nullable(),
  minimum: z.number().int().nullable(),
  maxRedemptions: z.number().int().nullable(),
  expiresAt: z.string().nullable(),
  active: z.boolean(),
  /** Paid orders that used it (and free ticket orders, for an event's). */
  used: z.number().int(),
  /** The event whose tickets it's limited to, and which of its tiers. */
  event: z.object({ id: z.string(), title: z.string() }).nullable(),
  tiers: z.array(z.object({ id: z.string(), name: z.string() })),
  createdAt: z.string(),
});
export type Discount = z.infer<typeof discountSchema>;
export const discountListSchema = z.object({
  discounts: z.array(discountSchema),
  /** Whether the cart takes codes (Settings); a code made while off waits. */
  promotionCodes: z.boolean(),
  /** Whether codes can be made: Stripe's keys are set. */
  enabled: z.boolean(),
  /** Events that sell tickets, with their tiers, to limit a code to. */
  events: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      tiers: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
});
export type DiscountList = z.infer<typeof discountListSchema>;
export const discountActiveSchema = z.object({ active: z.boolean() });
