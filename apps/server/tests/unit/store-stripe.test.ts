import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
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

// PRD 151: store sessions ask for promotional-email consent, which Stripe
// shows only where the law needs a box, with recovery on as Stripe's
// abandoned-cart guide sets it. An account Stripe won't ask it for (outside
// the US) gets the session without either, and isn't asked again.
test("a store session asks for promotional-email consent, and goes without it where Stripe refuses", async () => {
  const { stripe, sent } = fakeStripe();
  const gateway = createStripeStoreCheckout(stripe);
  await gateway.createSession({ ...session(null), promotionsConsent: true });
  await gateway.createSession(session(null));
  const [asked, plain] = sent["sessions.create"] as Record<string, unknown>[];
  assert.deepEqual(asked?.consent_collection, { promotions: "auto" });
  assert.deepEqual(asked?.after_expiration, { recovery: { enabled: true } });
  assert.equal("consent_collection" in (plain ?? {}), false);
  assert.equal("after_expiration" in (plain ?? {}), false);

  const keys: string[] = [];
  const params: Record<string, unknown>[] = [];
  const refusing = {
    checkout: {
      sessions: {
        async create(
          given: Record<string, unknown>,
          options: { idempotencyKey: string },
        ) {
          params.push(given);
          keys.push(options.idempotencyKey);
          if ("consent_collection" in given)
            throw new Stripe.errors.StripeInvalidRequestError({
              type: "invalid_request_error",
              message:
                "consent_collection.promotions is only available to US merchants.",
              param: "consent_collection[promotions]",
            });
          return { id: "cs_test_2", client_secret: "cs_test_2_secret" };
        },
      },
    },
  } as unknown as Stripe;
  const outside = createStripeStoreCheckout(refusing);
  const opened = await outside.createSession({
    ...session(null),
    promotionsConsent: true,
  });
  assert.equal(opened.id, "cs_test_2");
  // Asked once, then again without the box under its own key.
  assert.deepEqual(keys, [
    "store-order-order_1",
    "store-order-order_1-no-consent",
  ]);
  assert.equal("consent_collection" in (params[1] ?? {}), false);
  assert.equal("after_expiration" in (params[1] ?? {}), false);
  // The next session isn't asked for it at all.
  await outside.createSession({
    ...session(null),
    orderId: "order_2",
    promotionsConsent: true,
  });
  assert.deepEqual(keys.slice(2), ["store-order-order_2"]);
  // Any other refusal is Stripe's to report.
  const broken = createStripeStoreCheckout({
    checkout: {
      sessions: {
        async create() {
          throw new Stripe.errors.StripeInvalidRequestError({
            type: "invalid_request_error",
            message: "No such price",
            param: "line_items[0][price]",
          });
        },
      },
    },
  } as unknown as Stripe);
  await assert.rejects(
    broken.createSession({ ...session(null), promotionsConsent: true }),
    /No such price/,
  );
});
