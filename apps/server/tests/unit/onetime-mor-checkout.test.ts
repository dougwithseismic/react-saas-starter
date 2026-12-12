import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Environment } from "../../src/config/env.js";
import {
  createLemonSqueezyAdapter,
  signLemonSqueezyWebhook,
} from "../../src/modules/billing/providers/lemonsqueezy.js";
import { createMorStoreCheckoutGateway } from "../../src/modules/billing/providers/mor-store-gateway.js";
import {
  createPaddleAdapter,
  signPaddleWebhook,
} from "../../src/modules/billing/providers/paddle.js";
import {
  createWhopAdapter,
  signWhopWebhook,
} from "../../src/modules/billing/providers/whop.js";

function envFor(overrides: Partial<Environment>): Environment {
  return {
    PAYMENT_PROVIDER: "stripe",
    STRIPE_MANAGED_PAYMENTS: false,
    PADDLE_ENV: "sandbox",
    PADDLE_ENVIRONMENT: "sandbox",
    ...overrides,
  } as unknown as Environment;
}

describe("PRD 180: Provider-agnostic one-time checkout, refunds & metadata webhooks", () => {
  it("Paddle creates one-time checkouts, refunds payments, and preserves custom_data metadata on webhooks", async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.endsWith("/transactions")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "txn_one_1",
              checkout: { url: "https://checkout.paddle.com/txn_one_1" },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/transactions/txn_one_1")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "txn_one_1",
              details: {
                line_items: [{ id: "txnitm_1", totals: { total: "4000" } }],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/adjustments")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "adj_1",
              status: "approved",
              totals: { total: "4000" },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const secret = "pdl_whsec_test_123456";
    const adapter = createPaddleAdapter(
      envFor({
        PAYMENT_PROVIDER: "paddle",
        PADDLE_API_KEY: "pdl_api_key_123",
        PADDLE_WEBHOOK_SECRET: secret,
        PADDLE_PRICE_PRO: "pri_pro",
      }),
      { fetchImpl },
    );

    const checkout = await adapter.createOneTimeCheckout?.({
      title: "2,500 credits top-up",
      amountMinor: 4000,
      currency: "GBP",
      customerEmail: "founder@example.com",
      successUrl: "https://starter.withseismic.com/organisation/billing",
      cancelUrl: "https://starter.withseismic.com/organisation/billing",
      metadata: {
        kind: "credit_topup",
        organizationId: "org_1",
        packId: "pack_2500",
        credits: "2500",
      },
    });
    assert.equal(checkout?.url, "https://checkout.paddle.com/txn_one_1");
    assert.equal(checkout?.providerSessionId, "txn_one_1");

    const refund = await adapter.refundPayment?.({
      providerPaymentId: "paddle:txn_one_1",
      amountMinor: 4000,
      reason: "requested_by_customer",
    });
    assert.equal(refund?.id, "adj_1");
    assert.equal(refund?.amount, 4000);

    // Webhook preserves credit_topup / giftId / storeOrderId metadata
    const payload = JSON.stringify({
      event_id: "evt_pad_topup_1",
      event_type: "transaction.completed",
      occurred_at: "2026-12-12T12:00:00Z",
      data: {
        id: "txn_one_1",
        currency_code: "GBP",
        custom_data: {
          kind: "credit_topup",
          organizationId: "org_1",
          packId: "pack_2500",
          credits: "2500",
        },
        details: { totals: { total: "4000", currency_code: "GBP" } },
      },
    });
    const sig = signPaddleWebhook(payload, secret);
    const verified = await adapter.verifyAndNormalizeWebhook(
      payload,
      new Headers({ "Paddle-Signature": sig }),
    );
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.event?.type, "payment.succeeded");
      assert.equal(verified.event?.creditPackId, "pack_2500");
      assert.equal(verified.event?.metadata?.kind, "credit_topup");
      assert.equal(verified.event?.metadata?.credits, "2500");
    }
  });

  it("Lemon Squeezy creates one-time checkouts, refunds orders, and preserves metadata on webhooks", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/checkouts")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "chk_ls_1",
              attributes: { url: "https://store.lemonsqueezy.com/checkout/1" },
            },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith("/orders/ord_55/refund")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "ord_55",
              attributes: { status: "refunded", refunded_amount: 1500 },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const secret = "ls_whsec_test_999";
    const adapter = createLemonSqueezyAdapter(
      envFor({
        PAYMENT_PROVIDER: "lemonsqueezy",
        LEMONSQUEEZY_API_KEY: "ls_key_123456",
        LEMONSQUEEZY_STORE_ID: "store_1",
        LEMONSQUEEZY_WEBHOOK_SECRET: secret,
        LEMONSQUEEZY_ONETIME_VARIANT_ID: "var_onetime",
      }),
      { fetchImpl },
    );

    const checkout = await adapter.createOneTimeCheckout?.({
      title: "Gift: 3 months of Pro",
      amountMinor: 4500,
      currency: "GBP",
      customerEmail: "giver@example.com",
      successUrl: "https://starter.withseismic.com/gifts?gift=g1",
      cancelUrl: "https://starter.withseismic.com/gift",
      metadata: { kind: "gift", giftId: "g1" },
    });
    assert.equal(checkout?.url, "https://store.lemonsqueezy.com/checkout/1");

    const refund = await adapter.refundPayment?.({
      providerPaymentId: "lemonsqueezy:ord_55",
      amountMinor: 1500,
    });
    assert.equal(refund?.status, "refunded");
    assert.equal(refund?.amount, 1500);

    const payload = JSON.stringify({
      meta: {
        event_name: "order_created",
        webhook_id: "wh_ls_gift_1",
        custom_data: { kind: "gift", giftId: "g1", email: "giver@example.com" },
      },
      data: {
        id: "ord_55",
        attributes: {
          order_id: 55,
          total: 4500,
          currency: "GBP",
          created_at: "2026-12-12T12:00:00Z",
        },
      },
    });
    const sig = signLemonSqueezyWebhook(payload, secret);
    const verified = await adapter.verifyAndNormalizeWebhook(
      payload,
      new Headers({ "X-Signature": sig }),
    );
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.event?.type, "payment.succeeded");
      assert.equal(verified.event?.metadata?.giftId, "g1");
    }
  });

  it("Whop creates one-time checkouts, refunds payments, and adapts cleanly into StoreCheckoutGateway", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/checkout_configurations")) {
        return new Response(
          JSON.stringify({
            id: "chk_whop_9",
            purchase_url: "https://whop.com/checkout/chk_whop_9",
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/payments/pay_9/refund")) {
        return new Response(
          JSON.stringify({ id: "ref_9", status: "refunded" }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const secret = "whsec_whop_test_abc";
    const adapter = createWhopAdapter(
      envFor({
        PAYMENT_PROVIDER: "whop",
        WHOP_API_KEY: "whop_key_123456",
        WHOP_COMPANY_ID: "biz_1",
        WHOP_WEBHOOK_SECRET: secret,
        WHOP_PLAN_PRO: "plan_pro",
      }),
      { fetchImpl },
    );

    const storeGw = createMorStoreCheckoutGateway(adapter);
    const session = await storeGw.createSession({
      orderId: "ord_booking_1",
      orderNumber: 104,
      currency: "GBP",
      lines: [
        {
          name: "1:1 Strategy Call",
          description: "45 min session",
          image: null,
          unitAmount: 9500,
          quantity: 1,
        },
      ],
      email: "client@example.com",
      returnUrl: "https://starter.withseismic.com/book/confirm",
      expiresAt: new Date(Date.now() + 1_800_000),
      shipping: null,
      automaticTax: false,
      pricesIncludeTax: true,
      coupon: null,
      phone: false,
      branding: {
        displayName: "WithSeismic",
        buttonColor: "#141b33",
        backgroundColor: "#ffffff",
        borderStyle: "rounded",
        fontFamily: "inter",
      },
    });
    assert.equal(session.id, "whop:ord_ord_booking_1");
    assert.equal(session.checkoutUrl, "https://whop.com/checkout/chk_whop_9");
    assert.equal(session.clientSecret, "");

    const refund = await storeGw.refund({
      paymentIntentId: "whop:pay_9",
      amount: 9500,
      orderId: "ord_booking_1",
      reason: "requested_by_customer",
      idempotencyKey: "ref-key-1",
    });
    assert.equal(refund.id, "ref_9");
    assert.equal(refund.amount, 9500);

    const payload = JSON.stringify({
      id: "evt_whop_book_1",
      action: "payment.succeeded",
      data: {
        id: "pay_9",
        final_amount: 95,
        currency: "gbp",
        metadata: {
          kind: "store_order",
          storeOrderId: "ord_booking_1",
          storeOrderNumber: "104",
        },
      },
    });
    const headers = signWhopWebhook(payload, secret);
    const verified = await adapter.verifyAndNormalizeWebhook(
      payload,
      new Headers(headers),
    );
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.event?.type, "payment.succeeded");
      assert.equal(verified.event?.amountMinor, 9500);
      assert.equal(verified.event?.metadata?.storeOrderId, "ord_booking_1");
    }
  });
});
