import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import type {
  CheckoutSession,
  PublicOrder,
  SetupChecklist,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { signLemonSqueezyWebhook } from "../../src/modules/billing/providers/lemonsqueezy.js";
import { signPaddleWebhook } from "../../src/modules/billing/providers/paddle.js";
import { signWhopWebhook } from "../../src/modules/billing/providers/whop.js";
import { testIp } from "./client-ip.js";

// biome-ignore lint/suspicious/noExplicitAny: loose JSON assertion helper in integration tests
type Json = Record<string, any>;

type RecordedFetch = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Json | null;
};

function installMockFetch(
  handler: (req: RecordedFetch) => Response | Promise<Response>,
) {
  const original = globalThis.fetch;
  const calls: RecordedFetch[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
    }
    let body: Json | null = null;
    if (typeof init?.body === "string" && init.body.length > 0) {
      try {
        body = JSON.parse(init.body) as Json;
      } catch {
        body = null;
      }
    }
    const recorded: RecordedFetch = { url, method, headers: headersObj, body };
    calls.push(recorded);
    return handler(recorded);
  }) as typeof fetch;

  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function cartCookieOf(response: Response): string | null {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith("store_cart=")) return pair;
  }
  return null;
}

const baseEnv = () => ({
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  ADMIN_PASSKEY_STEP_UP: "off",
  // Intentionally ZERO STRIPE_* environment variables.
});

async function bootstrapUsersAndOrg(
  app: ReturnType<typeof createApp>,
  db: ReturnType<typeof createDatabase>["db"],
  appOrigin: string,
  suffix: string,
) {
  const ipBase = randomInt(1, 200);
  const userIds: string[] = [];
  const orgIds: string[] = [];

  async function signup(name: string, idx: number) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: appOrigin,
        [CLIENT_IP_HEADER]: `198.51.100.${ipBase + idx}`,
      },
      body: JSON.stringify({
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as {
      user: { id: string; email: string };
    };
    userIds.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, email: result.user.email, cookie };
  }

  function call(method: string, path: string, cookie?: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: {
        origin: appOrigin,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  const admin = await signup("mor-admin", 0);
  await db
    .update(schema.user)
    .set({ role: "admin" })
    .where(eq(schema.user.id, admin.id));

  const owner = await signup("mor-owner", 1);
  const orgRes = await call(
    "POST",
    "/api/auth/organization/create",
    owner.cookie,
    {
      name: `MoR Org ${suffix}`,
      slug: `mor-org-${suffix}`,
    },
  );
  assert.equal(orgRes.status, 200, await orgRes.clone().text());
  const org = (await orgRes.json()) as { id: string; name: string };
  orgIds.push(org.id);

  return { admin, owner, org, userIds, orgIds, signup, call };
}

async function seedStoreProductAndDiscount(
  db: ReturnType<typeof createDatabase>["db"],
  suffix: string,
  discountCode?: string,
) {
  const [settingsBefore] = await db.select().from(schema.storeSettings);
  await db.delete(schema.storeSettings);
  await db.insert(schema.storeSettings).values({
    id: "store",
    currency: "GBP",
    pricesIncludeTax: true,
    promotionCodes: true,
    shippingZones: [],
  });

  const productId = `prod-mor-${suffix}`;
  const variantId = `var-mor-${suffix}`;
  await db.insert(schema.storeProducts).values({
    id: productId,
    slug: `handbook-${suffix}`,
    title: `Operator Handbook ${suffix}`,
    description: "Zero-Stripe digital edition",
    kind: "digital",
    status: "active",
    price: 5000,
    trackStock: false,
  });
  await db.insert(schema.storeVariants).values({
    id: variantId,
    productId,
    price: 5000,
    stock: 0,
    position: 0,
    available: true,
  });

  let discountId: string | null = null;
  if (discountCode) {
    discountId = `disc-mor-${suffix}`;
    await db.insert(schema.storeDiscounts).values({
      id: discountId,
      code: discountCode,
      percentOff: 20,
      currency: "GBP",
      maxRedemptions: 1,
      active: true,
      stripeCouponId: `mor_coupon_${discountCode}`,
    });
  }

  return { productId, variantId, discountId, settingsBefore };
}

test("Paddle 100% Stripe-optional E2E: setup, SaaS lifecycle, credits, gifts, store + discounts + refunds, and paid event tickets", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const webhookSecret = `pdl_ntfset_smoke_${suffix}`;
  const env = readEnvironment({
    ...baseEnv(),
    PAYMENT_PROVIDER: "paddle",
    PADDLE_ENVIRONMENT: "sandbox",
    PADDLE_API_KEY: `pdl_sdbx_apikey_${suffix}`,
    PADDLE_WEBHOOK_SECRET: webhookSecret,
    PADDLE_PRICE_PRO: "pri_pro_monthly",
    PADDLE_PRICE_PRO_YEARLY: "pri_pro_yearly",
    PADDLE_PRICE_TEAM: "pri_team_monthly",
  });

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const lastTxCustomData: Record<string, Json> = {};
  let txCounter = 0;

  const mock = installMockFetch((req) => {
    assert.ok(
      req.url.startsWith("https://sandbox-api.paddle.com/"),
      `Unexpected external call: ${req.url}`,
    );
    assert.equal(req.headers["paddle-version"], "1");

    if (req.method === "POST" && req.url.endsWith("/transactions")) {
      assert.equal(req.body?.customer_email, undefined);
      assert.equal(req.body?.checkout, undefined);
      txCounter += 1;
      const txnId = `txn_paddle_${suffix}_${txCounter}`;
      lastTxCustomData[txnId] = (req.body?.custom_data ?? {}) as Json;
      return jsonResponse({
        data: {
          id: txnId,
          status: "ready",
          checkout: {
            url: `https://sandbox-checkout.paddle.com/pay?_ptxn=${txnId}`,
          },
        },
      });
    }

    if (req.method === "POST" && req.url.includes("/portal-sessions")) {
      return jsonResponse({
        data: {
          id: `cpls_${suffix}`,
          urls: {
            general: {
              overview: `https://sandbox-customer-portal.paddle.com/cpl_${suffix}`,
            },
          },
        },
      });
    }

    if (
      req.method === "GET" &&
      req.url.includes("/transactions?customer_id=")
    ) {
      return jsonResponse({
        data: [
          {
            id: `txn_inv_paid_${suffix}`,
            invoice_number: "PDL-0001",
            status: "completed",
            currency_code: "GBP",
            created_at: "2026-12-01T10:00:00.000Z",
            details: { totals: { total: "2900", currency_code: "GBP" } },
          },
          {
            id: `txn_inv_open_${suffix}`,
            invoice_number: "PDL-0002",
            status: "billed",
            currency_code: "GBP",
            created_at: "2026-12-10T10:00:00.000Z",
            checkout: {
              url: `https://sandbox-checkout.paddle.com/pay?_ptxn=txn_inv_open_${suffix}`,
            },
            details: { totals: { total: "2900", currency_code: "GBP" } },
          },
        ],
      });
    }

    if (
      req.method === "GET" &&
      req.url.includes(`/subscriptions/sub_pdl_${suffix}`)
    ) {
      return jsonResponse({
        data: {
          id: `sub_pdl_${suffix}`,
          status: "active",
          items: [
            {
              status: "active",
              quantity: 1,
              price: { id: "pri_pro_monthly" },
            },
            {
              status: "active",
              quantity: 2,
              price: { id: "pri_addon_storage" },
            },
          ],
        },
      });
    }

    if (
      req.method === "PATCH" &&
      req.url.includes(`/subscriptions/sub_pdl_${suffix}`)
    ) {
      return jsonResponse({ data: { id: `sub_pdl_${suffix}` } });
    }

    if (
      req.method === "POST" &&
      req.url.includes(`/subscriptions/sub_pdl_${suffix}/pause`)
    ) {
      assert.equal(req.body?.effective_from, "next_billing_period");
      assert.equal(typeof req.body?.resume_at, "string");
      return jsonResponse({
        data: { id: `sub_pdl_${suffix}`, status: "paused" },
      });
    }

    if (req.method === "GET" && /\/transactions\/txn_/.test(req.url)) {
      return jsonResponse({
        data: {
          id: req.url.split("/").pop(),
          details: {
            line_items: [
              {
                id: `txnitm_${suffix}_1`,
                totals: { total: "4000" },
              },
            ],
          },
        },
      });
    }

    if (req.method === "POST" && req.url.endsWith("/adjustments")) {
      return jsonResponse({
        data: {
          id: `adj_${suffix}_${mock.calls.length}`,
          status: "approved",
          totals: {
            total:
              req.body?.type === "partial"
                ? String(req.body?.items?.[0]?.amount ?? "1000")
                : "4000",
          },
        },
      });
    }

    return jsonResponse({ error: { detail: "Unhandled mock route" } }, 404);
  });

  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const userIds: string[] = [];
  const orgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdGiftIds: string[] = [];
  let seeded: Awaited<ReturnType<typeof seedStoreProductAndDiscount>> | null =
    null;

  async function sendPaddleWebhook(payload: Json) {
    const raw = JSON.stringify(payload);
    return app.request("/api/billing/webhooks/paddle", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "paddle-signature": signPaddleWebhook(raw, webhookSecret),
      },
      body: raw,
    });
  }

  try {
    const boot = await bootstrapUsersAndOrg(app, db, env.APP_ORIGIN, suffix);
    userIds.push(...boot.userIds);
    orgIds.push(...boot.orgIds);
    const { admin, owner, org, call } = boot;
    const discountCode = `SAVE20${suffix.slice(0, 4).toUpperCase()}`;
    seeded = await seedStoreProductAndDiscount(db, suffix, discountCode);

    // 1. Setup & Admin Provider Overview (ZERO Stripe keys!)
    const setupRes = await call("GET", "/api/admin/setup", admin.cookie);
    assert.equal(setupRes.status, 200, await setupRes.clone().text());
    const checklist = (await setupRes.json()) as SetupChecklist;
    const billingItem = checklist.items.find((i) => i.id === "stripe");
    const storeItem = checklist.items.find((i) => i.id === "store-checkout");
    assert.equal(billingItem?.status, "done");
    assert.match(billingItem?.title ?? "", /Paddle/);
    assert.match(billingItem?.detail ?? "", /Stripe not required/);
    assert.match(storeItem?.detail ?? "", /^On, hosted via Paddle/);

    const providersRes = await call(
      "GET",
      "/api/admin/subscriptions/providers",
      admin.cookie,
    );
    assert.equal(providersRes.status, 200);
    const providersJson = (await providersRes.json()) as Json;
    assert.equal(providersJson.activeProvider, "paddle");
    assert.equal(providersJson.merchantOfRecordActive, true);

    // 2. SaaS Subscription Checkout -> Signed Webhook -> Yearly -> Pause -> Portal -> Invoices
    const billingPath = `/api/organizations/${org.id}/billing`;
    const summaryBefore = (await (
      await call("GET", billingPath, owner.cookie)
    ).json()) as Json;
    assert.equal(summaryBefore.enabled, true);
    assert.equal(summaryBefore.provider, "paddle");
    assert.equal(summaryBefore.providerName, "Paddle");
    assert.deepEqual(summaryBefore.purchasable, ["pro", "team"]);

    const subCheckoutRes = await call(
      "POST",
      `${billingPath}/checkout`,
      owner.cookie,
      { plan: "pro", interval: "month" },
    );
    assert.equal(
      subCheckoutRes.status,
      200,
      await subCheckoutRes.clone().text(),
    );
    const subCheckout = (await subCheckoutRes.json()) as { url: string };
    assert.match(subCheckout.url, /^https:\/\/sandbox-checkout\.paddle\.com\//);

    // Forged webhook rejected with 401.
    const forgedRes = await app.request("/api/billing/webhooks/paddle", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "paddle-signature": signPaddleWebhook("{}", "wrong_secret"),
      },
      body: "{}",
    });
    assert.equal(forgedRes.status, 401);

    const subWebhookPayload: Json = {
      event_id: `evt_pdl_sub_${suffix}`,
      event_type: "subscription.created",
      occurred_at: new Date().toISOString(),
      data: {
        id: `sub_pdl_${suffix}`,
        customer_id: `ctm_pdl_${suffix}`,
        status: "active",
        currency_code: "GBP",
        current_billing_period: {
          starts_at: new Date().toISOString(),
          ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        },
        custom_data: {
          organizationId: org.id,
          userId: owner.id,
          plan: "pro",
          interval: "month",
        },
        items: [
          {
            quantity: 1,
            price: {
              id: "pri_pro_monthly",
              unit_price: { amount: "2900", currency_code: "GBP" },
              billing_cycle: { interval: "month", frequency: 1 },
            },
          },
        ],
      },
    };
    const subDelivered1 = await sendPaddleWebhook(subWebhookPayload);
    assert.equal(subDelivered1.status, 200, await subDelivered1.clone().text());
    assert.equal(((await subDelivered1.json()) as Json).duplicate, false);

    // Duplicate webhook deduplicates cleanly.
    const subDelivered2 = await sendPaddleWebhook(subWebhookPayload);
    assert.equal(subDelivered2.status, 200);
    assert.equal(((await subDelivered2.json()) as Json).duplicate, true);

    const summaryAfter = (await (
      await call("GET", billingPath, owner.cookie)
    ).json()) as Json;
    assert.equal(summaryAfter.plan, "pro");
    assert.equal(summaryAfter.subscription?.status, "active");

    // Switch to yearly preserves add-on items.
    const yearlyRes = await call(
      "POST",
      `${billingPath}/yearly`,
      owner.cookie,
      {},
    );
    assert.equal(yearlyRes.status, 202, await yearlyRes.clone().text());
    const patchCall = mock.calls.find(
      (c) =>
        c.method === "PATCH" &&
        c.url.includes(`/subscriptions/sub_pdl_${suffix}`),
    );
    assert.deepEqual(patchCall?.body?.items, [
      { price_id: "pri_pro_yearly", quantity: 1 },
      { price_id: "pri_addon_storage", quantity: 2 },
    ]);

    // Pause subscription via retention action.
    const pauseRes = await call(
      "POST",
      `${billingPath}/retention`,
      owner.cookie,
      { action: "pause", reason: "too_expensive" },
    );
    assert.equal(pauseRes.status, 200, await pauseRes.clone().text());

    // Customer portal + invoices (verifying billed -> open with amountPaid=0).
    const portalRes = await call(
      "POST",
      `${billingPath}/portal`,
      owner.cookie,
      {},
    );
    assert.equal(portalRes.status, 200, await portalRes.clone().text());
    assert.match(
      ((await portalRes.json()) as Json).url,
      /^https:\/\/sandbox-customer-portal\.paddle\.com\//,
    );

    const invoicesRes = await call(
      "GET",
      `${billingPath}/invoices`,
      owner.cookie,
    );
    assert.equal(invoicesRes.status, 200, await invoicesRes.clone().text());
    const invoicesJson = (await invoicesRes.json()) as {
      invoices: Array<{ id: string; status: string; amountPaid: number }>;
    };
    const openInv = invoicesJson.invoices.find(
      (i) => i.id === `txn_inv_open_${suffix}`,
    );
    assert.equal(openInv?.status, "open");
    assert.equal(openInv?.amountPaid, 0);

    // 3. Credits Top-up -> transaction.paid ignored -> transaction.completed credits wallet
    const creditBefore = (await (
      await call("GET", `/api/organizations/${org.id}/credits`, owner.cookie)
    ).json()) as Json;
    assert.equal(creditBefore.topUpConfigured, true);
    const balanceBefore = creditBefore.balance as number;

    const topUpRes = await call(
      "POST",
      `/api/organizations/${org.id}/credits/topup`,
      owner.cookie,
      { packId: "pack_2500" },
    );
    assert.equal(topUpRes.status, 200, await topUpRes.clone().text());
    const topUpUrl = ((await topUpRes.json()) as { url: string }).url;
    const topUpTxnId = new URL(topUpUrl).searchParams.get("_ptxn") ?? "";
    assert.ok(topUpTxnId);

    // transaction.paid must be ignored so credits aren't double-granted.
    const paidIgnored = await sendPaddleWebhook({
      event_id: `evt_pdl_paid_ignored_${suffix}`,
      event_type: "transaction.paid",
      occurred_at: new Date().toISOString(),
      data: {
        id: topUpTxnId,
        currency_code: "GBP",
        custom_data: lastTxCustomData[topUpTxnId],
        details: { totals: { total: "4000", currency_code: "GBP" } },
      },
    });
    assert.equal(paidIgnored.status, 200);
    assert.ok(((await paidIgnored.json()) as Json).ignoredReason);

    const completedTopUp = await sendPaddleWebhook({
      event_id: `evt_pdl_topup_done_${suffix}`,
      event_type: "transaction.completed",
      occurred_at: new Date().toISOString(),
      data: {
        id: topUpTxnId,
        customer_id: `ctm_pdl_${suffix}`,
        currency_code: "GBP",
        custom_data: lastTxCustomData[topUpTxnId],
        details: { totals: { total: "4000", currency_code: "GBP" } },
      },
    });
    assert.equal(
      completedTopUp.status,
      200,
      await completedTopUp.clone().text(),
    );
    const creditAfter = (await (
      await call("GET", `/api/organizations/${org.id}/credits`, owner.cookie)
    ).json()) as Json;
    assert.equal(creditAfter.balance, balanceBefore + 2500);

    // 4. Store Cart + 20% Discount + Hosted Checkout + /checkout/session/:id + Partial & Full Refunds
    const addRes = await call("POST", "/api/store/cart/items", undefined, {
      variantId: seeded.variantId,
      quantity: 1,
    });
    assert.equal(addRes.status, 200, await addRes.clone().text());
    const cartCookie = cartCookieOf(addRes);
    assert.ok(cartCookie);

    const promoRes = await call("PUT", "/api/store/cart/discount", cartCookie, {
      code: discountCode,
    });
    assert.equal(promoRes.status, 200, await promoRes.clone().text());

    const checkoutInfo = (await (
      await call("GET", "/api/store/checkout")
    ).json()) as Json;
    assert.equal(checkoutInfo.enabled, true);
    assert.equal(checkoutInfo.mode, "hosted");
    assert.equal(checkoutInfo.provider, "paddle");
    assert.equal(checkoutInfo.publishableKey, null);

    const storeCheckoutRes = await call(
      "POST",
      "/api/store/checkout",
      cartCookie,
      {},
    );
    assert.equal(
      storeCheckoutRes.status,
      200,
      await storeCheckoutRes.clone().text(),
    );
    const storeSession = (await storeCheckoutRes.json()) as CheckoutSession;
    createdOrderIds.push(storeSession.orderId);
    assert.ok(
      storeSession.checkoutUrl?.startsWith(
        "https://sandbox-checkout.paddle.com/",
      ),
    );

    const storeTxnId =
      new URL(storeSession.checkoutUrl ?? "").searchParams.get("_ptxn") ?? "";
    const storeCustom = lastTxCustomData[storeTxnId];
    assert.ok(storeCustom);
    assert.equal(storeCustom.storeOrderId, storeSession.orderId);
    assert.equal(storeCustom.storeDiscountCode, discountCode);
    assert.equal(storeCustom.storeDiscountAmount, "1000");
    assert.ok(
      typeof storeCustom.storeSessionId === "string" &&
        storeCustom.storeSessionId.startsWith("paddle:ord_"),
    );
    assert.ok(
      !String(storeCustom.successUrl).includes("{CHECKOUT_SESSION_ID}"),
      "returnUrl placeholder must be substituted",
    );

    // Verify exact penny-discounted line item sent to Paddle (5000 - 20% = 4000).
    const storeTxCall = [...mock.calls]
      .reverse()
      .find(
        (c) =>
          c.method === "POST" &&
          c.url.endsWith("/transactions") &&
          c.body?.custom_data?.storeOrderId === storeSession.orderId,
      );
    assert.equal(
      storeTxCall?.body?.items?.[0]?.price?.unit_price?.amount,
      "4000",
    );
    assert.equal(
      storeTxCall?.body?.items?.[0]?.price?.product?.tax_category,
      "standard",
    );

    // Deliver signed transaction.completed webhook for store order.
    const storePaidRes = await sendPaddleWebhook({
      event_id: `evt_pdl_store_paid_${suffix}`,
      event_type: "transaction.completed",
      occurred_at: new Date().toISOString(),
      data: {
        id: storeTxnId,
        customer_id: `ctm_buyer_${suffix}`,
        currency_code: "GBP",
        custom_data: storeCustom,
        details: { totals: { total: "4000", currency_code: "GBP" } },
      },
    });
    assert.equal(storePaidRes.status, 200, await storePaidRes.clone().text());

    // Buyer returns to /checkout/complete -> GET /api/store/orders/session/:id MUST return 200!
    const completeRes = await call(
      "GET",
      `/api/store/orders/session/${encodeURIComponent(String(storeCustom.storeSessionId))}`,
    );
    assert.equal(completeRes.status, 200, await completeRes.clone().text());
    const publicOrder = (await completeRes.json()) as PublicOrder;
    assert.equal(publicOrder.status, "paid");
    assert.equal(publicOrder.subtotal, 5000);
    assert.equal(publicOrder.discount, 1000);
    assert.equal(publicOrder.total, 4000);

    // Verify promotionCodes was persisted on the hosted order AND maxRedemptions=1 now blocks reuse!
    const [paidOrderRow] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, storeSession.orderId));
    assert.deepEqual(paidOrderRow?.promotionCodes, [discountCode]);

    const secondCartRes = await call(
      "POST",
      "/api/store/cart/items",
      undefined,
      { variantId: seeded.variantId, quantity: 1 },
    );
    const secondCartCookie = cartCookieOf(secondCartRes);
    assert.ok(secondCartCookie);
    const exhaustedPromoRes = await call(
      "PUT",
      "/api/store/cart/discount",
      secondCartCookie,
      { code: discountCode },
    );
    assert.equal(
      exhaustedPromoRes.status,
      400,
      "maxRedemptions=1 must block second use after hosted order completes",
    );

    // Admin order view must NOT fabricate a Stripe dashboard URL for Paddle txn IDs.
    const adminOrderRes = await call(
      "GET",
      `/api/admin/store/orders/${storeSession.orderId}`,
      admin.cookie,
    );
    assert.equal(adminOrderRes.status, 200);
    const adminOrder = (await adminOrderRes.json()) as Json;
    assert.equal(adminOrder.payment?.stripeUrl, null);

    // Admin triggers PARTIAL refund (£10.00 = 1000p) -> allocates txnitm_... via GET /transactions/:id
    const partialRefundRes = await call(
      "POST",
      `/api/admin/store/orders/${storeSession.orderId}/refund`,
      admin.cookie,
      { amount: 1000, note: "Partial goodwill refund", key: "pdl-ref-1" },
    );
    assert.equal(
      partialRefundRes.status,
      200,
      await partialRefundRes.clone().text(),
    );
    const adjCall = [...mock.calls]
      .reverse()
      .find((c) => c.method === "POST" && c.url.endsWith("/adjustments"));
    assert.equal(adjCall?.body?.type, "partial");
    assert.deepEqual(adjCall?.body?.items, [
      { item_id: `txnitm_${suffix}_1`, type: "partial", amount: "1000" },
    ]);

    // Pending adjustment webhook must be ignored.
    const pendingAdj = await sendPaddleWebhook({
      event_id: `evt_pdl_adj_pending_${suffix}`,
      event_type: "adjustment.created",
      occurred_at: new Date().toISOString(),
      data: {
        id: `adj_partial_${suffix}`,
        action: "refund",
        status: "pending_approval",
        type: "partial",
        transaction_id: storeTxnId,
        totals: { total: "-1000", currency_code: "GBP" },
      },
    });
    assert.equal(pendingAdj.status, 200);
    assert.ok(((await pendingAdj.json()) as Json).ignoredReason);

    // Approved partial adjustment sets status to partially_refunded (does not revoke full order).
    const approvedPartialAdj = await sendPaddleWebhook({
      event_id: `evt_pdl_adj_partial_${suffix}`,
      event_type: "adjustment.updated",
      occurred_at: new Date().toISOString(),
      data: {
        id: `adj_partial_${suffix}`,
        action: "refund",
        status: "approved",
        type: "partial",
        transaction_id: storeTxnId,
        totals: { total: "-1000", currency_code: "GBP" },
      },
    });
    assert.equal(approvedPartialAdj.status, 200);
    const [afterPartial] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, storeSession.orderId));
    assert.equal(afterPartial?.status, "partially_refunded");
    assert.equal(afterPartial?.amountRefunded, 1000);

    // Full adjustment completes refund.
    const approvedFullAdj = await sendPaddleWebhook({
      event_id: `evt_pdl_adj_full_${suffix}`,
      event_type: "adjustment.updated",
      occurred_at: new Date().toISOString(),
      data: {
        id: `adj_full_${suffix}`,
        action: "refund",
        status: "approved",
        type: "full",
        transaction_id: storeTxnId,
        totals: { total: "-4000", currency_code: "GBP" },
      },
    });
    assert.equal(approvedFullAdj.status, 200);
    const [afterFull] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, storeSession.orderId));
    assert.equal(afterFull?.status, "refunded");

    // 5. Gifts Checkout & Fulfillment via Paddle (zero Stripe)
    const giftRes = await call("POST", "/api/gifts/checkout", owner.cookie, {
      plan: "pro",
      months: 3,
      recipientEmail: `gift-friend-${suffix}@example.com`,
      fromName: "Doug",
    });
    assert.equal(giftRes.status, 200, await giftRes.clone().text());
    const giftUrl = ((await giftRes.json()) as { url: string }).url;
    const giftTxnId = new URL(giftUrl).searchParams.get("_ptxn") ?? "";
    const giftCustom = lastTxCustomData[giftTxnId];
    assert.ok(giftCustom?.giftId);
    createdGiftIds.push(String(giftCustom.giftId));

    const giftPaidRes = await sendPaddleWebhook({
      event_id: `evt_pdl_gift_${suffix}`,
      event_type: "transaction.completed",
      occurred_at: new Date().toISOString(),
      data: {
        id: giftTxnId,
        currency_code: "GBP",
        custom_data: giftCustom,
        details: { totals: { total: "8700", currency_code: "GBP" } },
      },
    });
    assert.equal(giftPaidRes.status, 200, await giftPaidRes.clone().text());
    const [giftRow] = await db
      .select()
      .from(schema.gifts)
      .where(eq(schema.gifts.id, String(giftCustom.giftId)));
    assert.equal(giftRow?.status, "paid");

    // 6. Paid Event Tickets via Paddle Hosted Checkout (zero Stripe!)
    const eventSlug = `mor-conf-${suffix}`;
    const evRes = await call(
      "POST",
      "/api/admin/community/events",
      admin.cookie,
      {
        audience: "anyone",
        slug: eventSlug,
        title: `Zero-Stripe Conf ${suffix}`,
        summary: "Live smoke test",
        startsAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        endsAt: new Date(
          Date.now() + 10 * 86_400_000 + 7_200_000,
        ).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 20,
      },
    );
    assert.equal(evRes.status, 201, await evRes.clone().text());
    const ev = (await evRes.json()) as { id: string };
    createdEventIds.push(ev.id);

    const tierRes = await call(
      "PUT",
      `/api/admin/events/${ev.id}/tickets`,
      admin.cookie,
      {
        baseUpdatedAt: null,
        tiers: [
          {
            name: "VIP Pass",
            price: 2500,
            capacity: 10,
            maxPerOrder: 2,
          },
        ],
      },
    );
    assert.equal(tierRes.status, 200, await tierRes.clone().text());
    const savedTiers = ((await tierRes.json()) as Json).tiers as Array<{
      id: string;
    }>;
    const vipTierId = savedTiers[0]?.id;
    assert.ok(vipTierId);

    const ticketCheckoutRes = await call(
      "POST",
      `/api/events/${eventSlug}/checkout`,
      undefined,
      {
        elapsedMs: 8000,
        buyer: {
          name: "Ada Lovelace",
          email: `ada-${suffix}@example.com`,
        },
        lines: [{ tierId: vipTierId, quantity: 1 }],
      },
    );
    assert.equal(
      ticketCheckoutRes.status,
      200,
      await ticketCheckoutRes.clone().text(),
    );
    const ticketCheckout = (await ticketCheckoutRes.json()) as Json;
    assert.equal(ticketCheckout.kind, "pay");
    assert.match(
      ticketCheckout.checkoutUrl,
      /^https:\/\/sandbox-checkout\.paddle\.com\//,
    );
    createdOrderIds.push(ticketCheckout.orderId);

    const ticketTxnId =
      new URL(ticketCheckout.checkoutUrl).searchParams.get("_ptxn") ?? "";
    const ticketPaidRes = await sendPaddleWebhook({
      event_id: `evt_pdl_ticket_${suffix}`,
      event_type: "transaction.completed",
      occurred_at: new Date().toISOString(),
      data: {
        id: ticketTxnId,
        currency_code: "GBP",
        custom_data: lastTxCustomData[ticketTxnId],
        details: { totals: { total: "2500", currency_code: "GBP" } },
      },
    });
    assert.equal(ticketPaidRes.status, 200, await ticketPaidRes.clone().text());

    const tickets = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.orderId, ticketCheckout.orderId));
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0]?.status, "valid");
  } finally {
    mock.restore();
    if (createdOrderIds.length > 0) {
      await db
        .delete(schema.eventTickets)
        .where(inArray(schema.eventTickets.orderId, createdOrderIds));
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, createdOrderIds));
    }
    if (createdEventIds.length > 0) {
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, createdEventIds));
    }
    if (createdGiftIds.length > 0) {
      await db
        .delete(schema.gifts)
        .where(inArray(schema.gifts.id, createdGiftIds));
    }
    if (seeded) {
      if (seeded.discountId) {
        await db
          .delete(schema.storeDiscounts)
          .where(eq(schema.storeDiscounts.id, seeded.discountId));
      }
      await db
        .delete(schema.storeProducts)
        .where(eq(schema.storeProducts.id, seeded.productId));
      if (seeded.settingsBefore) {
        await db.delete(schema.storeSettings);
        await db.insert(schema.storeSettings).values(seeded.settingsBefore);
      }
    }
    if (orgIds.length > 0) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    }
    if (userIds.length > 0) {
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    }
    await pool.end();
  }
});

test("Lemon Squeezy 100% Stripe-optional E2E: static webhook_id dedupe, cancel grace period, dedicated one-time variant, and store refund", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const webhookSecret = `ls_whsec_smoke_${suffix}`;
  const env = readEnvironment({
    ...baseEnv(),
    PAYMENT_PROVIDER: "lemonsqueezy",
    LEMONSQUEEZY_API_KEY: `ls_api_smoke_${suffix}`,
    LEMONSQUEEZY_STORE_ID: "424242",
    LEMONSQUEEZY_WEBHOOK_SECRET: webhookSecret,
    LEMONSQUEEZY_VARIANT_PRO: "9001",
    LEMONSQUEEZY_VARIANT_TEAM: "9002",
    LEMONSQUEEZY_ONETIME_VARIANT_ID: "9999",
  });

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const checkoutPayloads: Array<{
    id: string;
    variantId: string;
    custom: Json;
  }> = [];

  const mock = installMockFetch((req) => {
    assert.ok(
      req.url.startsWith("https://api.lemonsqueezy.com/v1/"),
      `Unexpected external call: ${req.url}`,
    );
    if (req.method === "POST" && req.url.endsWith("/checkouts")) {
      const id = `ls_chk_${suffix}_${checkoutPayloads.length + 1}`;
      const variantId = String(
        req.body?.data?.relationships?.variant?.data?.id ?? "",
      );
      const custom = (req.body?.data?.attributes?.checkout_data?.custom ??
        {}) as Json;
      checkoutPayloads.push({ id, variantId, custom });
      return jsonResponse({
        data: {
          id,
          type: "checkouts",
          attributes: {
            url: `https://withseismic.lemonsqueezy.com/checkout/custom/${id}`,
          },
        },
      });
    }
    if (req.method === "POST" && /\/orders\/[^/]+\/refund$/.test(req.url)) {
      assert.equal(req.body?.data?.type, "orders");
      return jsonResponse({
        data: {
          id: req.body?.data?.id ?? "ord_ls_1",
          type: "orders",
          attributes: {
            status: "refunded",
            refunded_amount: req.body?.data?.attributes?.amount ?? 5000,
            total: 5000,
          },
        },
      });
    }
    return jsonResponse({ errors: [{ title: "Not mocked" }] }, 404);
  });

  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const userIds: string[] = [];
  const orgIds: string[] = [];
  const createdOrderIds: string[] = [];
  let seeded: Awaited<ReturnType<typeof seedStoreProductAndDiscount>> | null =
    null;

  async function sendLsWebhook(payload: Json) {
    const raw = JSON.stringify(payload);
    return app.request("/api/billing/webhooks/lemonsqueezy", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature": signLemonSqueezyWebhook(raw, webhookSecret),
      },
      body: raw,
    });
  }

  try {
    const boot = await bootstrapUsersAndOrg(app, db, env.APP_ORIGIN, suffix);
    userIds.push(...boot.userIds);
    orgIds.push(...boot.orgIds);
    const { admin, owner, org, call } = boot;
    seeded = await seedStoreProductAndDiscount(db, suffix);

    // 1. Setup reports Lemon Squeezy ready + store hosted via Lemon Squeezy.
    const setupRes = await call("GET", "/api/admin/setup", admin.cookie);
    const checklist = (await setupRes.json()) as SetupChecklist;
    assert.match(
      checklist.items.find((i) => i.id === "store-checkout")?.detail ?? "",
      /^On, hosted via Lemon Squeezy/,
    );

    // 2. Two consecutive webhooks sharing the SAME static meta.webhook_id both succeed!
    const staticEndpointUuid = "static-ls-endpoint-uuid-1111";
    const futureEndsAt = new Date(Date.now() + 14 * 86_400_000).toISOString();

    const subCreated = await sendLsWebhook({
      meta: {
        event_name: "subscription_created",
        webhook_id: staticEndpointUuid,
        custom_data: {
          organization_id: org.id,
          user_id: owner.id,
          plan: "pro",
          interval: "month",
        },
      },
      data: {
        id: `ls_sub_${suffix}`,
        attributes: {
          customer_id: 777001,
          variant_id: 9001,
          status: "active",
          currency: "GBP",
          total: 2900,
          renews_at: futureEndsAt,
          updated_at: "2026-12-12T10:00:00.000Z",
        },
      },
    });
    assert.equal(subCreated.status, 200, await subCreated.clone().text());
    assert.equal(((await subCreated.json()) as Json).duplicate, false);

    // Cancel enters grace period (still active + cancelAtPeriodEnd=true) even with same meta.webhook_id!
    const subCancelled = await sendLsWebhook({
      meta: {
        event_name: "subscription_cancelled",
        webhook_id: staticEndpointUuid,
        custom_data: {
          organization_id: org.id,
          user_id: owner.id,
        },
      },
      data: {
        id: `ls_sub_${suffix}`,
        attributes: {
          customer_id: 777001,
          variant_id: 9001,
          status: "cancelled",
          cancelled: true,
          ends_at: futureEndsAt,
          updated_at: "2026-12-12T10:05:00.000Z",
        },
      },
    });
    assert.equal(subCancelled.status, 200, await subCancelled.clone().text());
    assert.equal(((await subCancelled.json()) as Json).duplicate, false);

    const graceBilling = (await (
      await call("GET", `/api/organizations/${org.id}/billing`, owner.cookie)
    ).json()) as Json;
    assert.equal(graceBilling.plan, "pro");
    assert.equal(graceBilling.subscription?.status, "active");
    assert.equal(graceBilling.subscription?.cancelAtPeriodEnd, true);

    // subscription_expired terminates access.
    const subExpired = await sendLsWebhook({
      meta: {
        event_name: "subscription_expired",
        webhook_id: staticEndpointUuid,
        custom_data: { organization_id: org.id },
      },
      data: {
        id: `ls_sub_${suffix}`,
        attributes: {
          customer_id: 777001,
          variant_id: 9001,
          status: "expired",
          ends_at: new Date(Date.now() - 1000).toISOString(),
          updated_at: "2026-12-12T10:10:00.000Z",
        },
      },
    });
    assert.equal(subExpired.status, 200);
    const expiredBilling = (await (
      await call("GET", `/api/organizations/${org.id}/billing`, owner.cookie)
    ).json()) as Json;
    assert.equal(expiredBilling.plan, "free");

    // 3. Credits top-up uses dedicated LEMONSQUEEZY_ONETIME_VARIANT_ID (9999), never 9001!
    const creditBefore = (await (
      await call("GET", `/api/organizations/${org.id}/credits`, owner.cookie)
    ).json()) as Json;
    const topUpRes = await call(
      "POST",
      `/api/organizations/${org.id}/credits/topup`,
      owner.cookie,
      { packId: "pack_500" },
    );
    assert.equal(topUpRes.status, 200, await topUpRes.clone().text());
    const topUpCheckout = checkoutPayloads.at(-1);
    assert.equal(topUpCheckout?.variantId, "9999");

    // Unpaid order_created is ignored.
    const unpaidOrder = await sendLsWebhook({
      meta: {
        event_name: "order_created",
        webhook_id: staticEndpointUuid,
        custom_data: topUpCheckout?.custom,
      },
      data: {
        id: `ls_ord_unpaid_${suffix}`,
        attributes: {
          status: "pending",
          currency: "GBP",
          total: 1000,
        },
      },
    });
    assert.equal(unpaidOrder.status, 200);
    assert.ok(((await unpaidOrder.json()) as Json).ignoredReason);

    // Paid order_created credits 500 credits.
    const paidTopUp = await sendLsWebhook({
      meta: {
        event_name: "order_created",
        webhook_id: staticEndpointUuid,
        custom_data: topUpCheckout?.custom,
      },
      data: {
        id: `ls_ord_topup_${suffix}`,
        attributes: {
          status: "paid",
          currency: "GBP",
          total: 1000,
          first_order_item: { variant_id: 9999 },
        },
      },
    });
    assert.equal(paidTopUp.status, 200);
    const creditAfter = (await (
      await call("GET", `/api/organizations/${org.id}/credits`, owner.cookie)
    ).json()) as Json;
    assert.equal(creditAfter.balance, (creditBefore.balance as number) + 500);

    // 4. Store checkout -> paid webhook -> /session/:id 200 -> admin refund via JSON:API
    const addRes = await call("POST", "/api/store/cart/items", undefined, {
      variantId: seeded.variantId,
      quantity: 1,
    });
    const cartCookie = cartCookieOf(addRes);
    assert.ok(cartCookie);
    const chkRes = await call("POST", "/api/store/checkout", cartCookie, {});
    assert.equal(chkRes.status, 200, await chkRes.clone().text());
    const session = (await chkRes.json()) as CheckoutSession;
    createdOrderIds.push(session.orderId);
    const storeCheckout = checkoutPayloads.at(-1);
    assert.equal(storeCheckout?.variantId, "9999");

    const storePaid = await sendLsWebhook({
      meta: {
        event_name: "order_created",
        webhook_id: staticEndpointUuid,
        custom_data: storeCheckout?.custom,
      },
      data: {
        id: `ls_ord_store_${suffix}`,
        attributes: {
          status: "paid",
          currency: "GBP",
          total: 5000,
          first_order_item: { variant_id: 9999 },
        },
      },
    });
    assert.equal(storePaid.status, 200);

    const completeRes = await call(
      "GET",
      `/api/store/orders/session/${encodeURIComponent(String(storeCheckout?.custom.storeSessionId))}`,
    );
    assert.equal(completeRes.status, 200, await completeRes.clone().text());
    assert.equal(((await completeRes.json()) as PublicOrder).status, "paid");

    const refundRes = await call(
      "POST",
      `/api/admin/store/orders/${session.orderId}/refund`,
      admin.cookie,
      { amount: 2500, note: "Partial LS refund", key: "ls-ref-1" },
    );
    assert.equal(refundRes.status, 200, await refundRes.clone().text());
    const lsRefundCall = mock.calls.find(
      (c) =>
        c.method === "POST" &&
        c.url.endsWith(`/orders/ls_ord_store_${suffix}/refund`),
    );
    assert.equal(lsRefundCall?.body?.data?.attributes?.amount, 2500);
  } finally {
    mock.restore();
    if (createdOrderIds.length > 0) {
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, createdOrderIds));
    }
    if (seeded) {
      await db
        .delete(schema.storeProducts)
        .where(eq(schema.storeProducts.id, seeded.productId));
      if (seeded.settingsBefore) {
        await db.delete(schema.storeSettings);
        await db.insert(schema.storeSettings).values(seeded.settingsBefore);
      }
    }
    if (orgIds.length > 0) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    }
    if (userIds.length > 0) {
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    }
    await pool.end();
  }
});

test("Whop 100% Stripe-optional E2E: v1 API, Standard Webhooks, pause ISO resumes_at, inline one-time plan, and partial/full refunds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const webhookSecret = `whsec_${Buffer.from(`whop_secret_${suffix}`).toString("base64")}`;
  const env = readEnvironment({
    ...baseEnv(),
    PAYMENT_PROVIDER: "whop",
    WHOP_API_KEY: `whop_api_smoke_${suffix}`,
    WHOP_COMPANY_ID: `biz_smoke_${suffix}`,
    WHOP_WEBHOOK_SECRET: webhookSecret,
    WHOP_PLAN_PRO: "plan_whop_pro",
    WHOP_PLAN_TEAM: "plan_whop_team",
  });

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const checkoutMeta: Json[] = [];
  const mock = installMockFetch((req) => {
    assert.ok(
      req.url.startsWith("https://api.whop.com/api/v1/"),
      `Expected Whop v1 API URL, got: ${req.url}`,
    );
    if (req.method === "POST" && req.url.endsWith("/checkout_configurations")) {
      checkoutMeta.push((req.body?.metadata ?? {}) as Json);
      const id = `ch_${suffix}_${checkoutMeta.length}`;
      return jsonResponse({
        id,
        purchase_url: `https://whop.com/checkout/${id}`,
      });
    }
    if (req.method === "POST" && /\/memberships\/[^/]+\/pause$/.test(req.url)) {
      assert.equal(req.body?.void_payments, true);
      assert.equal(typeof req.body?.resumes_at, "string");
      assert.equal(req.body?.resume_at, undefined);
      return jsonResponse({ id: `mem_whop_${suffix}`, status: "paused" });
    }
    if (req.method === "POST" && /\/payments\/[^/]+\/refund$/.test(req.url)) {
      return jsonResponse({
        id: `pay_whop_${suffix}`,
        status: "refunded",
        currency: "gbp",
        refunded_amount: req.body?.partial_amount ?? 50,
      });
    }
    return jsonResponse({ error: "Not mocked" }, 404);
  });

  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const userIds: string[] = [];
  const orgIds: string[] = [];
  const createdOrderIds: string[] = [];
  let seeded: Awaited<ReturnType<typeof seedStoreProductAndDiscount>> | null =
    null;

  async function sendWhopWebhook(payload: Json, timestampSec?: number) {
    const raw = JSON.stringify(payload);
    const sigHeaders = signWhopWebhook(raw, webhookSecret, { timestampSec });
    return app.request("/api/billing/webhooks/whop", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...sigHeaders,
      },
      body: raw,
    });
  }

  try {
    const boot = await bootstrapUsersAndOrg(app, db, env.APP_ORIGIN, suffix);
    userIds.push(...boot.userIds);
    orgIds.push(...boot.orgIds);
    const { admin, owner, org, call } = boot;
    seeded = await seedStoreProductAndDiscount(db, suffix);

    // 1. Setup confirms Whop ready + store hosted via Whop.
    const setupRes = await call("GET", "/api/admin/setup", admin.cookie);
    const checklist = (await setupRes.json()) as SetupChecklist;
    assert.match(
      checklist.items.find((i) => i.id === "store-checkout")?.detail ?? "",
      /^On, hosted via Whop/,
    );

    // 2. Plan checkout sends plan_id without top-level company_id.
    const subChkRes = await call(
      "POST",
      `/api/organizations/${org.id}/billing/checkout`,
      owner.cookie,
      { plan: "pro" },
    );
    assert.equal(subChkRes.status, 200, await subChkRes.clone().text());
    const planCall = mock.calls.find(
      (c) =>
        c.method === "POST" &&
        c.url.endsWith("/checkout_configurations") &&
        c.body?.plan_id === "plan_whop_pro",
    );
    assert.ok(planCall);
    assert.equal(planCall.body?.company_id, undefined);

    // Expired replay timestamp rejected with 401.
    const staleRes = await sendWhopWebhook(
      { type: "membership.activated", data: { id: "mem_stale" } },
      Math.floor(Date.now() / 1000) - 600,
    );
    assert.equal(staleRes.status, 401);

    // Valid Standard Webhooks membership.activated activates Pro.
    const activatedRes = await sendWhopWebhook({
      id: `msg_whop_act_${suffix}`,
      type: "membership.activated",
      data: {
        id: `mem_whop_${suffix}`,
        user_id: `user_whop_${suffix}`,
        plan_id: "plan_whop_pro",
        status: "active",
        currency: "gbp",
        final_amount: 29,
        metadata: {
          organizationId: org.id,
          userId: owner.id,
          plan: "pro",
          interval: "month",
        },
      },
    });
    assert.equal(activatedRes.status, 200, await activatedRes.clone().text());

    // Pause sends resumes_at ISO string to /api/v1/memberships/:id/pause.
    const pauseRes = await call(
      "POST",
      `/api/organizations/${org.id}/billing/retention`,
      owner.cookie,
      { action: "pause", reason: "other" },
    );
    assert.equal(pauseRes.status, 200, await pauseRes.clone().text());

    // 3. Store checkout uses inline plan with nested company_id + product.title + major unit initial_price.
    const addRes = await call("POST", "/api/store/cart/items", undefined, {
      variantId: seeded.variantId,
      quantity: 1,
    });
    const cartCookie = cartCookieOf(addRes);
    assert.ok(cartCookie);
    const storeChkRes = await call(
      "POST",
      "/api/store/checkout",
      cartCookie,
      {},
    );
    assert.equal(storeChkRes.status, 200, await storeChkRes.clone().text());
    const session = (await storeChkRes.json()) as CheckoutSession;
    createdOrderIds.push(session.orderId);

    const inlineCall = [...mock.calls]
      .reverse()
      .find(
        (c) =>
          c.method === "POST" &&
          c.url.endsWith("/checkout_configurations") &&
          c.body?.mode === "payment",
      );
    assert.equal(inlineCall?.body?.plan?.company_id, `biz_smoke_${suffix}`);
    assert.equal(inlineCall?.body?.plan?.plan_type, "one_time");
    assert.equal(inlineCall?.body?.plan?.initial_price, 50);
    assert.ok(inlineCall?.body?.plan?.product?.title);
    const storeMeta = checkoutMeta.at(-1);
    assert.ok(storeMeta?.storeSessionId);

    // Deliver signed payment.succeeded webhook -> order paid & /session/:id returns 200.
    const paidRes = await sendWhopWebhook({
      id: `msg_whop_pay_${suffix}`,
      type: "payment.succeeded",
      data: {
        id: `pay_whop_${suffix}`,
        currency: "gbp",
        final_amount: 50,
        metadata: storeMeta,
      },
    });
    assert.equal(paidRes.status, 200, await paidRes.clone().text());

    const completeRes = await call(
      "GET",
      `/api/store/orders/session/${encodeURIComponent(String(storeMeta.storeSessionId))}`,
    );
    assert.equal(completeRes.status, 200, await completeRes.clone().text());
    assert.equal(((await completeRes.json()) as PublicOrder).status, "paid");

    // Partial refund via admin + refund.created webhook -> partially_refunded.
    const adminRefRes = await call(
      "POST",
      `/api/admin/store/orders/${session.orderId}/refund`,
      admin.cookie,
      { amount: 1500, note: "Whop partial", key: "whop-ref-1" },
    );
    assert.equal(adminRefRes.status, 200, await adminRefRes.clone().text());
    const whopRefCall = mock.calls.find(
      (c) =>
        c.method === "POST" &&
        c.url.endsWith(`/payments/pay_whop_${suffix}/refund`),
    );
    assert.equal(whopRefCall?.body?.partial_amount, 15);

    const partialHook = await sendWhopWebhook({
      id: `msg_whop_ref1_${suffix}`,
      type: "refund.created",
      data: {
        id: `rf_whop_${suffix}_1`,
        payment_id: `pay_whop_${suffix}`,
        status: "partially_refunded",
        currency: "gbp",
        refunded_amount: 15,
        final_amount: 50,
      },
    });
    assert.equal(partialHook.status, 200);
    const [partialOrder] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    assert.equal(partialOrder?.status, "partially_refunded");
    assert.equal(partialOrder?.amountRefunded, 1500);

    // Full refund webhook -> refunded.
    const fullHook = await sendWhopWebhook({
      id: `msg_whop_ref2_${suffix}`,
      type: "payment.refunded",
      data: {
        id: `pay_whop_${suffix}`,
        status: "refunded",
        currency: "gbp",
        refunded_amount: 50,
        final_amount: 50,
      },
    });
    assert.equal(fullHook.status, 200);
    const [fullOrder] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    assert.equal(fullOrder?.status, "refunded");
  } finally {
    mock.restore();
    if (createdOrderIds.length > 0) {
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, createdOrderIds));
    }
    if (seeded) {
      await db
        .delete(schema.storeProducts)
        .where(eq(schema.storeProducts.id, seeded.productId));
      if (seeded.settingsBefore) {
        await db.delete(schema.storeSettings);
        await db.insert(schema.storeSettings).values(seeded.settingsBefore);
      }
    }
    if (orgIds.length > 0) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    }
    if (userIds.length > 0) {
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    }
    await pool.end();
  }
});
