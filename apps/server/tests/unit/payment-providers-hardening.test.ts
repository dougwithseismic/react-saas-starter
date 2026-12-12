import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import {
  checkManagedPaymentsEligibility,
  productTaxCategoryInfo,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../src/config/env.js";
import { activePlanPrices } from "../../src/modules/billing/config.js";
import {
  createLemonSqueezyAdapter,
  signLemonSqueezyWebhook,
} from "../../src/modules/billing/providers/lemonsqueezy.js";
import { createMorStoreCheckoutGateway } from "../../src/modules/billing/providers/mor-store-gateway.js";
import {
  createPaddleAdapter,
  signPaddleWebhook,
} from "../../src/modules/billing/providers/paddle.js";
import { isStripeManagedPaymentsEnabled } from "../../src/modules/billing/providers/stripe-managed.js";
import {
  createWhopAdapter,
  signWhopWebhook,
} from "../../src/modules/billing/providers/whop.js";
import { applyHostedDiscount } from "../../src/modules/store/checkout.js";

const FIXED_NOW = new Date("2026-06-15T12:00:00.000Z");
const FIXED_NOW_SEC = Math.floor(FIXED_NOW.getTime() / 1000);

describe("Payment providers production hardening regressions", () => {
  it("Lemon Squeezy generates distinct externalEventIds when meta.webhook_id is static across deliveries", async () => {
    const secret = "ls_secret_hardening";
    const adapter = createLemonSqueezyAdapter(
      {
        LEMONSQUEEZY_API_KEY: "ls_key",
        LEMONSQUEEZY_STORE_ID: "store_1",
        LEMONSQUEEZY_WEBHOOK_SECRET: secret,
        LEMONSQUEEZY_VARIANT_PRO: "1001",
        LEMONSQUEEZY_VARIANT_PRO_YEARLY: "1002",
        LEMONSQUEEZY_VARIANT_TEAM: "2001",
      },
      { now: () => FIXED_NOW },
    );

    const body1 = JSON.stringify({
      meta: {
        event_name: "subscription_created",
        webhook_id: "static-endpoint-uuid",
        custom_data: { organization_id: "org_1" },
      },
      data: {
        id: "sub_1",
        attributes: {
          customer_id: 1,
          variant_id: 1001,
          status: "active",
          renews_at: "2026-07-15T12:00:00.000Z",
          updated_at: "2026-06-15T12:00:00.000Z",
        },
      },
    });
    const body2 = JSON.stringify({
      meta: {
        event_name: "subscription_updated",
        webhook_id: "static-endpoint-uuid",
        custom_data: {
          organization_id: "org_1",
          plan: "pro",
          interval: "month",
        },
      },
      data: {
        id: "sub_1",
        attributes: {
          customer_id: 1,
          // Upgraded to Team in portal — must beat stale custom_data.plan="pro"
          variant_id: 2001,
          status: "active",
          renews_at: "2026-07-15T12:00:00.000Z",
          updated_at: "2026-06-16T12:00:00.000Z",
        },
      },
    });

    const r1 = await adapter.verifyAndNormalizeWebhook(
      body1,
      new Headers({ "X-Signature": signLemonSqueezyWebhook(body1, secret) }),
    );
    const r1Retry = await adapter.verifyAndNormalizeWebhook(
      body1,
      new Headers({ "X-Signature": signLemonSqueezyWebhook(body1, secret) }),
    );
    const r2 = await adapter.verifyAndNormalizeWebhook(
      body2,
      new Headers({ "X-Signature": signLemonSqueezyWebhook(body2, secret) }),
    );

    assert.equal(r1.ok, true);
    assert.equal(r1Retry.ok, true);
    assert.equal(r2.ok, true);
    if (r1.ok && r1Retry.ok && r2.ok) {
      assert.equal(r1.event?.externalEventId, r1Retry.event?.externalEventId);
      assert.notEqual(r1.event?.externalEventId, r2.event?.externalEventId);
      assert.equal(r2.event?.plan, "team");
      assert.equal(r2.event?.interval, "month");
    }
  });

  it("Lemon Squeezy refuses one-time checkout without LEMONSQUEEZY_ONETIME_VARIANT_ID and ignores unpaid/subscription order_created & test_mode in production", async () => {
    const secret = "ls_secret_hardening";
    const adapter = createLemonSqueezyAdapter(
      {
        NODE_ENV: "production",
        LEMONSQUEEZY_API_KEY: "ls_key",
        LEMONSQUEEZY_STORE_ID: "store_1",
        LEMONSQUEEZY_WEBHOOK_SECRET: secret,
        LEMONSQUEEZY_VARIANT_PRO: "1001",
      },
      { now: () => FIXED_NOW },
    );

    assert.ok(adapter.createOneTimeCheckout);
    await assert.rejects(
      () =>
        adapter.createOneTimeCheckout?.({
          title: "Credits pack",
          amountMinor: 2000,
          currency: "GBP",
          successUrl: "https://example.com/ok",
          cancelUrl: "https://example.com/cancel",
          metadata: { kind: "credit_topup", packId: "pack_1" },
        }) ?? Promise.resolve(),
      (err: unknown) => err instanceof HTTPException && err.status === 503,
    );

    // test_mode rejected in production
    const testModeBody = JSON.stringify({
      meta: {
        event_name: "order_created",
        test_mode: true,
        custom_data: { storeOrderId: "ord_1" },
      },
      data: {
        id: "ord_ls_1",
        attributes: { status: "paid", total: 2000, currency: "GBP" },
      },
    });
    const testModeRes = await adapter.verifyAndNormalizeWebhook(
      testModeBody,
      new Headers({
        "X-Signature": signLemonSqueezyWebhook(testModeBody, secret),
      }),
    );
    assert.equal(testModeRes.ok, true);
    if (testModeRes.ok) assert.equal(testModeRes.event, null);

    // Unpaid order_created ignored
    const unpaidBody = JSON.stringify({
      meta: {
        event_name: "order_created",
        test_mode: false,
        custom_data: { storeOrderId: "ord_2" },
      },
      data: {
        id: "ord_ls_2",
        attributes: { status: "pending", total: 2000, currency: "GBP" },
      },
    });
    const unpaidRes = await adapter.verifyAndNormalizeWebhook(
      unpaidBody,
      new Headers({
        "X-Signature": signLemonSqueezyWebhook(unpaidBody, secret),
      }),
    );
    assert.equal(unpaidRes.ok, true);
    if (unpaidRes.ok) assert.equal(unpaidRes.event, null);

    // Subscription initial order_created ignored (handled by subscription_payment_success)
    const subOrderBody = JSON.stringify({
      meta: {
        event_name: "order_created",
        test_mode: false,
        custom_data: { organization_id: "org_1" },
      },
      data: {
        id: "ord_ls_3",
        attributes: {
          status: "paid",
          total: 2900,
          currency: "GBP",
          first_order_item: { variant_id: 1001 },
        },
      },
    });
    const subOrderRes = await adapter.verifyAndNormalizeWebhook(
      subOrderBody,
      new Headers({
        "X-Signature": signLemonSqueezyWebhook(subOrderBody, secret),
      }),
    );
    assert.equal(subOrderRes.ok, true);
    if (subOrderRes.ok) assert.equal(subOrderRes.event, null);
  });

  it("Paddle ignores transaction.paid & non-approved adjustments, preserves add-on items on updateSeats, guards empty listInvoices, and prioritizes price_id", async () => {
    const secret = "pdl_whsec_hardening";
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const adapter = createPaddleAdapter(
      {
        PADDLE_API_KEY: "pdl_key",
        PADDLE_WEBHOOK_SECRET: secret,
        PADDLE_PRICE_PRO: "pri_pro_m",
        PADDLE_PRICE_PRO_YEARLY: "pri_pro_y",
        PADDLE_PRICE_TEAM: "pri_team_m",
      },
      {
        now: () => FIXED_NOW,
        fetchImpl: async (input, init) => {
          const url = String(input);
          const body = init?.body ? JSON.parse(String(init.body)) : undefined;
          calls.push({ url, method: init?.method, body });
          if (
            url.endsWith("/subscriptions/sub_multi") &&
            init?.method === "GET"
          ) {
            return new Response(
              JSON.stringify({
                data: {
                  id: "sub_multi",
                  items: [
                    {
                      status: "active",
                      price: { id: "pri_addon_1" },
                      quantity: 2,
                    },
                    {
                      status: "active",
                      price: { id: "pri_team_m" },
                      quantity: 3,
                    },
                    {
                      status: "inactive",
                      price: { id: "pri_old" },
                      quantity: 1,
                    },
                  ],
                },
              }),
              { status: 200 },
            );
          }
          if (
            url.endsWith("/subscriptions/sub_multi") &&
            init?.method === "PATCH"
          ) {
            return new Response(JSON.stringify({ data: { id: "sub_multi" } }), {
              status: 200,
            });
          }
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "txn_billed",
                  status: "billed",
                  currency_code: "GBP",
                  details: { totals: { total: "2500" } },
                  checkout: { url: "https://pay.paddle.io/billed" },
                  created_at: "2026-06-15T12:00:00Z",
                },
              ],
            }),
            { status: 200 },
          );
        },
      },
    );

    // transaction.paid is ignored (avoids duplicate fulfillment with transaction.completed)
    const txPaidBody = JSON.stringify({
      event_id: "evt_paid_1",
      event_type: "transaction.paid",
      occurred_at: FIXED_NOW.toISOString(),
      data: { id: "txn_1", details: { totals: { total: "1000" } } },
    });
    const txPaidRes = await adapter.verifyAndNormalizeWebhook(
      txPaidBody,
      new Headers({
        "Paddle-Signature": signPaddleWebhook(
          txPaidBody,
          secret,
          FIXED_NOW_SEC,
        ),
      }),
    );
    assert.equal(txPaidRes.ok, true);
    if (txPaidRes.ok) assert.equal(txPaidRes.event, null);

    // pending_approval adjustment is ignored; approved partial adjustment sets fullyRefunded=false
    const pendingAdj = JSON.stringify({
      event_id: "evt_adj_p",
      event_type: "adjustment.created",
      occurred_at: FIXED_NOW.toISOString(),
      data: {
        id: "adj_9",
        action: "refund",
        status: "pending_approval",
        type: "partial",
        transaction_id: "txn_1",
      },
    });
    const pendingRes = await adapter.verifyAndNormalizeWebhook(
      pendingAdj,
      new Headers({
        "Paddle-Signature": signPaddleWebhook(
          pendingAdj,
          secret,
          FIXED_NOW_SEC,
        ),
      }),
    );
    assert.equal(pendingRes.ok, true);
    if (pendingRes.ok) assert.equal(pendingRes.event, null);

    const approvedAdj = JSON.stringify({
      event_id: "evt_adj_a",
      event_type: "adjustment.updated",
      occurred_at: FIXED_NOW.toISOString(),
      data: {
        id: "adj_9",
        action: "refund",
        status: "approved",
        type: "partial",
        transaction_id: "txn_1",
        totals: { total: "-500", currency_code: "EUR" },
      },
    });
    const approvedRes = await adapter.verifyAndNormalizeWebhook(
      approvedAdj,
      new Headers({
        "Paddle-Signature": signPaddleWebhook(
          approvedAdj,
          secret,
          FIXED_NOW_SEC,
        ),
      }),
    );
    assert.equal(approvedRes.ok, true);
    if (approvedRes.ok) {
      assert.equal(approvedRes.event?.externalEventId, "adjustment:adj_9");
      assert.equal(approvedRes.event?.fullyRefunded, false);
      assert.equal(approvedRes.event?.currency, "eur");
      assert.equal(approvedRes.event?.amountMinor, 500);
    }

    // updateSeats preserves add-on items and resizes only the plan item
    await adapter.updateSeats?.({
      providerSubscriptionId: "paddle:sub_multi",
      quantity: 7,
    });
    const patchCall = calls.find((c) => c.method === "PATCH");
    assert.deepEqual((patchCall?.body as { items: unknown })?.items, [
      { price_id: "pri_addon_1", quantity: 2 },
      { price_id: "pri_team_m", quantity: 7 },
    ]);

    // Empty customerId never calls Paddle API (no cross-tenant leak)
    const emptyInvoices = await adapter.listInvoices?.({
      providerCustomerId: "paddle:",
    });
    assert.deepEqual(emptyInvoices, []);

    // "billed" transaction is open (amountPaid=0), not paid
    const billedInvoices = await adapter.listInvoices?.({
      providerCustomerId: "paddle:ctm_1",
    });
    assert.equal(billedInvoices?.[0]?.status, "open");
    assert.equal(billedInvoices?.[0]?.amountPaid, 0);
  });

  it("Whop handles zero-decimal JPY amounts, nests company_id in plan, sends resumes_at ISO, rejects bare-hex replay, and maps refund.created", async () => {
    const secret = "whop_secret_hardening";
    const calls: Array<{ url: string; body?: unknown }> = [];
    const adapter = createWhopAdapter(
      {
        WHOP_API_KEY: "whop_key",
        WHOP_COMPANY_ID: "biz_999",
        WHOP_WEBHOOK_SECRET: secret,
        WHOP_PLAN_PRO: "plan_pro_m",
        WHOP_PLAN_PRO_YEARLY: "plan_pro_y",
        WHOP_PLAN_TEAM: "plan_team_m",
        WHOP_PLAN_TEAM_YEARLY: undefined,
      },
      {
        now: () => FIXED_NOW,
        fetchImpl: async (input, init) => {
          const url = String(input);
          const body = init?.body ? JSON.parse(String(init.body)) : undefined;
          calls.push({ url, body });
          if (url.includes("/checkout_configurations")) {
            return new Response(
              JSON.stringify({
                id: "ch_jpy",
                purchase_url: "https://whop.com/checkout/ch_jpy",
              }),
              { status: 200 },
            );
          }
          if (url.includes("/refund")) {
            return new Response(
              JSON.stringify({
                id: "ref_jpy",
                status: "refunded",
                amount: 1500,
                currency: "jpy",
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
    );

    // Zero-decimal JPY checkout sends 1500 (NOT 15) and nests company_id inside plan
    await adapter.createOneTimeCheckout?.({
      title: "Japanese Guide",
      amountMinor: 1500,
      currency: "JPY",
      successUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/cancel",
      metadata: { kind: "store_order", storeOrderId: "ord_jpy" },
    });
    const checkoutReq = calls[0]?.body as {
      plan: { company_id: string; initial_price: number };
    };
    assert.equal(checkoutReq.plan.company_id, "biz_999");
    assert.equal(checkoutReq.plan.initial_price, 1500);

    // Zero-decimal JPY partial refund sends 500 (NOT 5)
    await adapter.refundPayment?.({
      providerPaymentId: "whop:pay_jpy",
      amountMinor: 500,
      currency: "JPY",
      idempotencyKey: "idem-jpy-1",
    });
    assert.deepEqual(calls[1]?.body, { partial_amount: 500 });

    // Pause sends resumes_at as ISO 8601 string
    const resumesAt = new Date("2026-07-15T12:00:00.000Z");
    await adapter.pauseSubscription?.({
      providerSubscriptionId: "whop:mem_1",
      resumesAt,
    });
    assert.deepEqual(calls[2]?.body, {
      void_payments: true,
      resumes_at: "2026-07-15T12:00:00.000Z",
    });

    // refund.created webhook maps to payment.refunded with partial detection
    const refundBody = JSON.stringify({
      id: "evt_ref_1",
      action: "refund.created",
      data: {
        id: "ref_1",
        payment_id: "pay_1",
        status: "partially_refunded",
        refunded_amount: 5,
        final_amount: 20,
        currency: "gbp",
        metadata: { storeOrderId: "ord_1" },
      },
    });
    const refundRes = await adapter.verifyAndNormalizeWebhook(
      refundBody,
      new Headers(
        signWhopWebhook(refundBody, secret, { timestampSec: FIXED_NOW_SEC }),
      ),
    );
    assert.equal(refundRes.ok, true);
    if (refundRes.ok) {
      assert.equal(refundRes.event?.type, "payment.refunded");
      assert.equal(refundRes.event?.fullyRefunded, false);
      assert.equal(refundRes.event?.amountMinor, 500);
    }

    // Bare hex without timestamp is rejected
    const bareHex = createHmac("sha256", secret)
      .update(refundBody)
      .digest("hex");
    const bareRes = await adapter.verifyAndNormalizeWebhook(
      refundBody,
      new Headers({ "x-whop-signature": bareHex }),
    );
    assert.equal(bareRes.ok, false);
  });

  it("Store gateway substitutes {CHECKOUT_SESSION_ID}, includes shipping, rejects instalments/captureLater, and applyHostedDiscount preserves exact penny totals", async () => {
    let capturedInput: Record<string, unknown> | null = null;
    const fakeAdapter = {
      id: "paddle" as const,
      isConfigured: () => true,
      missingEnvVars: () => [],
      soldPlans: () => ({
        sold: ["pro" as const],
        monthly: ["pro" as const],
        yearly: [],
      }),
      createPlanCheckout: async () => ({ url: "https://pay.paddle.io/plan" }),
      createCustomerPortal: async () => ({ url: "https://portal.paddle.io" }),
      verifyAndNormalizeWebhook: async () => ({
        ok: true as const,
        event: null,
      }),
      createOneTimeCheckout: async (input: unknown) => {
        capturedInput = input as Record<string, unknown>;
        return {
          url: "https://pay.paddle.io/store",
          providerSessionId: "txn_99",
        };
      },
    };
    const gw = createMorStoreCheckoutGateway(fakeAdapter);

    // Exact penny allocation: 3 × £10.00 (£30.00) − £5.00 = £25.00 exact (2500p)
    const discounted = applyHostedDiscount(
      [{ name: "Widget", unitAmount: 1000, quantity: 3 }],
      { percentOff: null, amountOff: 500 },
    );
    const total = discounted.reduce((s, l) => s + l.unitAmount * l.quantity, 0);
    assert.equal(total, 2500);

    const session = await gw.createSession({
      orderId: "ord_123",
      orderNumber: 42,
      currency: "GBP",
      lines: [
        {
          name: "T-Shirt",
          description: "M",
          image: null,
          unitAmount: 2000,
          quantity: 1,
        },
      ],
      email: "buyer@example.com",
      returnUrl:
        "https://shop.example.com/checkout/complete?session={CHECKOUT_SESSION_ID}",
      expiresAt: new Date(Date.now() + 1_800_000),
      shipping: {
        countries: ["GB"],
        rates: [{ name: "Standard", amount: 500 }],
      },
      automaticTax: false,
      pricesIncludeTax: true,
      coupon: null,
      discountCode: "SAVE5",
      discountAmount: 500,
      phone: false,
      branding: {
        displayName: "Shop",
        buttonColor: "#000",
        backgroundColor: "#fff",
        borderStyle: "rounded",
        fontFamily: "inter",
      },
    });

    assert.equal(session.id, "paddle:ord_ord_123");
    assert.equal(
      (capturedInput as unknown as { successUrl: string }).successUrl,
      "https://shop.example.com/checkout/complete?session=paddle%3Aord_ord_123",
    );
    assert.equal(
      (capturedInput as unknown as { amountMinor: number }).amountMinor,
      2500,
    );
    assert.equal(
      (capturedInput as unknown as { metadata: Record<string, string> })
        .metadata.storeSessionId,
      "paddle:ord_ord_123",
    );

    // Instalments & captureLater cleanly rejected on hosted MoR
    await assert.rejects(
      () =>
        gw.createSession({
          orderId: "ord_inst",
          orderNumber: 43,
          currency: "GBP",
          lines: [
            {
              name: "Course",
              description: null,
              image: null,
              unitAmount: 1000,
              quantity: 1,
            },
          ],
          email: null,
          returnUrl: "https://shop.example.com/checkout/complete",
          expiresAt: new Date(Date.now() + 1_800_000),
          shipping: null,
          automaticTax: false,
          pricesIncludeTax: true,
          coupon: null,
          instalments: { payments: 3 },
          phone: false,
          branding: {
            displayName: "Shop",
            buttonColor: "#000",
            backgroundColor: "#fff",
            borderStyle: "rounded",
            fontFamily: "inter",
          },
        }),
      (err: unknown) => err instanceof HTTPException && err.status === 409,
    );
  });

  it("Managed Payments eligibility rejects bookings & unknown kinds, respects non-Stripe providers, and uses verified Stripe tax codes", () => {
    assert.equal(
      checkManagedPaymentsEligibility([{ kind: "booking" }]).eligible,
      false,
    );
    assert.equal(
      checkManagedPaymentsEligibility([{ kind: "unknown_kind" }]).eligible,
      false,
    );
    assert.equal(
      checkManagedPaymentsEligibility([{ kind: "course" }, { kind: "digital" }])
        .eligible,
      true,
    );
    assert.equal(
      isStripeManagedPaymentsEnabled({
        PAYMENT_PROVIDER: "paddle",
        STRIPE_MANAGED_PAYMENTS: true,
      }),
      false,
    );
    assert.equal(productTaxCategoryInfo.course.stripeTaxCode, "txcd_20060357");
    assert.equal(
      productTaxCategoryInfo.digital_download.stripeTaxCode,
      "txcd_10000000",
    );
    assert.equal(productTaxCategoryInfo.ebook.stripeTaxCode, "txcd_10302000");

    const paddlePrices = activePlanPrices({
      PAYMENT_PROVIDER: "paddle",
      STRIPE_PRICE_PRO: [],
      STRIPE_PRICE_TEAM: [],
      STRIPE_PRICE_PRO_YEARLY: [],
      STRIPE_PRICE_TEAM_YEARLY: [],
      PADDLE_PRICE_PRO: "pri_pro_m",
      PADDLE_PRICE_PRO_YEARLY: "pri_pro_y",
      PADDLE_PRICE_TEAM: "pri_team_m",
      PADDLE_PRICE_TEAM_YEARLY: "pri_team_y",
    } as unknown as Environment);
    assert.deepEqual(paddlePrices.pro, {
      month: ["pri_pro_m"],
      year: ["pri_pro_y"],
    });
    assert.deepEqual(paddlePrices.team, {
      month: ["pri_team_m"],
      year: ["pri_team_y"],
    });
  });
});
