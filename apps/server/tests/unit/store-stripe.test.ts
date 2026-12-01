import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import {
  createStripeStoreCheckout,
  type StoreSessionInput,
} from "../../src/modules/billing/stripe.js";

// The store's Stripe calls against a fake Stripe client: what's sent is what
// matters. A store discount is a bare coupon with no promotion code, so
// there's nothing to type into plan checkout (which only takes promotion
// codes); and the store's sessions take only the coupon the server checked,
// so affiliate and plan codes never work in the store.
function fakeStripe() {
  const sent: Record<string, unknown[]> = {};
  const record = (name: string, value: unknown) => {
    sent[name] ??= [];
    sent[name].push(value);
  };
  const stripe = {
    coupons: {
      async create(params: unknown) {
        record("coupons.create", params);
        return { id: "coupon_1" };
      },
    },
    promotionCodes: {
      async create(params: unknown) {
        record("promotionCodes.create", params);
        return { id: "promo_1" };
      },
      async update(...args: unknown[]) {
        record("promotionCodes.update", args);
        return { id: args[0] };
      },
    },
    checkout: {
      sessions: {
        async create(params: unknown) {
          record("sessions.create", params);
          return { id: "cs_test_1", client_secret: "cs_test_1_secret" };
        },
      },
    },
  } as unknown as Stripe;
  return { stripe, sent };
}

const session = (coupon: string | null): StoreSessionInput => ({
  orderId: "order_1",
  orderNumber: 1001,
  currency: "GBP",
  lines: [
    {
      name: "Linen tee",
      description: "M",
      image: "https://shop.test/media/tee.webp",
      unitAmount: 2500,
      quantity: 2,
    },
    {
      name: "Field notes",
      description: null,
      image: null,
      unitAmount: 900,
      quantity: 1,
    },
  ],
  email: null,
  returnUrl:
    "https://shop.test/checkout/complete?session={CHECKOUT_SESSION_ID}",
  expiresAt: new Date(Date.now() + 31 * 60 * 1000),
  shipping: null,
  automaticTax: false,
  pricesIncludeTax: true,
  coupon,
  phone: false,
  branding: {
    displayName: "Shop",
    buttonColor: "#111111",
    backgroundColor: "#ffffff",
    borderStyle: "rounded",
    fontFamily: "inter",
  },
});

test("a store discount is a bare coupon: no promotion code to type anywhere", async () => {
  const { stripe, sent } = fakeStripe();
  const gateway = createStripeStoreCheckout(stripe);
  const capped = await gateway.createDiscount({
    discountId: "disc_1",
    code: "TEN",
    percentOff: 10,
    amountOff: null,
    currency: "GBP",
    maxRedemptions: 50,
  });
  await gateway.createDiscount({
    discountId: "disc_2",
    code: "FIVER",
    percentOff: null,
    amountOff: 500,
    currency: "GBP",
    maxRedemptions: null,
  });
  assert.deepEqual(capped, { couponId: "coupon_1" });
  assert.equal(sent["promotionCodes.create"], undefined);
  const [percent, amount] = sent["coupons.create"] as Record<string, unknown>[];
  assert.deepEqual(percent, {
    name: "TEN",
    duration: "once",
    percent_off: 10,
    max_redemptions: 50,
    metadata: { storeDiscountId: "disc_1" },
  });
  assert.deepEqual(amount, {
    name: "FIVER",
    duration: "once",
    amount_off: 500,
    currency: "gbp",
    metadata: { storeDiscountId: "disc_2" },
  });
});

test("an old store promotion code is switched off for good", async () => {
  const { stripe, sent } = fakeStripe();
  await createStripeStoreCheckout(stripe).retirePromotionCode("promo_old");
  assert.deepEqual(sent["promotionCodes.update"], [
    ["promo_old", { active: false }],
  ]);
});

test("a store session names each line and takes only the server's coupon", async () => {
  const { stripe, sent } = fakeStripe();
  const gateway = createStripeStoreCheckout(stripe);
  await gateway.createSession(session("coupon_ten"));
  await gateway.createSession(session(null));
  const [withCode, without] = sent["sessions.create"] as Record<
    string,
    unknown
  >[];
  assert.ok(withCode && without);
  // Never Stripe's own code field, with or without a code.
  assert.equal("allow_promotion_codes" in withCode, false);
  assert.equal("allow_promotion_codes" in without, false);
  assert.deepEqual(withCode.discounts, [{ coupon: "coupon_ten" }]);
  assert.equal("discounts" in without, false);
  const lines = withCode.line_items as {
    price_data: Record<string, unknown>;
  }[];
  assert.deepEqual(
    lines.map((line) => line.price_data.product_data),
    [
      {
        name: "Linen tee",
        description: "M",
        images: ["https://shop.test/media/tee.webp"],
      },
      { name: "Field notes" },
    ],
  );
  assert.equal(
    lines.some((line) => "product" in line.price_data),
    false,
  );
});
