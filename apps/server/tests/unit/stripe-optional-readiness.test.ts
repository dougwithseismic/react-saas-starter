import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Environment } from "../../src/config/env.js";
import {
  activePaymentProvider,
  hasAnyActivePaymentSetting,
  isBillingConfigured,
  missingActivePaymentSettings,
  missingStoreCheckoutSettings,
} from "../../src/modules/billing/config.js";
import { createLemonSqueezyAdapter } from "../../src/modules/billing/providers/lemonsqueezy.js";
import { createPaddleAdapter } from "../../src/modules/billing/providers/paddle.js";
import { createWhopAdapter } from "../../src/modules/billing/providers/whop.js";

function baseEnv(overrides: Partial<Environment> = {}): Environment {
  return {
    PAYMENT_PROVIDER: "stripe",
    STRIPE_MANAGED_PAYMENTS: false,
    STRIPE_SECRET_KEY: undefined,
    STRIPE_WEBHOOK_SECRET: undefined,
    STRIPE_PUBLISHABLE_KEY: undefined,
    STRIPE_PRICE_PRO: [],
    STRIPE_PRICE_TEAM: [],
    STRIPE_PRICE_PRO_YEARLY: [],
    STRIPE_PRICE_TEAM_YEARLY: [],
    PADDLE_ENV: "sandbox",
    PADDLE_API_KEY: undefined,
    PADDLE_WEBHOOK_SECRET: undefined,
    PADDLE_PRICE_PRO: undefined,
    PADDLE_PRICE_PRO_YEARLY: undefined,
    PADDLE_PRICE_TEAM: undefined,
    PADDLE_PRICE_TEAM_YEARLY: undefined,
    LEMONSQUEEZY_API_KEY: undefined,
    LEMONSQUEEZY_STORE_ID: undefined,
    LEMONSQUEEZY_WEBHOOK_SECRET: undefined,
    LEMONSQUEEZY_VARIANT_PRO: undefined,
    LEMONSQUEEZY_VARIANT_PRO_YEARLY: undefined,
    LEMONSQUEEZY_VARIANT_TEAM: undefined,
    LEMONSQUEEZY_VARIANT_TEAM_YEARLY: undefined,
    WHOP_API_KEY: undefined,
    WHOP_COMPANY_ID: undefined,
    WHOP_WEBHOOK_SECRET: undefined,
    WHOP_PLAN_PRO: undefined,
    WHOP_PLAN_PRO_YEARLY: undefined,
    WHOP_PLAN_TEAM: undefined,
    WHOP_PLAN_TEAM_YEARLY: undefined,
    ...overrides,
  } as unknown as Environment;
}

describe("PRD 179: Zero-Stripe readiness & subscription parity", () => {
  it("reports Paddle, Lemon Squeezy, and Whop as configured with ZERO Stripe keys", () => {
    const paddleEnv = baseEnv({
      PAYMENT_PROVIDER: "paddle",
      PADDLE_API_KEY: "pdl_test_123",
      PADDLE_WEBHOOK_SECRET: "pdl_whsec_123",
      PADDLE_PRICE_PRO: "pri_pro",
    });
    assert.equal(activePaymentProvider(paddleEnv), "paddle");
    assert.deepEqual(missingActivePaymentSettings(paddleEnv), []);
    assert.equal(isBillingConfigured(paddleEnv), true);
    assert.equal(hasAnyActivePaymentSetting(paddleEnv), true);
    assert.deepEqual(missingStoreCheckoutSettings(paddleEnv), []);

    const lsEnv = baseEnv({
      PAYMENT_PROVIDER: "lemonsqueezy",
      LEMONSQUEEZY_API_KEY: "ls_key",
      LEMONSQUEEZY_STORE_ID: "store_1",
      LEMONSQUEEZY_WEBHOOK_SECRET: "ls_secret",
      LEMONSQUEEZY_VARIANT_PRO: "var_pro",
      LEMONSQUEEZY_ONETIME_VARIANT_ID: "var_onetime",
    });
    assert.equal(activePaymentProvider(lsEnv), "lemonsqueezy");
    assert.deepEqual(missingActivePaymentSettings(lsEnv), []);
    assert.equal(isBillingConfigured(lsEnv), true);
    assert.deepEqual(missingStoreCheckoutSettings(lsEnv), []);
    assert.deepEqual(
      missingStoreCheckoutSettings({
        ...lsEnv,
        LEMONSQUEEZY_ONETIME_VARIANT_ID: undefined,
      }),
      ["LEMONSQUEEZY_ONETIME_VARIANT_ID"],
    );

    const whopEnv = baseEnv({
      PAYMENT_PROVIDER: "whop",
      WHOP_API_KEY: "whop_key",
      WHOP_COMPANY_ID: "biz_123",
      WHOP_WEBHOOK_SECRET: "whsec_test",
      WHOP_PLAN_PRO: "plan_pro",
    });
    assert.equal(activePaymentProvider(whopEnv), "whop");
    assert.deepEqual(missingActivePaymentSettings(whopEnv), []);
    assert.equal(isBillingConfigured(whopEnv), true);
    assert.deepEqual(missingStoreCheckoutSettings(whopEnv), []);
  });

  it("Paddle adapter lists invoices, pauses subscriptions, updates seats, and switches to yearly", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });

      if (url.includes("/transactions?customer_id=")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "txn_1",
                invoice_number: "INV-001",
                status: "completed",
                currency_code: "GBP",
                created_at: "2026-12-01T10:00:00Z",
                details: { totals: { total: "1500", currency_code: "GBP" } },
                checkout: { url: "https://checkout.paddle.com/txn_1" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (method === "GET" && url.includes("/subscriptions/sub_1")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "sub_1",
              items: [{ price: { id: "pri_team_mo" }, quantity: 3 }],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: { id: "sub_1" } }), {
        status: 200,
      });
    };

    const adapter = createPaddleAdapter(
      baseEnv({
        PAYMENT_PROVIDER: "paddle",
        PADDLE_API_KEY: "pdl_key",
        PADDLE_WEBHOOK_SECRET: "pdl_whsec",
        PADDLE_PRICE_PRO: "pri_pro_mo",
        PADDLE_PRICE_PRO_YEARLY: "pri_pro_yr",
        PADDLE_PRICE_TEAM: "pri_team_mo",
      }),
      { fetchImpl },
    );

    const invoices = await adapter.listInvoices?.({
      providerCustomerId: "paddle:ctm_1",
    });
    assert.equal(invoices?.length, 1);
    assert.equal(invoices?.[0]?.total, 1500);
    assert.equal(invoices?.[0]?.status, "paid");

    const resumesAt = new Date("2027-01-12T00:00:00Z");
    await adapter.pauseSubscription?.({
      providerSubscriptionId: "paddle:sub_1",
      resumesAt,
    });
    await adapter.updateSeats?.({
      providerSubscriptionId: "paddle:sub_1",
      quantity: 5,
    });
    await adapter.switchInterval?.({
      providerSubscriptionId: "paddle:sub_1",
      plan: "pro",
      interval: "year",
    });

    assert.ok(
      calls.some(
        (c) =>
          c.method === "POST" && c.url.endsWith("/subscriptions/sub_1/pause"),
      ),
    );
    assert.ok(
      calls.some(
        (c) =>
          c.method === "PATCH" &&
          c.url.endsWith("/subscriptions/sub_1") &&
          (c.body as { items?: Array<{ quantity?: number }> })?.items?.[0]
            ?.quantity === 5,
      ),
    );
    assert.ok(
      calls.some(
        (c) =>
          c.method === "PATCH" &&
          c.url.endsWith("/subscriptions/sub_1") &&
          (c.body as { items?: Array<{ price_id?: string }> })?.items?.[0]
            ?.price_id === "pri_pro_yr",
      ),
    );
  });

  it("Lemon Squeezy adapter lists invoices, pauses subscriptions, updates seats, and switches to yearly", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });

      if (url.includes("/subscription-invoices?filter[subscription_id]=42")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "inv_42",
                attributes: {
                  billing_reason: "renewal",
                  status: "paid",
                  total: 1500,
                  currency: "GBP",
                  created_at: "2026-12-01T10:00:00Z",
                  urls: {
                    invoice_url: "https://app.lemonsqueezy.com/inv/42",
                  },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (method === "GET" && url.endsWith("/subscriptions/42")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "42",
              attributes: { first_subscription_item: { id: "99" } },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: { id: "42" } }), {
        status: 200,
      });
    };

    const adapter = createLemonSqueezyAdapter(
      baseEnv({
        PAYMENT_PROVIDER: "lemonsqueezy",
        LEMONSQUEEZY_API_KEY: "ls_key",
        LEMONSQUEEZY_STORE_ID: "store_1",
        LEMONSQUEEZY_WEBHOOK_SECRET: "ls_wh",
        LEMONSQUEEZY_VARIANT_PRO: "101",
        LEMONSQUEEZY_VARIANT_PRO_YEARLY: "202",
      }),
      { fetchImpl },
    );

    const invoices = await adapter.listInvoices?.({
      providerCustomerId: "lemonsqueezy:cust_1",
      providerSubscriptionId: "lemonsqueezy:42",
    });
    assert.equal(invoices?.length, 1);
    assert.equal(invoices?.[0]?.amountPaid, 1500);

    await adapter.pauseSubscription?.({
      providerSubscriptionId: "lemonsqueezy:42",
      resumesAt: new Date("2027-01-12T00:00:00Z"),
    });
    await adapter.updateSeats?.({
      providerSubscriptionId: "lemonsqueezy:42",
      quantity: 4,
    });
    await adapter.switchInterval?.({
      providerSubscriptionId: "lemonsqueezy:42",
      plan: "pro",
      interval: "year",
    });

    assert.ok(
      calls.some(
        (c) => c.method === "PATCH" && c.url.endsWith("/subscription-items/99"),
      ),
    );
    assert.ok(
      calls.some(
        (c) =>
          c.method === "PATCH" &&
          c.url.endsWith("/subscriptions/42") &&
          (c.body as { data?: { attributes?: { variant_id?: number } } })?.data
            ?.attributes?.variant_id === 202,
      ),
    );
  });

  it("Whop adapter lists invoices and pauses memberships via fetchImpl", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? "GET" });
      if (url.includes("/payments?membership_id=mem_1")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "pay_1",
                status: "paid",
                final_amount: 15,
                currency: "gbp",
                created_at: 1796000000,
                receipt_url: "https://whop.com/receipts/pay_1",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ id: "mem_1", status: "paused" }), {
        status: 200,
      });
    };

    const adapter = createWhopAdapter(
      baseEnv({
        PAYMENT_PROVIDER: "whop",
        WHOP_API_KEY: "whop_key",
        WHOP_COMPANY_ID: "biz_1",
        WHOP_WEBHOOK_SECRET: "whsec_1",
        WHOP_PLAN_PRO: "plan_1",
      }),
      { fetchImpl },
    );

    const invoices = await adapter.listInvoices?.({
      providerCustomerId: "whop:usr_1",
      providerSubscriptionId: "whop:mem_1",
    });
    assert.equal(invoices?.length, 1);
    assert.equal(invoices?.[0]?.total, 1500);
    assert.equal(invoices?.[0]?.status, "paid");

    await adapter.pauseSubscription?.({
      providerSubscriptionId: "whop:mem_1",
      resumesAt: new Date("2027-01-12T00:00:00Z"),
    });
    assert.ok(
      calls.some(
        (c) =>
          c.method === "POST" && c.url.endsWith("/memberships/mem_1/pause"),
      ),
    );
  });
});
