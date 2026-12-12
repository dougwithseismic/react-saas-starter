import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import test from "node:test";
import {
  adminCreditsOverviewSchema,
  creditLedgerPageSchema,
  creditSummarySchema,
  insufficientCreditsCode,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { createCredits } from "../../src/modules/credits/service.js";
import {
  appRoute,
  callAppTool,
  defineApp,
  defineTool,
  fireAppEvent,
  json,
  requireCredits,
  spendCredits,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createNotifications } from "../../src/modules/notifications/service.js";

const webhookSecret = "whsec_starter_credits_test";

function sign(payload: string, secret = webhookSecret) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

test("credits wallet: concurrency, idempotency, refunds, admin adjust + audit, Stripe top-up webhook, and /api/app requireCredits", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    ADMIN_PASSKEY_STEP_UP: "off",
    STRIPE_SECRET_KEY: "sk_test_starter_credits",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const ipBase = randomInt(1, 200);
  const createdUsers: string[] = [];
  const createdOrgs: string[] = [];
  const createdEvents: string[] = [];
  const topUpRequests: Parameters<
    NonNullable<BillingGateway["createCreditTopUpCheckout"]>
  >[0][] = [];

  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_crd_${suffix}`;
    },
    async createCheckout() {
      return `https://checkout.stripe.com/c/pay/cs_sub_${suffix}`;
    },
    async createCreditTopUpCheckout(input) {
      topUpRequests.push(input);
      return {
        id: `cs_topup_${suffix}`,
        url: `https://checkout.stripe.com/c/pay/cs_topup_${suffix}`,
      };
    },
    async createPortal() {
      return `https://billing.stripe.com/p/session/test_${suffix}`;
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };

  const notifications = createNotifications(db);
  let billingRef: ReturnType<typeof createBilling> | null = null;
  const credits = createCredits(db, {
    notify: notifications.notify,
    topUpConfigured: () => billingRef?.topUpCheckoutEnabled() ?? false,
    startTopUpCheckout: (input) => {
      if (!billingRef) throw new Error("Billing not initialized");
      return billingRef.startCreditTopUpCheckout(input);
    },
  });

  const billing = createBilling(db, env, {
    gateway,
    hooks: credits.hooks,
  });
  billingRef = billing;

  const buyerApp = defineApp({
    routes: [
      (routes) => {
        routes.openapi(
          appRoute({
            method: "post",
            path: "/generate",
            middleware: [requireCredits(25, "AI generation")],
            responses: {
              200: {
                description: "Generated",
                content: json(
                  z.object({ ok: z.literal(true), balance: z.number() }),
                ),
              },
            },
          }),
          (c) =>
            c.json(
              { ok: true as const, balance: c.var.creditSpend.balance },
              200,
            ),
        );
        routes.openapi(
          appRoute({
            method: "post",
            path: "/dynamic-spend",
            request: {
              body: {
                content: json(
                  z.object({
                    amount: z.number().int().positive(),
                    key: z.string().optional(),
                  }),
                ),
                required: true,
              },
            },
            responses: {
              200: {
                description: "Spent dynamically",
                content: json(
                  z.object({
                    balance: z.number(),
                    deduplicated: z.boolean(),
                  }),
                ),
              },
            },
          }),
          async (c) => {
            const body = c.req.valid("json");
            const res = await spendCredits(c, {
              amount: body.amount,
              reason: "Dynamic API work",
              idempotencyKey: body.key,
            });
            return c.json(
              { balance: res.balance, deduplicated: res.deduplicated },
              200,
            );
          },
        );
      },
    ],
    hooks: {
      "organization.created": [
        async function welcomeBonus(payload, ctx) {
          await ctx.credits.grant({
            organizationId: payload.organization.id,
            amount: 10,
            reason: "Welcome hook bonus",
            idempotencyKey: `hook:${ctx.event.id}`,
          });
        },
      ],
    },
    tools: [
      defineTool({
        name: "app_check_credits",
        title: "Check credits",
        description: "Returns balance for the active organisation.",
        audience: "user",
        input: z.object({}).strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        async run(_input, ctx) {
          if (!ctx.organizationId) return { balance: 0 };
          return { balance: await ctx.credits.balance(ctx.organizationId) };
        },
      }),
    ],
  });

  const appEvents = createAppEvents(db, {
    app: buyerApp,
    credits: credits.client,
    notify: notifications.notify,
  });

  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, {
    billing,
    credits,
    notifications,
    appEvents,
  });

  async function signup(name: string, index: number) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `198.51.100.${ipBase + index}`,
      },
      body: JSON.stringify({
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as {
      user: { id: string; email: string };
    };
    createdUsers.push(body.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: body.user.id, email: body.user.email, cookie };
  }

  function call(
    path: string,
    cookie: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function deliverWebhook(eventObject: Record<string, unknown>) {
    const payload = JSON.stringify(eventObject);
    createdEvents.push(String(eventObject.id));
    return app.request("/api/billing/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": sign(payload),
      },
      body: payload,
    });
  }

  try {
    const owner = await signup("owner", 1);
    const admin = await signup("admin", 2);
    const viewer = await signup("viewer", 3);

    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    // Create organisation for owner.
    const orgRes = await call(
      "/api/auth/organization/create",
      owner.cookie,
      "POST",
      { name: `Credits Org ${suffix}`, slug: `credits-${suffix}` },
    );
    assert.equal(orgRes.status, 200, await orgRes.clone().text());
    const org = (await orgRes.json()) as { id: string; name: string };
    createdOrgs.push(org.id);

    // 1. Summary grants monthly Free allowance (100 credits) idempotently once.
    const summaryRes1 = await call(
      `/api/organizations/${org.id}/credits`,
      owner.cookie,
    );
    assert.equal(summaryRes1.status, 200, await summaryRes1.clone().text());
    const summary1 = creditSummarySchema.parse(await summaryRes1.json());
    assert.equal(summary1.plan, "free");
    assert.equal(summary1.balance, 100);
    assert.equal(summary1.monthlyAllowance, 100);
    assert.equal(summary1.topUpConfigured, true);
    assert.equal(summary1.canTopUp, true);

    const summaryRes2 = await call(
      `/api/organizations/${org.id}/credits`,
      owner.cookie,
    );
    assert.equal(summaryRes2.status, 200);
    const summary2 = creditSummarySchema.parse(await summaryRes2.json());
    assert.equal(summary2.balance, 100);

    // 2. Concurrent spendCredits racing on tight balance (100 credits):
    //    20 concurrent spends of 15 -> exactly 6 succeed (90 spent, 10 remaining),
    //    14 fail with HTTPException 402 INSUFFICIENT_CREDITS, balance never negative!
    const race = await Promise.allSettled(
      Array.from({ length: 20 }, (_, idx) =>
        credits.spendCredits({
          organizationId: org.id,
          amount: 15,
          reason: `Concurrent job ${idx}`,
        }),
      ),
    );
    const succeeded = race.filter((r) => r.status === "fulfilled");
    const rejected = race.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    assert.equal(succeeded.length, 6);
    assert.equal(rejected.length, 14);
    for (const failure of rejected) {
      assert.ok(failure.reason instanceof HTTPException);
      assert.equal(failure.reason.status, 402);
      const cause = failure.reason.cause as {
        code?: string;
        balance?: number;
        required?: number;
      };
      assert.equal(cause.code, insufficientCreditsCode);
      assert.equal(cause.required, 15);
      assert.equal(cause.balance, 10);
    }
    assert.equal(await credits.getBalance(org.id), 10);

    // Wait briefly for best-effort low-balance notification to land (once per drop).
    await new Promise((resolve) => setTimeout(resolve, 100));
    const ownerNotifs = await db
      .select()
      .from(schema.userNotifications)
      .where(
        and(
          eq(schema.userNotifications.userId, owner.id),
          eq(schema.userNotifications.organizationId, org.id),
        ),
      );
    assert.equal(
      ownerNotifs.length,
      1,
      "Expected exactly one low-balance alert for the drop below threshold",
    );
    assert.match(ownerNotifs[0]?.title ?? "", /Low credit balance/);

    // 3. Idempotency deduplication on both grantCredits and spendCredits (including concurrent).
    const grantKey = `grant-once-${suffix}`;
    const [g1, g2] = await Promise.all([
      credits.grantCredits({
        organizationId: org.id,
        amount: 50,
        reason: "Bonus grant",
        idempotencyKey: grantKey,
      }),
      credits.grantCredits({
        organizationId: org.id,
        amount: 50,
        reason: "Bonus grant",
        idempotencyKey: grantKey,
      }),
    ]);
    assert.equal(g1.balance, 60);
    assert.equal(g2.balance, 60);
    assert.equal([g1.deduplicated, g2.deduplicated].filter(Boolean).length, 1);

    const spendKey = `spend-once-${suffix}`;
    const [s1, s2] = await Promise.all([
      credits.spendCredits({
        organizationId: org.id,
        amount: 20,
        reason: "Idempotent spend",
        idempotencyKey: spendKey,
      }),
      credits.spendCredits({
        organizationId: org.id,
        amount: 20,
        reason: "Idempotent spend",
        idempotencyKey: spendKey,
      }),
    ]);
    assert.equal(s1.balance, 40);
    assert.equal(s2.balance, 40);
    assert.equal([s1.deduplicated, s2.deduplicated].filter(Boolean).length, 1);

    // 4. Refund restores credits cleanly and is idempotent.
    const refund1 = await credits.refundCredits({
      organizationId: org.id,
      amount: 20,
      reason: "Failed job refund",
      idempotencyKey: `refund-${suffix}`,
    });
    const refund2 = await credits.refundCredits({
      organizationId: org.id,
      amount: 20,
      reason: "Failed job refund",
      idempotencyKey: `refund-${suffix}`,
    });
    assert.equal(refund1.balance, 60);
    assert.equal(refund1.deduplicated, false);
    assert.equal(refund2.balance, 60);
    assert.equal(refund2.deduplicated, true);

    // 5. Paginated ledger endpoint works for org members and blocks outsiders.
    const ledgerRes = await call(
      `/api/organizations/${org.id}/credits/ledger?limit=5&offset=0`,
      owner.cookie,
    );
    assert.equal(ledgerRes.status, 200);
    const ledgerPage = creditLedgerPageSchema.parse(await ledgerRes.json());
    assert.equal(ledgerPage.items.length, 5);
    assert.ok(ledgerPage.total >= 9);

    const outsiderLedger = await call(
      `/api/organizations/${org.id}/credits/ledger`,
      admin.cookie,
    );
    assert.equal(outsiderLedger.status, 403);

    // 6. Top-up Checkout endpoint calls fake Stripe gateway (never real Stripe).
    const topUpRes = await call(
      `/api/organizations/${org.id}/credits/topup`,
      owner.cookie,
      "POST",
      { packId: "pack_2500" },
    );
    assert.equal(topUpRes.status, 200, await topUpRes.clone().text());
    const topUpBody = (await topUpRes.json()) as { url: string };
    assert.equal(
      topUpBody.url,
      `https://checkout.stripe.com/c/pay/cs_topup_${suffix}`,
    );
    assert.equal(topUpRequests.length, 1);
    assert.equal(topUpRequests[0]?.packId, "pack_2500");
    assert.equal(topUpRequests[0]?.credits, 2_500);
    assert.equal(topUpRequests[0]?.amount, 4_000);
    assert.equal(topUpRequests[0]?.currency, "GBP");

    // 7. Signed Stripe webhook `checkout.session.completed` (`kind: "credit_topup"`)
    //    credits the organisation exactly once — even on redelivery or second event ID!
    const topUpEvent = {
      id: `evt_topup_1_${suffix}`,
      object: "event",
      api_version: "2025-03-31.basil",
      created: Math.floor(Date.now() / 1000),
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_topup_${suffix}`,
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          amount_total: 4_000,
          currency: "gbp",
          client_reference_id: org.id,
          metadata: {
            kind: "credit_topup",
            organizationId: org.id,
            packId: "pack_2500",
            credits: "2500",
            userId: owner.id,
          },
        },
      },
    };
    const wh1 = await deliverWebhook(topUpEvent);
    assert.equal(wh1.status, 200, await wh1.clone().text());
    assert.equal(await credits.getBalance(org.id), 2_560);

    // Exact duplicate event ID -> ignored.
    const wh2 = await deliverWebhook(topUpEvent);
    assert.equal(wh2.status, 200);
    assert.equal(
      ((await wh2.json()) as { duplicate: boolean }).duplicate,
      true,
    );
    assert.equal(await credits.getBalance(org.id), 2_560);

    // Different event ID referencing the same session ID -> idempotency key `stripe-topup:<session.id>` prevents double credit!
    const wh3 = await deliverWebhook({
      ...topUpEvent,
      id: `evt_topup_2_${suffix}`,
    });
    assert.equal(wh3.status, 200);
    assert.equal(await credits.getBalance(org.id), 2_560);

    // Paid subscription renewal (`invoice.paid`) grants monthly Pro allowance (2,500) idempotently on `invoice:<invoiceId>`.
    await db
      .insert(schema.billingCustomers)
      .values({
        organizationId: org.id,
        stripeCustomerId: `cus_crd_${suffix}`,
      })
      .onConflictDoNothing();
    await db.insert(schema.subscriptions).values({
      id: `sub_crd_${suffix}`,
      organizationId: org.id,
      stripeCustomerId: `cus_crd_${suffix}`,
      stripePriceId: "price_pro_test",
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    const invEvent = {
      id: `evt_inv_pro_${suffix}`,
      object: "event",
      api_version: "2025-03-31.basil",
      created: Math.floor(Date.now() / 1000),
      type: "invoice.paid",
      data: {
        object: {
          id: `in_pro_${suffix}`,
          object: "invoice",
          customer: `cus_crd_${suffix}`,
          amount_paid: 1500,
          subtotal: 1500,
          total: 1500,
          currency: "gbp",
          billing_reason: "subscription_cycle",
          parent: {
            type: "subscription_details",
            subscription_details: {
              subscription: `sub_crd_${suffix}`,
              metadata: { organizationId: org.id },
            },
          },
          status_transitions: { paid_at: Math.floor(Date.now() / 1000) },
        },
      },
    };
    const invRes = await deliverWebhook(invEvent);
    assert.equal(invRes.status, 200, await invRes.clone().text());
    assert.equal(await credits.getBalance(org.id), 5_060);

    // Re-delivering with a different event ID for the same invoice ID does not double-grant!
    const invRes2 = await deliverWebhook({
      ...invEvent,
      id: `evt_inv_pro_dup_${suffix}`,
    });
    assert.equal(invRes2.status, 200);
    assert.equal(await credits.getBalance(org.id), 5_060);

    // 8. Admin overview + manual adjustment + audit log + read-only viewer 403.
    const userAdminRes = await call("/api/admin/credits", owner.cookie);
    assert.equal(userAdminRes.status, 403);

    const viewerReadRes = await call("/api/admin/credits", viewer.cookie);
    assert.equal(viewerReadRes.status, 200);
    const adminOverview = adminCreditsOverviewSchema.parse(
      await viewerReadRes.json(),
    );
    assert.ok(adminOverview.kpis.circulatingCredits >= 5_060);
    assert.ok(
      adminOverview.workspaces.some(
        (w) => w.organizationId === org.id && w.balance === 5_060,
      ),
    );

    // Read-only viewer is rejected with 403 on write!
    const viewerWriteRes = await call(
      "/api/admin/credits/adjust",
      viewer.cookie,
      "POST",
      {
        organizationId: org.id,
        delta: 100,
        reason: "Viewer should be blocked",
      },
    );
    assert.equal(viewerWriteRes.status, 403);

    // Admin cannot deduct below 0 (400).
    const negativeOverflow = await call(
      "/api/admin/credits/adjust",
      admin.cookie,
      "POST",
      {
        organizationId: org.id,
        delta: -9_999,
        reason: "Too much deduction",
      },
    );
    assert.equal(negativeOverflow.status, 400);

    // Admin positive + negative adjustment succeeds and writes audit log entry.
    const adjustUp = await call(
      "/api/admin/credits/adjust",
      admin.cookie,
      "POST",
      {
        organizationId: org.id,
        delta: 40,
        reason: "Support goodwill credit",
      },
    );
    assert.equal(adjustUp.status, 200, await adjustUp.clone().text());
    assert.equal(
      ((await adjustUp.json()) as { balance: number }).balance,
      5_100,
    );

    const adjustDown = await call(
      "/api/admin/credits/adjust",
      admin.cookie,
      "POST",
      {
        organizationId: org.id,
        delta: -5_065,
        reason: "Manual balance correction",
      },
    );
    assert.equal(adjustDown.status, 200);
    assert.equal(
      ((await adjustDown.json()) as { balance: number }).balance,
      35,
    );

    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "credits.adjusted"),
          eq(schema.auditLog.targetId, org.id),
        ),
      );
    assert.ok(
      audits.length >= 2,
      "Expected credits.adjusted entries in audit_log",
    );

    // 9. `/api/app/*` requireCredits middleware & spendCredits helper.
    // Activate organisation in owner's session first.
    const setActive = await call(
      "/api/auth/organization/set-active",
      owner.cookie,
      "POST",
      { organizationId: org.id },
    );
    assert.equal(setActive.status, 200);

    // Balance is 35 -> first POST /api/app/generate (costs 25) succeeds -> balance 10.
    const gen1 = await call("/api/app/generate", owner.cookie, "POST");
    assert.equal(gen1.status, 200, await gen1.clone().text());
    assert.deepEqual(await gen1.json(), { ok: true, balance: 10 });

    // Second POST /api/app/generate (costs 25, only 10 left) -> 402 INSUFFICIENT_CREDITS!
    const gen2 = await call("/api/app/generate", owner.cookie, "POST");
    assert.equal(gen2.status, 402);
    const gen2Body = (await gen2.json()) as {
      error: { code: string; balance: number; required: number };
    };
    assert.equal(gen2Body.error.code, insufficientCreditsCode);
    assert.equal(gen2Body.error.balance, 10);
    assert.equal(gen2Body.error.required, 25);

    // Dynamic spendCredits(c, ...) helper with idempotency key.
    const dyn1 = await call("/api/app/dynamic-spend", owner.cookie, "POST", {
      amount: 5,
      key: `dyn-${suffix}`,
    });
    assert.equal(dyn1.status, 200);
    assert.deepEqual(await dyn1.json(), { balance: 5, deduplicated: false });

    const dyn2 = await call("/api/app/dynamic-spend", owner.cookie, "POST", {
      amount: 5,
      key: `dyn-${suffix}`,
    });
    assert.equal(dyn2.status, 200);
    assert.deepEqual(await dyn2.json(), { balance: 5, deduplicated: true });

    // 10. defineApp in-memory test helpers (`fireAppEvent` & `callAppTool`) expose `ctx.credits`.
    await fireAppEvent(
      buyerApp,
      "organization.created",
      {
        organization: {
          id: org.id,
          name: org.name,
          slug: `credits-${suffix}`,
          createdAt: new Date().toISOString(),
        },
        createdBy: { id: owner.id, email: owner.email, name: "owner" },
      },
      { db },
    );
    assert.equal(await credits.getBalance(org.id), 15);

    const toolCall = await callAppTool(
      buyerApp,
      "app_check_credits",
      {},
      {
        db,
        user: { id: owner.id },
        organizationId: org.id,
      },
    );
    assert.equal(toolCall.ok, true);
    assert.deepEqual(toolCall.result, { balance: 15 });

    // Also works gracefully without `{ db }` (in-memory fallback).
    const memTool = await callAppTool(
      buyerApp,
      "app_check_credits",
      {},
      { organizationId: "org_mem" },
    );
    assert.equal(memTool.ok, true);
    assert.deepEqual(memTool.result, { balance: 0 });
  } finally {
    if (createdEvents.length) {
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, createdEvents));
    }
    if (createdOrgs.length) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, createdOrgs));
    }
    if (createdUsers.length) {
      await db.delete(schema.user).where(inArray(schema.user.id, createdUsers));
    }
    await pool.end();
  }
});
