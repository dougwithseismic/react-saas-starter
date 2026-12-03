import assert from "node:assert/strict";
import test from "node:test";
import {
  bundleItemInputSchema,
  fairUpgradePrice,
  firstPeriodTitle,
  planItemTitle,
  planTermEnd,
  prepaidCovers,
  prepaidMessage,
} from "@repo/contracts";
import type Stripe from "stripe";
import {
  createStripeStoreCheckout,
  type StoreSessionInput,
} from "../../src/modules/billing/stripe.js";
import { storeOneTimeOf } from "../../src/modules/billing/webhook.js";

// The fair upgrade price (PRD 93, part D2): the bundle's price less what
// the buyer paid for what they own, never below the floor, never above
// the price.
test("the fair upgrade price takes off what was paid, down to the floor", () => {
  // Owns nothing: the price.
  assert.equal(fairUpgradePrice(4000, 0, 0), 4000);
  // Owns some: the price less what they paid.
  assert.equal(fairUpgradePrice(4000, 900, 0), 3100);
  // Owns everything, paid more than the bundle: the floor.
  assert.equal(fairUpgradePrice(4000, 5200, 0), 0);
  assert.equal(fairUpgradePrice(4000, 5200, 1500), 1500);
  // The floor holds even when they paid little.
  assert.equal(fairUpgradePrice(4000, 900, 3500), 3500);
  // A floor above the price is the price.
  assert.equal(fairUpgradePrice(4000, 900, 9000), 4000);
  // A refund that left a negative amount paid takes nothing off.
  assert.equal(fairUpgradePrice(4000, -300, 0), 4000);
});

test("a plan item's names", () => {
  assert.equal(planItemTitle("pro", 1), "1 month of Pro");
  assert.equal(planItemTitle("team", 12), "12 months of Team");
  assert.equal(planItemTitle("pro", null), "Pro membership");
  assert.equal(firstPeriodTitle("pro"), "Pro, first period");
  assert.equal(firstPeriodTitle("gone"), "gone, first period");
});

test("a prepaid term ends the same day that many months on, or the month's last", () => {
  const at = (iso: string, months: number) =>
    planTermEnd(new Date(iso), months).toISOString();
  assert.equal(at("2026-12-02T10:30:00.000Z", 3), "2027-03-02T10:30:00.000Z");
  assert.equal(at("2026-01-31T00:00:00.000Z", 1), "2026-02-28T00:00:00.000Z");
  assert.equal(at("2027-12-31T08:00:00.000Z", 2), "2028-02-29T08:00:00.000Z");
  assert.equal(at("2026-05-15T00:00:00.000Z", 36), "2029-05-15T00:00:00.000Z");
  // Back to back, a term's end is the next one's start.
  const first = planTermEnd(new Date("2026-01-31T00:00:00.000Z"), 1);
  assert.equal(planTermEnd(first, 1).toISOString(), "2026-03-28T00:00:00.000Z");
});

test("a bundle's plan item: one plan, months only of a plan, 1 to 36", () => {
  const parse = (input: unknown) => bundleItemInputSchema.safeParse(input);
  assert.ok(parse({ plan: "pro", months: 3 }).success);
  assert.ok(parse({ plan: "team" }).success);
  assert.equal(parse({ plan: "pro", months: 0 }).success, false);
  assert.equal(parse({ plan: "pro", months: 37 }).success, false);
  assert.equal(parse({ plan: "free", months: 1 }).success, false);
  assert.equal(parse({ productId: "p", months: 2 }).success, false);
  assert.equal(parse({ plan: "pro", productId: "p" }).success, false);
  assert.equal(parse({ plan: "pro", quantity: 2 }).success, false);
});

// The share of a subscription's first invoice a bundle's one-time price
// paid, which the subscription commission leaves out.
test("the store's one-time part of a first invoice, net of tax", () => {
  const invoice = (
    changes: Partial<Stripe.Invoice>,
    metadata: Record<string, string> | null = {
      storeOrderId: "order-1",
      storeOneTime: "5000",
    },
  ) =>
    ({
      billing_reason: "subscription_create",
      subtotal: 6900,
      parent: metadata
        ? { subscription_details: { metadata } }
        : { subscription_details: null },
      ...changes,
    }) as Stripe.Invoice;
  // No tax: the one-time part as it is.
  assert.equal(storeOneTimeOf(invoice({}), 6900), 5000);
  // Net of tax: its share of what's left.
  assert.equal(
    storeOneTimeOf(invoice({}), 5750),
    Math.round(5750 * (5000 / 6900)),
  );
  // Never more than the net.
  assert.equal(storeOneTimeOf(invoice({ subtotal: 4000 }), 3000), 3000);
  // A renewal, a subscription without a bundle, nothing paid: none.
  assert.equal(
    storeOneTimeOf(invoice({ billing_reason: "subscription_cycle" }), 6900),
    0,
  );
  assert.equal(storeOneTimeOf(invoice({}, null), 6900), 0);
  assert.equal(storeOneTimeOf(invoice({}, { storeOneTime: "5000" }), 6900), 0);
  assert.equal(storeOneTimeOf(invoice({}), 0), 0);
});

// Prices with tax inside them and prices with tax added split fairly: by
// the invoice's own lines, each net of its discounts and the tax in it.
test("the store's one-time part splits by the first invoice's lines", () => {
  const line = (
    amount: number,
    type: "subscription_item_details" | "invoice_item_details",
    changes: Record<string, unknown> = {},
  ) =>
    ({
      amount,
      parent: { type },
      discount_amounts: [],
      taxes: [],
      ...changes,
    }) as unknown as Stripe.InvoiceLineItem;
  const invoice = (data: Stripe.InvoiceLineItem[], hasMore = false) =>
    ({
      billing_reason: "subscription_create",
      subtotal: 6900,
      parent: {
        subscription_details: {
          metadata: { storeOrderId: "order-1", storeOneTime: "5000" },
        },
      },
      lines: { data, has_more: hasMore },
    }) as unknown as Stripe.Invoice;
  const tax = (amount: number, behavior: "inclusive" | "exclusive") => ({
    taxes: [{ amount, tax_behavior: behavior }],
  });
  // The plan's 19.00 with 20% tax added; the bundle's 50.00 with its tax
  // (8.33) inside. Net of tax: 19.00 and 41.67, where the subtotal's share
  // would have given the bundle 43.96.
  const mixed = [
    line(1900, "subscription_item_details", tax(380, "exclusive")),
    line(5000, "invoice_item_details", tax(833, "inclusive")),
  ];
  assert.equal(storeOneTimeOf(invoice(mixed), 6067), 4167);
  // A discount on the plan's line comes off the plan's part only.
  const discounted = [
    line(1900, "subscription_item_details", {
      discount_amounts: [{ amount: 400, discount: "di_1" }],
    }),
    line(5000, "invoice_item_details", tax(833, "inclusive")),
  ];
  assert.equal(storeOneTimeOf(invoice(discounted), 5667), 4167);
  // Lines not all there: the subtotal's share, as before.
  assert.equal(storeOneTimeOf(invoice(mixed, true), 6900), 5000);
});

// A subscription bundle's checkout with Stripe Tax on: the workspace's
// customer may have no address, and Stripe refuses tax for an existing
// customer unless Checkout may save the one the buyer types.
test("a subscription bundle's checkout lets Stripe Tax save the address", async () => {
  const made: Stripe.Checkout.SessionCreateParams[] = [];
  const stripe = {
    checkout: {
      sessions: {
        async create(params: Stripe.Checkout.SessionCreateParams) {
          made.push(params);
          return { id: "cs_test_tax", client_secret: "cs_test_tax_secret" };
        },
      },
    },
  } as unknown as Stripe;
  const gateway = createStripeStoreCheckout(stripe);
  const input: StoreSessionInput = {
    orderId: "order-tax",
    orderNumber: 7,
    currency: "GBP",
    lines: [
      {
        name: "Member bundle",
        description: null,
        image: null,
        unitAmount: 3000,
        quantity: 1,
      },
    ],
    email: null,
    returnUrl: "https://shop.test/return",
    expiresAt: new Date(Date.now() + 31 * 60_000),
    shipping: null,
    automaticTax: true,
    pricesIncludeTax: true,
    coupon: null,
    phone: false,
    branding: {
      displayName: "Shop",
      buttonColor: "#000000",
      backgroundColor: "#ffffff",
      borderStyle: "rounded",
      fontFamily: "default",
    },
  };
  const subscription = {
    customerId: "cus_test_tax",
    priceId: "price_pro_test",
    quantity: 1,
    metadata: { organizationId: "org-tax", plan: "pro" },
  };
  await gateway.createSession({ ...input, subscription });
  assert.equal(made[0]?.mode, "subscription");
  assert.equal(made[0]?.customer, "cus_test_tax");
  assert.deepEqual(made[0]?.customer_update, { address: "auto" });
  assert.deepEqual(made[0]?.automatic_tax, { enabled: true });
  // Tax off: nothing to save.
  await gateway.createSession({ ...input, automaticTax: false, subscription });
  assert.equal(made[1]?.customer_update, undefined);
  // A one-time order has no existing customer to update.
  await gateway.createSession(input);
  assert.equal(made[2]?.customer_update, undefined);
});

// A prepaid term covers its plan and the plans before it: subscribing to
// one of them would pay twice for what the term already gives.
test("a prepaid term covers its plan and those below it", () => {
  assert.equal(prepaidCovers("pro", "pro"), true);
  assert.equal(prepaidCovers("pro", "free"), true);
  assert.equal(prepaidCovers("pro", "team"), false);
  assert.equal(prepaidCovers("team", "pro"), true);
  assert.equal(
    prepaidMessage("pro", new Date("2027-03-02T10:00:00Z")),
    "Pro is prepaid until 2 Mar 2027.",
  );
});
