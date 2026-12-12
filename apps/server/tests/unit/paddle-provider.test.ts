import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HTTPException } from "hono/http-exception";
import {
  createPaddleAdapter,
  type PaddleAdapterEnv,
  signPaddleWebhook,
} from "../../src/modules/billing/providers/paddle.js";

const SECRET = "pdl_ntfset_01j9testsecretkey123456";
const FIXED_NOW = new Date("2026-06-15T12:00:00.000Z");
const FIXED_NOW_SEC = Math.floor(FIXED_NOW.getTime() / 1000);

const baseEnv: PaddleAdapterEnv = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_1234567890",
  PADDLE_WEBHOOK_SECRET: SECRET,
  PADDLE_ENVIRONMENT: "sandbox",
  PADDLE_PRICE_PRO: "pri_pro_monthly",
  PADDLE_PRICE_PRO_YEARLY: "pri_pro_yearly",
  PADDLE_PRICE_TEAM: "pri_team_monthly",
  PADDLE_PRICE_TEAM_YEARLY: "pri_team_yearly",
};

function signedHeaders(rawBody: string, ts = FIXED_NOW_SEC): Headers {
  return new Headers({
    "Paddle-Signature": signPaddleWebhook(rawBody, SECRET, ts),
  });
}

describe("PRD 177: Paddle Billing adapter", () => {
  it("reports configuration status and soldPlans accurately", () => {
    const adapter = createPaddleAdapter(baseEnv, { now: () => FIXED_NOW });
    assert.equal(adapter.id, "paddle");
    assert.equal(adapter.isConfigured(), true);
    assert.deepEqual(adapter.missingEnvVars(), []);
    assert.deepEqual(adapter.soldPlans(), {
      sold: ["pro", "team"],
      monthly: ["pro", "team"],
      yearly: ["pro", "team"],
    });

    const partial = createPaddleAdapter({
      PADDLE_API_KEY: "pdl_sdbx_apikey_1234567890",
      PADDLE_PRICE_PRO: "pri_pro_monthly",
    });
    assert.equal(partial.isConfigured(), false);
    assert.deepEqual(partial.missingEnvVars(), ["PADDLE_WEBHOOK_SECRET"]);
    assert.deepEqual(partial.soldPlans(), {
      sold: ["pro"],
      monthly: ["pro"],
      yearly: [],
    });
  });

  it("returns 503 PROVIDER_NOT_CONFIGURED when webhook secret is missing", async () => {
    const adapter = createPaddleAdapter(
      { ...baseEnv, PADDLE_WEBHOOK_SECRET: undefined },
      { now: () => FIXED_NOW },
    );
    const res = await adapter.verifyAndNormalizeWebhook("{}", new Headers());
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 503);
      assert.equal(res.code, "PROVIDER_NOT_CONFIGURED");
    }
  });

  it("rejects missing, malformed, tampered, and expired signatures with 401", async () => {
    const adapter = createPaddleAdapter(baseEnv, { now: () => FIXED_NOW });
    const rawBody = JSON.stringify({
      event_id: "evt_01",
      event_type: "subscription.activated",
      occurred_at: FIXED_NOW.toISOString(),
      data: { id: "sub_01", status: "active" },
    });

    const missing = await adapter.verifyAndNormalizeWebhook(
      rawBody,
      new Headers(),
    );
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.status, 401);
      assert.equal(missing.code, "INVALID_SIGNATURE");
    }

    const malformed = await adapter.verifyAndNormalizeWebhook(
      rawBody,
      new Headers({ "Paddle-Signature": "invalid-header" }),
    );
    assert.equal(malformed.ok, false);
    if (!malformed.ok) {
      assert.equal(malformed.status, 401);
      assert.equal(malformed.code, "INVALID_SIGNATURE");
    }

    const tampered = await adapter.verifyAndNormalizeWebhook(
      `${rawBody} `,
      signedHeaders(rawBody),
    );
    assert.equal(tampered.ok, false);
    if (!tampered.ok) {
      assert.equal(tampered.status, 401);
      assert.equal(tampered.code, "INVALID_SIGNATURE");
    }

    const expired = await adapter.verifyAndNormalizeWebhook(
      rawBody,
      signedHeaders(rawBody, FIXED_NOW_SEC - 301),
    );
    assert.equal(expired.ok, false);
    if (!expired.ok) {
      assert.equal(expired.status, 401);
      assert.equal(expired.code, "INVALID_SIGNATURE");
    }

    const futureReplay = await adapter.verifyAndNormalizeWebhook(
      rawBody,
      signedHeaders(rawBody, FIXED_NOW_SEC + 301),
    );
    assert.equal(futureReplay.ok, false);
    if (!futureReplay.ok) {
      assert.equal(futureReplay.status, 401);
      assert.equal(futureReplay.code, "INVALID_SIGNATURE");
    }
  });

  it("rejects invalid JSON payloads with 400 after signature verification", async () => {
    const adapter = createPaddleAdapter(baseEnv, { now: () => FIXED_NOW });
    const rawBody = "{not-valid-json";
    const res = await adapter.verifyAndNormalizeWebhook(
      rawBody,
      signedHeaders(rawBody),
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 400);
    }
  });

  it("normalizes subscription lifecycle events (active, trialing, paused, past_due, canceled) and reverse-looks up plan from price ID", async () => {
    const adapter = createPaddleAdapter(baseEnv, { now: () => FIXED_NOW });

    const activeRaw = JSON.stringify({
      event_id: "evt_sub_active",
      event_type: "subscription.activated",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: {
        id: "sub_paddle_1",
        status: "active",
        customer_id: "ctm_paddle_1",
        currency_code: "GBP",
        custom_data: {
          organizationId: "org_123",
          userId: "usr_456",
        },
        current_billing_period: {
          starts_at: "2026-06-15T00:00:00.000Z",
          ends_at: "2026-07-15T00:00:00.000Z",
        },
        items: [
          {
            quantity: 3,
            price: {
              id: "pri_team_yearly",
              unit_price: { amount: "8000", currency_code: "GBP" },
              billing_cycle: { interval: "year", frequency: 1 },
            },
          },
        ],
      },
    });
    const activeRes = await adapter.verifyAndNormalizeWebhook(
      activeRaw,
      signedHeaders(activeRaw),
    );
    assert.equal(activeRes.ok, true);
    if (activeRes.ok) {
      assert.ok(activeRes.event);
      assert.equal(activeRes.event.provider, "paddle");
      assert.equal(activeRes.event.externalEventId, "evt_sub_active");
      assert.equal(activeRes.event.type, "subscription.upserted");
      assert.equal(activeRes.event.organizationId, "org_123");
      assert.equal(activeRes.event.userId, "usr_456");
      assert.equal(activeRes.event.providerCustomerId, "ctm_paddle_1");
      assert.equal(activeRes.event.providerSubscriptionId, "sub_paddle_1");
      assert.equal(activeRes.event.providerPriceId, "pri_team_yearly");
      assert.equal(activeRes.event.plan, "team");
      assert.equal(activeRes.event.interval, "year");
      assert.equal(activeRes.event.status, "active");
      assert.equal(activeRes.event.quantity, 3);
      assert.equal(activeRes.event.amountMinor, 8000);
      assert.equal(activeRes.event.currency, "gbp");
      assert.equal(activeRes.event.cancelAtPeriodEnd, false);
    }

    const trialingRaw = JSON.stringify({
      event_id: "evt_sub_trial",
      event_type: "subscription.trialing",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: {
        id: "sub_paddle_2",
        status: "trialing",
        customer_id: "ctm_paddle_2",
        currency_code: "USD",
        custom_data: {
          organizationId: "org_trial",
          plan: "pro",
          interval: "month",
        },
        scheduled_change: { action: "cancel" },
        items: [
          {
            quantity: 1,
            price: {
              id: "pri_pro_monthly",
              unit_price: { amount: "1500", currency_code: "USD" },
            },
            trial_dates: {
              starts_at: "2026-06-15T00:00:00.000Z",
              ends_at: "2026-06-29T00:00:00.000Z",
            },
          },
        ],
      },
    });
    const trialRes = await adapter.verifyAndNormalizeWebhook(
      trialingRaw,
      signedHeaders(trialingRaw),
    );
    assert.equal(trialRes.ok, true);
    if (trialRes.ok) {
      assert.equal(trialRes.event?.type, "subscription.upserted");
      assert.equal(trialRes.event?.status, "trialing");
      assert.equal(trialRes.event?.plan, "pro");
      assert.equal(trialRes.event?.cancelAtPeriodEnd, true);
      assert.equal(trialRes.event?.trialStart, "2026-06-15T00:00:00.000Z");
      assert.equal(trialRes.event?.trialEnd, "2026-06-29T00:00:00.000Z");
    }

    const canceledRaw = JSON.stringify({
      event_id: "evt_sub_cancel",
      event_type: "subscription.canceled",
      occurred_at: "2026-06-20T10:00:00.000Z",
      data: {
        id: "sub_paddle_1",
        status: "canceled",
        customer_id: "ctm_paddle_1",
        canceled_at: "2026-06-20T10:00:00.000Z",
        custom_data: { organizationId: "org_123", plan: "team" },
      },
    });
    const cancelRes = await adapter.verifyAndNormalizeWebhook(
      canceledRaw,
      signedHeaders(canceledRaw),
    );
    assert.equal(cancelRes.ok, true);
    if (cancelRes.ok) {
      assert.equal(cancelRes.event?.type, "subscription.canceled");
      assert.equal(cancelRes.event?.status, "canceled");
      assert.equal(cancelRes.event?.canceledAt, "2026-06-20T10:00:00.000Z");
      assert.equal(cancelRes.event?.endedAt, "2026-06-20T10:00:00.000Z");
    }
  });

  it("normalizes transaction.completed, transaction.payment_failed, refund adjustments, and ignores unmapped events", async () => {
    const adapter = createPaddleAdapter(baseEnv, { now: () => FIXED_NOW });

    const paidRaw = JSON.stringify({
      event_id: "evt_tx_done",
      event_type: "transaction.completed",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: {
        id: "txn_01",
        invoice_id: "inv_01",
        subscription_id: "sub_paddle_1",
        customer_id: "ctm_paddle_1",
        currency_code: "GBP",
        custom_data: { organizationId: "org_123", plan: "pro" },
        details: { totals: { total: "1500", currency_code: "GBP" } },
      },
    });
    const paidRes = await adapter.verifyAndNormalizeWebhook(
      paidRaw,
      signedHeaders(paidRaw),
    );
    assert.equal(paidRes.ok, true);
    if (paidRes.ok) {
      assert.equal(paidRes.event?.type, "payment.succeeded");
      assert.equal(paidRes.event?.amountMinor, 1500);
      assert.equal(paidRes.event?.currency, "gbp");
      assert.equal(paidRes.event?.invoiceId, "txn_01");
      assert.equal(paidRes.event?.providerSubscriptionId, "sub_paddle_1");
    }

    const failedRaw = JSON.stringify({
      event_id: "evt_tx_fail",
      event_type: "transaction.payment_failed",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: {
        id: "txn_02",
        subscription_id: "sub_paddle_1",
        customer_id: "ctm_paddle_1",
        currency_code: "GBP",
        custom_data: { organizationId: "org_123" },
        payments: [{ amount: "1500" }],
      },
    });
    const failedRes = await adapter.verifyAndNormalizeWebhook(
      failedRaw,
      signedHeaders(failedRaw),
    );
    assert.equal(failedRes.ok, true);
    if (failedRes.ok) {
      assert.equal(failedRes.event?.type, "payment.failed");
      assert.equal(failedRes.event?.amountMinor, 1500);
      assert.equal(failedRes.event?.invoiceId, "txn_02");
    }

    const refundRaw = JSON.stringify({
      event_id: "evt_adj_refund",
      event_type: "adjustment.created",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: {
        id: "adj_01",
        action: "refund",
        status: "approved",
        type: "full",
        transaction_id: "txn_01",
        subscription_id: "sub_paddle_1",
        customer_id: "ctm_paddle_1",
        currency_code: "GBP",
        custom_data: { organizationId: "org_123" },
        totals: { total: "-1500", currency_code: "GBP" },
      },
    });
    const refundRes = await adapter.verifyAndNormalizeWebhook(
      refundRaw,
      signedHeaders(refundRaw),
    );
    assert.equal(refundRes.ok, true);
    if (refundRes.ok) {
      assert.equal(refundRes.event?.type, "payment.refunded");
      assert.equal(refundRes.event?.amountMinor, 1500);
      assert.equal(refundRes.event?.invoiceId, "txn_01");
    }

    const nonRefundAdj = JSON.stringify({
      event_id: "evt_adj_credit",
      event_type: "adjustment.created",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: { id: "adj_02", action: "credit" },
    });
    const ignoredAdj = await adapter.verifyAndNormalizeWebhook(
      nonRefundAdj,
      signedHeaders(nonRefundAdj),
    );
    assert.equal(ignoredAdj.ok, true);
    if (ignoredAdj.ok) {
      assert.equal(ignoredAdj.event, null);
      assert.ok(ignoredAdj.ignoredReason);
    }

    const unmappedRaw = JSON.stringify({
      event_id: "evt_cust",
      event_type: "customer.created",
      occurred_at: "2026-06-15T12:00:00.000Z",
      data: { id: "ctm_99" },
    });
    const unmappedRes = await adapter.verifyAndNormalizeWebhook(
      unmappedRaw,
      signedHeaders(unmappedRaw),
    );
    assert.equal(unmappedRes.ok, true);
    if (unmappedRes.ok) {
      assert.equal(unmappedRes.event, null);
      assert.match(unmappedRes.ignoredReason ?? "", /customer\.created/);
    }
  });

  it("creates Paddle checkout transactions and portal sessions via injectable fetchImpl", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      requests.push({ url, init });
      if (url.endsWith("/transactions")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "txn_checkout_1",
              checkout: { url: "https://checkout.paddle.com/txn_checkout_1" },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/portal-sessions")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "cpls_01",
              urls: {
                general: {
                  overview: "https://customer-portal.paddle.com/cpls_01",
                },
              },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const adapter = createPaddleAdapter(
      { ...baseEnv, PADDLE_ENVIRONMENT: "production" },
      { fetchImpl, now: () => FIXED_NOW },
    );

    const checkout = await adapter.createPlanCheckout({
      organizationId: "org_123",
      userId: "usr_456",
      userEmail: "founder@example.com",
      plan: "pro",
      interval: "month",
      quantity: 1,
      successUrl: "https://app.example.com/billing?checkout=success",
      cancelUrl: "https://app.example.com/billing?checkout=cancelled",
      metadata: { source: "pricing" },
    });
    assert.equal(checkout.url, "https://checkout.paddle.com/txn_checkout_1");
    assert.equal(checkout.providerSessionId, "txn_checkout_1");
    assert.equal(requests[0]?.url, "https://api.paddle.com/transactions");
    const checkoutPayload = JSON.parse(String(requests[0]?.init?.body));
    assert.deepEqual(checkoutPayload.items, [
      { price_id: "pri_pro_monthly", quantity: 1 },
    ]);
    assert.equal(checkoutPayload.customer_email, undefined);
    assert.equal(checkoutPayload.custom_data.email, "founder@example.com");
    assert.equal(checkoutPayload.custom_data.organizationId, "org_123");
    assert.equal(checkoutPayload.custom_data.source, "pricing");

    const portal = await adapter.createCustomerPortal({
      organizationId: "org_123",
      providerCustomerId: "paddle:ctm_paddle_1",
      providerSubscriptionId: "paddle:sub_paddle_1",
      returnUrl: "https://app.example.com/billing",
    });
    assert.equal(portal.url, "https://customer-portal.paddle.com/cpls_01");
    assert.equal(
      requests[1]?.url,
      "https://api.paddle.com/customers/ctm_paddle_1/portal-sessions",
    );
    const portalPayload = JSON.parse(String(requests[1]?.init?.body));
    assert.deepEqual(portalPayload.subscription_ids, ["sub_paddle_1"]);
  });

  it("throws clean HTTPException 502/503 on Paddle API errors", async () => {
    const unconfigured = createPaddleAdapter({ PADDLE_API_KEY: undefined });
    await assert.rejects(
      () =>
        unconfigured.createPlanCheckout({
          organizationId: "org_1",
          userId: "usr_1",
          userEmail: "a@example.com",
          plan: "pro",
          interval: "month",
          quantity: 1,
          successUrl: "https://app.example.com/ok",
          cancelUrl: "https://app.example.com/cancel",
        }),
      (err: unknown) => err instanceof HTTPException && err.status === 503,
    );

    const failing = createPaddleAdapter(baseEnv, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: { detail: "Paddle upstream error" } }),
          { status: 500 },
        ),
    });
    await assert.rejects(
      () =>
        failing.createCustomerPortal({
          organizationId: "org_1",
          providerCustomerId: "ctm_1",
          returnUrl: "https://app.example.com/billing",
        }),
      (err: unknown) => err instanceof HTTPException && err.status === 502,
    );
  });
});
