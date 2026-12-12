import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { HTTPException } from "hono/http-exception";
import {
  createWhopAdapter,
  signWhopWebhook,
  type WhopAdapterEnv,
} from "../../src/modules/billing/providers/whop.js";

const FIXED_NOW = new Date("2026-12-12T12:00:00.000Z");
const FIXED_NOW_SEC = Math.floor(FIXED_NOW.getTime() / 1000);
const BASE64_SECRET = `whsec_${Buffer.from("whop-super-secret-signing-key-32b").toString("base64")}`;
const RAW_SECRET = "whop_raw_signing_secret_987654321";

function makeEnv(overrides: Partial<WhopAdapterEnv> = {}): WhopAdapterEnv {
  return {
    WHOP_API_KEY: "whop_api_test_key_1234567890",
    WHOP_COMPANY_ID: "biz_test_company",
    WHOP_WEBHOOK_SECRET: BASE64_SECRET,
    WHOP_PLAN_PRO: "plan_whop_pro_monthly",
    WHOP_PLAN_TEAM: "plan_whop_team_monthly",
    WHOP_PLAN_PRO_YEARLY: "plan_whop_pro_yearly",
    WHOP_PLAN_TEAM_YEARLY: "plan_whop_team_yearly",
    ...overrides,
  };
}

describe("PRD 178: Whop Payments Adapter", () => {
  it("reports configuration status and soldPlans accurately", () => {
    const configured = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
    assert.equal(configured.id, "whop");
    assert.equal(configured.isConfigured(), true);
    assert.deepEqual(configured.missingEnvVars(), []);
    assert.deepEqual(configured.soldPlans(), {
      sold: ["pro", "team"],
      monthly: ["pro", "team"],
      yearly: ["pro", "team"],
    });

    const partial = createWhopAdapter(
      makeEnv({
        WHOP_API_KEY: undefined,
        WHOP_PLAN_TEAM: undefined,
        WHOP_PLAN_TEAM_YEARLY: undefined,
        WHOP_PLAN_PRO_YEARLY: undefined,
      }),
      { now: () => FIXED_NOW },
    );
    assert.equal(partial.isConfigured(), false);
    assert.deepEqual(partial.missingEnvVars(), ["WHOP_API_KEY"]);
    assert.deepEqual(partial.soldPlans(), {
      sold: ["pro"],
      monthly: ["pro"],
      yearly: [],
    });
  });

  describe("verifyAndNormalizeWebhook signature & replay security", () => {
    it("returns 503 when WHOP_WEBHOOK_SECRET is missing", async () => {
      const adapter = createWhopAdapter(
        makeEnv({ WHOP_WEBHOOK_SECRET: undefined }),
        { now: () => FIXED_NOW },
      );
      const result = await adapter.verifyAndNormalizeWebhook(
        "{}",
        new Headers(),
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.status, 503);
        assert.equal(result.code, "PROVIDER_NOT_CONFIGURED");
      }
    });

    it("verifies Standard Webhooks with whsec_ base64 secret and rotated signatures", async () => {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const rawBody = JSON.stringify({
        action: "membership.went_valid",
        data: {
          id: "mem_001",
          status: "active",
          user_id: "user_whop_1",
          plan_id: "plan_whop_pro_monthly",
          metadata: { organizationId: "org_123", plan: "pro" },
        },
      });
      const signed = signWhopWebhook(rawBody, BASE64_SECRET, {
        webhookId: "msg_std_001",
        timestampSec: FIXED_NOW_SEC - 30,
      });
      const headers = new Headers({
        ...signed,
        // Include an old rotated signature before the valid one.
        "webhook-signature": `v1,aW52YWxpZHNpZ25hdHVyZQ== ${signed["webhook-signature"]}`,
      });

      const result = await adapter.verifyAndNormalizeWebhook(rawBody, headers);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.event?.externalEventId, "msg_std_001");
        assert.equal(result.event?.type, "subscription.upserted");
      }
    });

    it("verifies Standard Webhooks with a raw UTF-8 secret", async () => {
      const adapter = createWhopAdapter(
        makeEnv({ WHOP_WEBHOOK_SECRET: RAW_SECRET }),
        { now: () => FIXED_NOW },
      );
      const rawBody = JSON.stringify({
        action: "membership.activated",
        data: {
          id: "mem_raw_1",
          status: "active",
          metadata: { organizationId: "org_raw", plan: "pro" },
        },
      });
      const headers = new Headers(
        signWhopWebhook(rawBody, RAW_SECRET, {
          webhookId: "msg_raw_1",
          timestampSec: FIXED_NOW_SEC,
        }),
      );
      const result = await adapter.verifyAndNormalizeWebhook(rawBody, headers);
      assert.equal(result.ok, true);
    });

    it("rejects tampered body with 401", async () => {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const originalBody = JSON.stringify({
        action: "membership.went_valid",
        data: { id: "mem_001", metadata: { organizationId: "org_123" } },
      });
      const headers = new Headers(
        signWhopWebhook(originalBody, BASE64_SECRET, {
          webhookId: "msg_tamper",
          timestampSec: FIXED_NOW_SEC,
        }),
      );
      const tamperedBody = originalBody.replace("org_123", "org_evil");

      const result = await adapter.verifyAndNormalizeWebhook(
        tamperedBody,
        headers,
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.status, 401);
        assert.equal(result.code, "INVALID_SIGNATURE");
      }
    });

    it("rejects expired timestamps outside the 5-minute replay window with 401", async () => {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const rawBody = JSON.stringify({ action: "payment.succeeded", data: {} });
      const expiredHeaders = new Headers(
        signWhopWebhook(rawBody, BASE64_SECRET, {
          webhookId: "msg_old",
          timestampSec: FIXED_NOW_SEC - 301,
        }),
      );

      const expired = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        expiredHeaders,
      );
      assert.equal(expired.ok, false);
      if (!expired.ok) {
        assert.equal(expired.status, 401);
        assert.equal(expired.code, "SIGNATURE_EXPIRED");
      }

      const futureHeaders = new Headers(
        signWhopWebhook(rawBody, BASE64_SECRET, {
          webhookId: "msg_future",
          timestampSec: FIXED_NOW_SEC + 305,
        }),
      );
      const future = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        futureHeaders,
      );
      assert.equal(future.ok, false);
      if (!future.ok) {
        assert.equal(future.status, 401);
        assert.equal(future.code, "SIGNATURE_EXPIRED");
      }
    });

    it("rejects missing signature headers with 401", async () => {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const result = await adapter.verifyAndNormalizeWebhook(
        "{}",
        new Headers(),
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.status, 401);
        assert.equal(result.code, "MISSING_SIGNATURE");
      }
    });

    it("supports legacy x-whop-signature (t=<unix>,v1=<hex> and bare hex) and rejects invalid/expired", async () => {
      const adapter = createWhopAdapter(
        makeEnv({ WHOP_WEBHOOK_SECRET: RAW_SECRET }),
        { now: () => FIXED_NOW },
      );
      const rawBody = JSON.stringify({
        id: "evt_legacy_1",
        action: "payment.succeeded",
        data: {
          id: "pay_100",
          final_amount: 15,
          currency: "gbp",
          metadata: { organizationId: "org_legacy" },
        },
      });

      // Valid t=<unix>,v1=<hex>
      const ts = FIXED_NOW_SEC - 10;
      const sigWithTs = createHmac("sha256", RAW_SECRET)
        .update(`${ts}.${rawBody}`)
        .digest("hex");
      const okTs = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        new Headers({ "x-whop-signature": `t=${ts},v1=${sigWithTs}` }),
      );
      assert.equal(okTs.ok, true);

      // Expired t=<unix>,v1=<hex>
      const oldTs = FIXED_NOW_SEC - 600;
      const oldSig = createHmac("sha256", RAW_SECRET)
        .update(`${oldTs}.${rawBody}`)
        .digest("hex");
      const expiredTs = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        new Headers({ "x-whop-signature": `t=${oldTs},v1=${oldSig}` }),
      );
      assert.equal(expiredTs.ok, false);
      if (!expiredTs.ok) {
        assert.equal(expiredTs.status, 401);
        assert.equal(expiredTs.code, "SIGNATURE_EXPIRED");
      }

      // Timestamp-less bare hex HMAC-SHA256 is rejected (prevents replay attacks)
      const bareHex = createHmac("sha256", RAW_SECRET)
        .update(rawBody)
        .digest("hex");
      const rejectedBare = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        new Headers({ "x-whop-signature": bareHex }),
      );
      assert.equal(rejectedBare.ok, false);
      if (!rejectedBare.ok) {
        assert.equal(rejectedBare.status, 401);
      }

      // Invalid bare hex
      const badBare = await adapter.verifyAndNormalizeWebhook(
        rawBody,
        new Headers({ "x-whop-signature": "0".repeat(64) }),
      );
      assert.equal(badBare.ok, false);
      if (!badBare.ok) {
        assert.equal(badBare.status, 401);
      }
    });

    it("returns 400 on invalid JSON with a valid signature", async () => {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const rawBody = "{not-valid-json";
      const headers = new Headers(
        signWhopWebhook(rawBody, BASE64_SECRET, {
          webhookId: "msg_bad_json",
          timestampSec: FIXED_NOW_SEC,
        }),
      );
      const result = await adapter.verifyAndNormalizeWebhook(rawBody, headers);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.status, 400);
        assert.equal(result.code, "INVALID_JSON");
      }
    });
  });

  describe("webhook event normalization", () => {
    async function verifyFixture(
      payload: Record<string, unknown>,
      webhookId = "msg_fixture",
    ) {
      const adapter = createWhopAdapter(makeEnv(), { now: () => FIXED_NOW });
      const rawBody = JSON.stringify(payload);
      const headers = new Headers(
        signWhopWebhook(rawBody, BASE64_SECRET, {
          webhookId,
          timestampSec: FIXED_NOW_SEC,
        }),
      );
      return adapter.verifyAndNormalizeWebhook(rawBody, headers);
    }

    it("normalizes membership.went_valid into subscription.upserted with plan reverse lookup and snake_case metadata", async () => {
      const res = await verifyFixture(
        {
          action: "membership.went_valid",
          created_at: 1797076800,
          data: {
            id: "mem_team_yr",
            status: "completed",
            user_id: "user_99",
            plan_id: "plan_whop_team_yearly",
            quantity: 4,
            final_amount: 320,
            currency: "GBP",
            renewal_period_start: 1797076800,
            renewal_period_end: 1828612800,
            cancel_at_period_end: false,
            metadata: {
              organization_id: "org_snake_42",
              user_id: "usr_42",
            },
          },
        },
        "msg_mem_valid",
      );

      assert.equal(res.ok, true);
      if (res.ok && res.event) {
        assert.equal(res.event.provider, "whop");
        assert.equal(res.event.externalEventId, "msg_mem_valid");
        assert.equal(res.event.type, "subscription.upserted");
        assert.equal(res.event.organizationId, "org_snake_42");
        assert.equal(res.event.userId, "usr_42");
        assert.equal(res.event.providerCustomerId, "user_99");
        assert.equal(res.event.providerSubscriptionId, "mem_team_yr");
        assert.equal(res.event.providerPriceId, "plan_whop_team_yearly");
        assert.equal(res.event.plan, "team");
        assert.equal(res.event.interval, "year");
        assert.equal(res.event.status, "active");
        assert.equal(res.event.quantity, 4);
        assert.equal(res.event.amountMinor, 32000);
        assert.equal(res.event.currency, "gbp");
        assert.ok(res.event.currentPeriodStart);
        assert.ok(res.event.currentPeriodEnd);
      }
    });

    it("maps trialing, past_due, and expired statuses on membership.updated", async () => {
      const trialing = await verifyFixture({
        action: "membership.updated",
        data: {
          id: "mem_trial",
          status: "trialing",
          metadata: { organizationId: "org_1", plan: "pro" },
        },
      });
      assert.equal(trialing.ok, true);
      if (trialing.ok) assert.equal(trialing.event?.status, "trialing");

      const pastDue = await verifyFixture({
        action: "membership.updated",
        data: {
          id: "mem_past",
          status: "past_due",
          metadata: { organizationId: "org_1", plan: "pro" },
        },
      });
      assert.equal(pastDue.ok, true);
      if (pastDue.ok) assert.equal(pastDue.event?.status, "past_due");

      const expired = await verifyFixture({
        action: "membership.updated",
        data: {
          id: "mem_exp",
          status: "expired",
          metadata: { organizationId: "org_1", plan: "pro" },
        },
      });
      assert.equal(expired.ok, true);
      if (expired.ok) assert.equal(expired.event?.status, "canceled");
    });

    it("normalizes membership.went_invalid, membership.deactivated, and membership.canceled into subscription.canceled", async () => {
      for (const action of [
        "membership.went_invalid",
        "membership.deactivated",
        "membership.canceled",
      ]) {
        const res = await verifyFixture(
          {
            action,
            data: {
              id: "mem_cancel_1",
              status: "canceled",
              user_id: "user_1",
              plan_id: "plan_whop_pro_monthly",
              metadata: { organizationId: "org_cancel" },
            },
          },
          `msg_${action}`,
        );
        assert.equal(res.ok, true);
        if (res.ok && res.event) {
          assert.equal(res.event.type, "subscription.canceled");
          assert.equal(res.event.status, "canceled");
          assert.equal(res.event.organizationId, "org_cancel");
          assert.equal(res.event.providerSubscriptionId, "mem_cancel_1");
          assert.equal(res.event.plan, "pro");
        }
      }
    });

    it("normalizes payment.succeeded from both decimal final_amount and integer amount_cents", async () => {
      const decimalRes = await verifyFixture(
        {
          action: "payment.succeeded",
          data: {
            id: "pay_dec_1",
            membership_id: "mem_1",
            user_id: "user_1",
            plan_id: "plan_whop_pro_monthly",
            final_amount: 19.99,
            currency: "USD",
            metadata: { organizationId: "org_pay_1" },
          },
        },
        "msg_pay_dec",
      );
      assert.equal(decimalRes.ok, true);
      if (decimalRes.ok && decimalRes.event) {
        assert.equal(decimalRes.event.type, "payment.succeeded");
        assert.equal(decimalRes.event.invoiceId, "pay_dec_1");
        assert.equal(decimalRes.event.amountMinor, 1999);
        assert.equal(decimalRes.event.currency, "usd");
        assert.equal(decimalRes.event.providerSubscriptionId, "mem_1");
      }

      const centsRes = await verifyFixture(
        {
          action: "payment.succeeded",
          data: {
            id: "pay_cents_2",
            amount_cents: 1500,
            currency: "gbp",
            metadata: { organizationId: "org_pay_2", plan: "pro" },
          },
        },
        "msg_pay_cents",
      );
      assert.equal(centsRes.ok, true);
      if (centsRes.ok && centsRes.event) {
        assert.equal(centsRes.event.amountMinor, 1500);
        assert.equal(centsRes.event.currency, "gbp");
      }
    });

    it("normalizes payment.failed and payment.refunded", async () => {
      const failed = await verifyFixture(
        {
          action: "payment.failed",
          data: {
            id: "pay_fail_1",
            membership_id: "mem_fail_1",
            final_amount: 15.0,
            currency: "gbp",
            metadata: { organizationId: "org_fail" },
          },
        },
        "msg_pay_fail",
      );
      assert.equal(failed.ok, true);
      if (failed.ok && failed.event) {
        assert.equal(failed.event.type, "payment.failed");
        assert.equal(failed.event.invoiceId, "pay_fail_1");
        assert.equal(failed.event.amountMinor, 1500);
        assert.equal(failed.event.organizationId, "org_fail");
      }

      const refunded = await verifyFixture(
        {
          action: "payment.refunded",
          data: {
            id: "ref_1",
            payment_id: "pay_orig_1",
            membership_id: "mem_ref_1",
            refunded_amount: 15.0,
            currency: "gbp",
            metadata: { organizationId: "org_ref" },
          },
        },
        "msg_pay_ref",
      );
      assert.equal(refunded.ok, true);
      if (refunded.ok && refunded.event) {
        assert.equal(refunded.event.type, "payment.refunded");
        assert.equal(refunded.event.invoiceId, "pay_orig_1");
        assert.equal(refunded.event.amountMinor, 1500);
        assert.equal(refunded.event.organizationId, "org_ref");
      }
    });

    it("ignores unmapped events cleanly without error", async () => {
      const res = await verifyFixture(
        {
          action: "payout.created",
          data: { id: "po_1" },
        },
        "msg_unmapped",
      );
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.event, null);
        assert.match(res.ignoredReason ?? "", /payout\.created/);
      }
    });
  });

  describe("createPlanCheckout and createCustomerPortal via stubbed fetchImpl", () => {
    it("creates a Whop checkout configuration via POST /checkout_configurations", async () => {
      const calls: Array<{ url: string; init?: RequestInit }> = [];
      const fetchImpl: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), init });
        return new Response(
          JSON.stringify({
            id: "ch_whop_999",
            purchase_url:
              "https://whop.com/checkout/plan_whop_pro_yearly?s=999",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      const adapter = createWhopAdapter(makeEnv(), { fetchImpl });
      const checkout = await adapter.createPlanCheckout({
        organizationId: "org_abc",
        userId: "user_abc",
        userEmail: "founder@example.com",
        plan: "pro",
        interval: "year",
        quantity: 1,
        successUrl:
          "https://app.example.com/organisation/billing?checkout=success",
        cancelUrl:
          "https://app.example.com/organisation/billing?checkout=cancelled",
        metadata: { source: "paywall" },
      });

      assert.equal(
        checkout.url,
        "https://whop.com/checkout/plan_whop_pro_yearly?s=999",
      );
      assert.equal(checkout.providerSessionId, "ch_whop_999");

      assert.equal(calls.length, 1);
      assert.equal(
        calls[0]?.url,
        "https://api.whop.com/api/v1/checkout_configurations",
      );
      assert.equal(calls[0]?.init?.method, "POST");
      const reqHeaders = new Headers(calls[0]?.init?.headers);
      assert.equal(
        reqHeaders.get("authorization"),
        "Bearer whop_api_test_key_1234567890",
      );
      assert.equal(reqHeaders.get("content-type"), "application/json");

      const sentBody = JSON.parse(String(calls[0]?.init?.body));
      assert.deepEqual(sentBody, {
        plan_id: "plan_whop_pro_yearly",
        redirect_url:
          "https://app.example.com/organisation/billing?checkout=success",
        metadata: {
          source: "paywall",
          organizationId: "org_abc",
          userId: "user_abc",
          plan: "pro",
          interval: "year",
        },
      });
    });

    it("throws HTTPException when checkout plan is unconfigured or Whop API errors", async () => {
      const adapterNoYearly = createWhopAdapter(
        makeEnv({ WHOP_PLAN_PRO_YEARLY: undefined }),
        {
          fetchImpl: async () => new Response("{}", { status: 200 }),
        },
      );
      await assert.rejects(
        () =>
          adapterNoYearly.createPlanCheckout({
            organizationId: "org_1",
            userId: "user_1",
            userEmail: "a@b.com",
            plan: "pro",
            interval: "year",
            quantity: 1,
            successUrl: "https://app.example.com/ok",
            cancelUrl: "https://app.example.com/cancel",
          }),
        (err: unknown) => err instanceof HTTPException && err.status === 400,
      );

      const adapterUpstreamFail = createWhopAdapter(makeEnv(), {
        fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
      });
      await assert.rejects(
        () =>
          adapterUpstreamFail.createPlanCheckout({
            organizationId: "org_1",
            userId: "user_1",
            userEmail: "a@b.com",
            plan: "pro",
            interval: "month",
            quantity: 1,
            successUrl: "https://app.example.com/ok",
            cancelUrl: "https://app.example.com/cancel",
          }),
        (err: unknown) => err instanceof HTTPException && err.status === 502,
      );
    });

    it("resolves customer portal via GET /memberships/{id} manage_url with clean fallbacks", async () => {
      // 1. Live manage_url returned by Whop
      const calls: string[] = [];
      const adapterWithManage = createWhopAdapter(makeEnv(), {
        fetchImpl: async (input) => {
          calls.push(String(input));
          return new Response(
            JSON.stringify({
              id: "mem_abc",
              manage_url: "https://whop.com/orders/mem_abc/manage",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      });
      const portalManaged = await adapterWithManage.createCustomerPortal({
        organizationId: "org_1",
        providerCustomerId: "user_1",
        providerSubscriptionId: "whop:mem_abc",
        returnUrl: "https://app.example.com/organisation/billing",
      });
      assert.equal(portalManaged.url, "https://whop.com/orders/mem_abc/manage");
      assert.deepEqual(calls, [
        "https://api.whop.com/api/v1/memberships/mem_abc",
      ]);

      // 2. Fallback to https://whop.com/hub/{id} when API returns 404 or no manage_url
      const adapterFallbackHub = createWhopAdapter(makeEnv(), {
        fetchImpl: async () => new Response("Not Found", { status: 404 }),
      });
      const portalHub = await adapterFallbackHub.createCustomerPortal({
        organizationId: "org_1",
        providerCustomerId: "user_1",
        providerSubscriptionId: "mem_xyz",
        returnUrl: "https://app.example.com/organisation/billing",
      });
      assert.equal(portalHub.url, "https://whop.com/hub/mem_xyz");

      // 3. Fallback to https://whop.com/orders/ when there is no membership ID
      const portalOrders = await adapterFallbackHub.createCustomerPortal({
        organizationId: "org_1",
        providerCustomerId: "user_1",
        providerSubscriptionId: null,
        returnUrl: "https://app.example.com/organisation/billing",
      });
      assert.equal(portalOrders.url, "https://whop.com/orders/");
    });
  });
});
