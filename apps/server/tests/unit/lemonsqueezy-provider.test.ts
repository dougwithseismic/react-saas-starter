import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HTTPException } from "hono/http-exception";
import {
  createLemonSqueezyAdapter,
  type LemonSqueezyAdapterEnv,
  signLemonSqueezyWebhook,
} from "../../src/modules/billing/providers/lemonsqueezy.js";

const SECRET = "ls_whsec_testsecret123456";
const FIXED_NOW = new Date("2026-06-15T12:00:00.000Z");

const baseEnv: LemonSqueezyAdapterEnv = {
  LEMONSQUEEZY_API_KEY: "ls_apikey_1234567890",
  LEMONSQUEEZY_STORE_ID: "42424",
  LEMONSQUEEZY_WEBHOOK_SECRET: SECRET,
  LEMONSQUEEZY_VARIANT_PRO: "1001",
  LEMONSQUEEZY_VARIANT_PRO_YEARLY: "1002",
  LEMONSQUEEZY_VARIANT_TEAM: "2001",
  LEMONSQUEEZY_VARIANT_TEAM_YEARLY: "2002",
};

function signedHeaders(rawBody: string): Headers {
  return new Headers({
    "X-Signature": signLemonSqueezyWebhook(rawBody, SECRET),
  });
}

describe("PRD 177: Lemon Squeezy adapter", () => {
  it("reports configuration status and soldPlans accurately", () => {
    const adapter = createLemonSqueezyAdapter(baseEnv, {
      now: () => FIXED_NOW,
    });
    assert.equal(adapter.id, "lemonsqueezy");
    assert.equal(adapter.isConfigured(), true);
    assert.deepEqual(adapter.missingEnvVars(), []);
    assert.deepEqual(adapter.soldPlans(), {
      sold: ["pro", "team"],
      monthly: ["pro", "team"],
      yearly: ["pro", "team"],
    });

    const partial = createLemonSqueezyAdapter({
      LEMONSQUEEZY_API_KEY: "ls_apikey_1234567890",
      LEMONSQUEEZY_VARIANT_PRO: "1001",
    });
    assert.equal(partial.isConfigured(), false);
    assert.deepEqual(partial.missingEnvVars(), [
      "LEMONSQUEEZY_STORE_ID",
      "LEMONSQUEEZY_WEBHOOK_SECRET",
    ]);
    assert.deepEqual(partial.soldPlans(), {
      sold: ["pro"],
      monthly: ["pro"],
      yearly: [],
    });
  });

  it("returns 503 PROVIDER_NOT_CONFIGURED when webhook secret is missing", async () => {
    const adapter = createLemonSqueezyAdapter(
      { ...baseEnv, LEMONSQUEEZY_WEBHOOK_SECRET: undefined },
      { now: () => FIXED_NOW },
    );
    const res = await adapter.verifyAndNormalizeWebhook("{}", new Headers());
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 503);
      assert.equal(res.code, "PROVIDER_NOT_CONFIGURED");
    }
  });

  it("rejects missing and tampered signatures with 401 and invalid JSON with 400", async () => {
    const adapter = createLemonSqueezyAdapter(baseEnv, {
      now: () => FIXED_NOW,
    });
    const rawBody = JSON.stringify({
      meta: { event_name: "subscription_created" },
      data: { id: "10", attributes: { status: "active" } },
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

    const tampered = await adapter.verifyAndNormalizeWebhook(
      `${rawBody}!`,
      signedHeaders(rawBody),
    );
    assert.equal(tampered.ok, false);
    if (!tampered.ok) {
      assert.equal(tampered.status, 401);
      assert.equal(tampered.code, "INVALID_SIGNATURE");
    }

    const badJson = "{broken";
    const invalidJson = await adapter.verifyAndNormalizeWebhook(
      badJson,
      signedHeaders(badJson),
    );
    assert.equal(invalidJson.ok, false);
    if (!invalidJson.ok) {
      assert.equal(invalidJson.status, 400);
    }
  });

  it("normalizes subscription lifecycle events (on_trial, active, paused, cancelled, expired)", async () => {
    const adapter = createLemonSqueezyAdapter(baseEnv, {
      now: () => FIXED_NOW,
    });

    const trialRaw = JSON.stringify({
      meta: {
        event_name: "subscription_created",
        webhook_id: "wh_ls_trial_1",
        custom_data: {
          organization_id: "org_trial",
          user_id: "usr_1",
          plan: "pro",
          interval: "month",
        },
      },
      data: {
        id: "sub_ls_101",
        attributes: {
          customer_id: 9001,
          variant_id: 1001,
          status: "on_trial",
          cancelled: false,
          trial_ends_at: "2026-06-29T12:00:00.000Z",
          renews_at: "2026-06-29T12:00:00.000Z",
          created_at: "2026-06-15T12:00:00.000Z",
          updated_at: "2026-06-15T12:00:00.000Z",
        },
      },
    });
    const trialRes = await adapter.verifyAndNormalizeWebhook(
      trialRaw,
      signedHeaders(trialRaw),
    );
    assert.equal(trialRes.ok, true);
    if (trialRes.ok) {
      assert.equal(trialRes.event?.provider, "lemonsqueezy");
      assert.match(
        trialRes.event?.externalEventId ?? "",
        /^subscription_created:sub_ls_101:[0-9a-f]{24}$/,
      );
      assert.equal(trialRes.event?.type, "subscription.upserted");
      assert.equal(trialRes.event?.status, "trialing");
      assert.equal(trialRes.event?.organizationId, "org_trial");
      assert.equal(trialRes.event?.providerCustomerId, "9001");
      assert.equal(trialRes.event?.providerSubscriptionId, "sub_ls_101");
      assert.equal(trialRes.event?.plan, "pro");
      assert.equal(trialRes.event?.interval, "month");
      assert.equal(trialRes.event?.trialEnd, "2026-06-29T12:00:00.000Z");
    }

    const activeRaw = JSON.stringify({
      meta: {
        event_name: "subscription_updated",
        custom_data: { organizationId: "org_active" },
      },
      data: {
        id: "sub_ls_102",
        attributes: {
          customer_id: 9002,
          variant_id: 2002,
          status: "active",
          cancelled: false,
          renews_at: "2027-06-15T12:00:00.000Z",
          updated_at: "2026-06-15T12:05:00.000Z",
          first_subscription_item: { quantity: 5 },
        },
      },
    });
    const activeRes = await adapter.verifyAndNormalizeWebhook(
      activeRaw,
      signedHeaders(activeRaw),
    );
    assert.equal(activeRes.ok, true);
    if (activeRes.ok) {
      assert.match(
        activeRes.event?.externalEventId ?? "",
        /^subscription_updated:sub_ls_102:[0-9a-f]{24}$/,
      );
      assert.equal(activeRes.event?.type, "subscription.upserted");
      assert.equal(activeRes.event?.status, "active");
      assert.equal(activeRes.event?.organizationId, "org_active");
      assert.equal(activeRes.event?.plan, "team");
      assert.equal(activeRes.event?.interval, "year");
      assert.equal(activeRes.event?.quantity, 5);
    }

    const cancelledRaw = JSON.stringify({
      meta: {
        event_name: "subscription_cancelled",
        webhook_id: "wh_ls_cancel_1",
        custom_data: { organization_id: "org_active" },
      },
      data: {
        id: "sub_ls_102",
        attributes: {
          customer_id: 9002,
          variant_id: 2002,
          status: "cancelled",
          cancelled: true,
          ends_at: "2027-06-15T12:00:00.000Z",
          updated_at: "2026-06-20T00:00:00.000Z",
        },
      },
    });
    const cancelledRes = await adapter.verifyAndNormalizeWebhook(
      cancelledRaw,
      signedHeaders(cancelledRaw),
    );
    assert.equal(cancelledRes.ok, true);
    if (cancelledRes.ok) {
      // Grace period until ends_at in the future keeps access active with cancelAtPeriodEnd
      assert.equal(cancelledRes.event?.type, "subscription.upserted");
      assert.equal(cancelledRes.event?.status, "active");
      assert.equal(cancelledRes.event?.cancelAtPeriodEnd, true);
      assert.equal(
        cancelledRes.event?.currentPeriodEnd,
        "2027-06-15T12:00:00.000Z",
      );
      assert.equal(cancelledRes.event?.endedAt, null);
    }

    const expiredRaw = JSON.stringify({
      meta: {
        event_name: "subscription_expired",
        webhook_id: "wh_ls_expired_1",
        custom_data: { organization_id: "org_active" },
      },
      data: {
        id: "sub_ls_102",
        attributes: {
          customer_id: 9002,
          status: "expired",
          ends_at: "2026-07-01T00:00:00.000Z",
          updated_at: "2026-07-01T00:00:00.000Z",
        },
      },
    });
    const expiredRes = await adapter.verifyAndNormalizeWebhook(
      expiredRaw,
      signedHeaders(expiredRaw),
    );
    assert.equal(expiredRes.ok, true);
    if (expiredRes.ok) {
      assert.equal(expiredRes.event?.type, "subscription.canceled");
      assert.equal(expiredRes.event?.status, "canceled");
    }
  });

  it("normalizes payment success, payment failure, order refund, and ignores unmapped events", async () => {
    const adapter = createLemonSqueezyAdapter(baseEnv, {
      now: () => FIXED_NOW,
    });

    const successRaw = JSON.stringify({
      meta: {
        event_name: "subscription_payment_success",
        webhook_id: "wh_pay_ok",
        custom_data: { organization_id: "org_123", plan: "pro" },
      },
      data: {
        id: "inv_ls_1",
        attributes: {
          subscription_id: 101,
          customer_id: 9001,
          total: 1500,
          currency: "GBP",
          updated_at: "2026-06-15T12:00:00.000Z",
        },
      },
    });
    const successRes = await adapter.verifyAndNormalizeWebhook(
      successRaw,
      signedHeaders(successRaw),
    );
    assert.equal(successRes.ok, true);
    if (successRes.ok) {
      assert.equal(successRes.event?.type, "payment.succeeded");
      assert.equal(successRes.event?.amountMinor, 1500);
      assert.equal(successRes.event?.currency, "gbp");
      assert.equal(successRes.event?.providerSubscriptionId, "101");
      assert.equal(successRes.event?.invoiceId, "inv_ls_1");
    }

    const failedRaw = JSON.stringify({
      meta: {
        event_name: "subscription_payment_failed",
        webhook_id: "wh_pay_fail",
        custom_data: { organization_id: "org_123" },
      },
      data: {
        id: "inv_ls_2",
        attributes: {
          subscription_id: 101,
          customer_id: 9001,
          total: 1500,
          currency: "GBP",
          updated_at: "2026-06-16T12:00:00.000Z",
        },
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
      assert.equal(failedRes.event?.providerSubscriptionId, "101");
    }

    const refundRaw = JSON.stringify({
      meta: {
        event_name: "order_refunded",
        webhook_id: "wh_order_refund",
        custom_data: { organization_id: "org_123" },
      },
      data: {
        id: "ord_ls_55",
        attributes: {
          customer_id: 9001,
          total: 1500,
          refunded_amount: 1500,
          currency: "USD",
          updated_at: "2026-06-17T12:00:00.000Z",
        },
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
      assert.equal(refundRes.event?.currency, "usd");
      assert.equal(refundRes.event?.invoiceId, "ord_ls_55");
    }

    const unmappedRaw = JSON.stringify({
      meta: { event_name: "license_key_created", webhook_id: "wh_lic_1" },
      data: {
        id: "lic_1",
        attributes: { updated_at: "2026-06-15T12:00:00.000Z" },
      },
    });
    const unmappedRes = await adapter.verifyAndNormalizeWebhook(
      unmappedRaw,
      signedHeaders(unmappedRaw),
    );
    assert.equal(unmappedRes.ok, true);
    if (unmappedRes.ok) {
      assert.equal(unmappedRes.event, null);
      assert.match(unmappedRes.ignoredReason ?? "", /license_key_created/);
    }
  });

  it("creates Lemon Squeezy checkouts and fetches customer portal URLs via injectable fetchImpl", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      requests.push({ url, init });
      if (url.endsWith("/v1/checkouts")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "chk_123",
              attributes: {
                url: "https://store.lemonsqueezy.com/checkout/custom/chk_123",
              },
            },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/subscriptions/sub_55")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "sub_55",
              attributes: {
                urls: {
                  customer_portal:
                    "https://store.lemonsqueezy.com/billing?sub=55",
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/customers/cust_77")) {
        return new Response(
          JSON.stringify({
            data: {
              id: "cust_77",
              attributes: {
                urls: {
                  customer_portal:
                    "https://store.lemonsqueezy.com/billing?cust=77",
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const adapter = createLemonSqueezyAdapter(baseEnv, {
      fetchImpl,
      now: () => FIXED_NOW,
    });

    const checkout = await adapter.createPlanCheckout({
      organizationId: "org_123",
      userId: "usr_456",
      userEmail: "founder@example.com",
      plan: "pro",
      interval: "year",
      quantity: 1,
      successUrl: "https://app.example.com/billing?checkout=success",
      cancelUrl: "https://app.example.com/billing?checkout=cancelled",
    });
    assert.equal(
      checkout.url,
      "https://store.lemonsqueezy.com/checkout/custom/chk_123",
    );
    assert.equal(checkout.providerSessionId, "chk_123");
    assert.equal(requests[0]?.url, "https://api.lemonsqueezy.com/v1/checkouts");
    const headers = requests[0]?.init?.headers as Record<string, string>;
    assert.equal(headers.Accept, "application/vnd.api+json");
    assert.equal(headers["Content-Type"], "application/vnd.api+json");
    assert.equal(
      headers.Authorization,
      `Bearer ${baseEnv.LEMONSQUEEZY_API_KEY}`,
    );
    const body = JSON.parse(String(requests[0]?.init?.body));
    assert.equal(body.data.relationships.store.data.id, "42424");
    assert.equal(body.data.relationships.variant.data.id, "1002");
    assert.equal(
      body.data.attributes.checkout_data.custom.organization_id,
      "org_123",
    );
    assert.equal(
      body.data.attributes.product_options.redirect_url,
      "https://app.example.com/billing?checkout=success",
    );

    const subPortal = await adapter.createCustomerPortal({
      organizationId: "org_123",
      providerCustomerId: "lemonsqueezy:cust_77",
      providerSubscriptionId: "lemonsqueezy:sub_55",
      returnUrl: "https://app.example.com/billing",
    });
    assert.equal(
      subPortal.url,
      "https://store.lemonsqueezy.com/billing?sub=55",
    );

    const custPortal = await adapter.createCustomerPortal({
      organizationId: "org_123",
      providerCustomerId: "cust_77",
      returnUrl: "https://app.example.com/billing",
    });
    assert.equal(
      custPortal.url,
      "https://store.lemonsqueezy.com/billing?cust=77",
    );
  });

  it("throws clean HTTPException 502/503 on Lemon Squeezy API errors", async () => {
    const unconfigured = createLemonSqueezyAdapter({
      LEMONSQUEEZY_API_KEY: undefined,
    });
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

    const failing = createLemonSqueezyAdapter(baseEnv, {
      fetchImpl: async () =>
        new Response(JSON.stringify({ errors: [{ detail: "Rate limited" }] }), {
          status: 429,
        }),
    });
    await assert.rejects(
      () =>
        failing.createCustomerPortal({
          organizationId: "org_1",
          providerCustomerId: "cust_1",
          returnUrl: "https://app.example.com/billing",
        }),
      (err: unknown) => err instanceof HTTPException && err.status === 502,
    );
  });
});
