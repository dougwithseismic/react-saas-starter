import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Environment } from "../../src/config/env.js";
import { createMorStoreCheckoutGateway } from "../../src/modules/billing/providers/mor-store-gateway.js";
import { createPaddleAdapter } from "../../src/modules/billing/providers/paddle.js";
import { applyHostedDiscount } from "../../src/modules/store/checkout.js";
import { checkoutOn } from "../../src/modules/store/service.js";

describe("PRD 181: Provider-agnostic Store Checkout (zero Stripe keys)", () => {
  it("checkoutOn enables the store for Paddle, Lemon Squeezy, and Whop without STRIPE_PUBLISHABLE_KEY", () => {
    const fakeGateway = {
      createSession: async () => ({ id: "1", clientSecret: "" }),
    };

    assert.equal(
      checkoutOn(
        { storeGateway: fakeGateway },
        { PAYMENT_PROVIDER: "paddle", STRIPE_PUBLISHABLE_KEY: undefined },
      ),
      true,
    );
    assert.equal(
      checkoutOn(
        { storeGateway: fakeGateway },
        { PAYMENT_PROVIDER: "lemonsqueezy", STRIPE_PUBLISHABLE_KEY: undefined },
      ),
      true,
    );
    assert.equal(
      checkoutOn(
        { storeGateway: fakeGateway },
        { PAYMENT_PROVIDER: "whop", STRIPE_PUBLISHABLE_KEY: undefined },
      ),
      true,
    );
    // Standard Stripe still requires STRIPE_PUBLISHABLE_KEY for embedded checkout
    assert.equal(
      checkoutOn(
        { storeGateway: fakeGateway },
        { PAYMENT_PROVIDER: "stripe", STRIPE_PUBLISHABLE_KEY: undefined },
      ),
      false,
    );
    assert.equal(
      checkoutOn(
        { storeGateway: fakeGateway },
        { PAYMENT_PROVIDER: "stripe", STRIPE_PUBLISHABLE_KEY: "pk_test_123" },
      ),
      true,
    );
  });

  it("applyHostedDiscount applies percent-off and fixed amount-off discounts cleanly to store cart lines", () => {
    const lines = [
      { name: "Guide", unitAmount: 2000, quantity: 2 },
      { name: "Template", unitAmount: 1000, quantity: 1 },
    ];

    const twentyOff = applyHostedDiscount(lines, {
      percentOff: 20,
      amountOff: null,
    });
    assert.deepEqual(
      twentyOff.map((l) => l.unitAmount),
      [1600, 800],
    );

    const tenPoundsOff = applyHostedDiscount(lines, {
      percentOff: null,
      amountOff: 1000,
    });
    // 1000 minor taken off first line (total 4000 -> 3000 / 2 = 1500 each), second untouched
    assert.deepEqual(
      tenPoundsOff.map((l) => l.unitAmount),
      [1500, 1000],
    );

    const hugeDiscount = applyHostedDiscount(lines, {
      percentOff: null,
      amountOff: 999_999,
    });
    assert.deepEqual(
      hugeDiscount.map((l) => l.unitAmount),
      [0, 0],
    );
  });

  it("createMorStoreCheckoutGateway creates hosted Paddle store sessions and server-side discount ids with zero Stripe keys", async () => {
    let capturedBody: unknown = null;
    const fetchImpl: typeof fetch = async (_url, init) => {
      capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
      return new Response(
        JSON.stringify({
          data: {
            id: "txn_store_77",
            checkout: { url: "https://checkout.paddle.com/txn_store_77" },
          },
        }),
        { status: 200 },
      );
    };

    const adapter = createPaddleAdapter(
      {
        PAYMENT_PROVIDER: "paddle",
        PADDLE_ENV: "sandbox",
        PADDLE_API_KEY: "pdl_key_test",
        PADDLE_WEBHOOK_SECRET: "pdl_whsec_test",
        PADDLE_PRICE_PRO: "pri_pro",
      } as unknown as Environment,
      { fetchImpl },
    );

    const storeGw = createMorStoreCheckoutGateway(adapter);
    const discount = await storeGw.createDiscount({
      discountId: "disc_1",
      code: "LAUNCH20",
      percentOff: 20,
      amountOff: null,
      currency: "GBP",
      maxRedemptions: 100,
    });
    assert.equal(discount.couponId, "paddle:discount:disc_1");

    const session = await storeGw.createSession({
      orderId: "ord_shop_77",
      orderNumber: 77,
      currency: "GBP",
      lines: [
        {
          name: "Starter Field Guide",
          description: "Digital edition",
          image: null,
          unitAmount: 1600,
          quantity: 1,
        },
      ],
      email: "buyer@example.com",
      returnUrl: "https://starter.withseismic.com/checkout/complete",
      expiresAt: new Date(Date.now() + 1_800_000),
      shipping: null,
      automaticTax: false,
      pricesIncludeTax: true,
      coupon: discount.couponId,
      phone: false,
      branding: {
        displayName: "WithSeismic Shop",
        buttonColor: "#141b33",
        backgroundColor: "#ffffff",
        borderStyle: "rounded",
        fontFamily: "inter",
      },
    });

    assert.equal(session.id, "paddle:ord_ord_shop_77");
    assert.equal(
      session.checkoutUrl,
      "https://checkout.paddle.com/txn_store_77",
    );
    assert.equal(
      (capturedBody as { custom_data?: { storeOrderId?: string } })?.custom_data
        ?.storeOrderId,
      "ord_shop_77",
    );
    assert.equal(await storeGw.expireSession(session.id), "expired");
  });
});
