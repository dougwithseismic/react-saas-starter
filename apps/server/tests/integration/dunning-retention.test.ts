import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_dunning_retention_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

test("dunning schedules Day 0/3/7 emails, cancels on recovery, and cancel-save records pause/keep/cancel", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_dunning",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  let clock = Date.parse("2026-12-12T10:00:00.000Z");
  const now = () => new Date(clock);

  const sentNotices: Array<{ to: string; subject: string; url?: string }> = [];
  const portals: Parameters<BillingGateway["createPortal"]>[0][] = [];
  const pauses: Array<{
    subscriptionId: string;
    resumesAt: Date;
    idempotencyKey: string;
  }> = [];

  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout() {
      return `https://checkout.stripe.com/c/pay/cs_${suffix}`;
    },
    async createPortal(input) {
      portals.push(input);
      return `https://billing.stripe.com/p/session/${suffix}`;
    },
    async pauseSubscription(input) {
      pauses.push(input);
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

  const billing = createBilling(db, env, {
    gateway,
    now,
    sendDunningNotice: async (to, data) => {
      sentNotices.push({ to, subject: data.subject, url: data.url });
    },
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, { billing });

  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const ownerEmail = `owner-dun-${suffix}@example.com`;
  const memberEmail = `member-dun-${suffix}@example.com`;
  const password = "correct-horse-battery-staple";

  const headersOf = (cookie?: string) => ({
    origin: env.APP_ORIGIN,
    "content-type": "application/json",
    [CLIENT_IP_HEADER]: ip,
    ...(cookie ? { cookie } : {}),
  });

  const signUp = async (email: string, name: string) => {
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: headersOf(),
      body: JSON.stringify({ email, password, name }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const body = (await res.json()) as { user: { id: string } };
    return { cookie, userId: body.user.id };
  };

  let orgId = "";
  const createdUsers: string[] = [];

  try {
    const owner = await signUp(ownerEmail, "Dunning Owner");
    createdUsers.push(owner.userId);
    const regularMember = await signUp(memberEmail, "Regular Member");
    createdUsers.push(regularMember.userId);

    // Promote owner to admin so they can also read the admin retention report.
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, owner.userId));

    const orgRes = await app.request("/api/auth/organization/create", {
      method: "POST",
      headers: headersOf(owner.cookie),
      body: JSON.stringify({
        name: `Dunning Co ${suffix}`,
        slug: `dunning-co-${suffix}`,
      }),
    });
    assert.equal(orgRes.status, 200);
    orgId = ((await orgRes.json()) as { id: string }).id;

    await db.insert(schema.member).values({
      id: `mem_${suffix}`,
      organizationId: orgId,
      userId: regularMember.userId,
      role: "member",
      createdAt: now(),
    });

    // Start checkout so billing_customers links orgId -> cus_<suffix>.
    const coRes = await app.request(
      `/api/organizations/${orgId}/billing/checkout`,
      {
        method: "POST",
        headers: headersOf(owner.cookie),
        body: JSON.stringify({ plan: "pro" }),
      },
    );
    assert.equal(coRes.status, 200);

    const loadFixture = (name: string) =>
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      )
        .replaceAll("{{suffix}}", suffix)
        .replaceAll("{{organizationId}}", orgId)
        .replaceAll("{{userId}}", owner.userId);

    const deliver = async (raw: string) => {
      const res = await app.request("/api/billing/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "stripe-signature": sign(raw),
        },
        body: raw,
      });
      assert.equal(res.status, 200);
    };

    // 1. Activate Pro subscription.
    await deliver(loadFixture("customer.subscription.created"));

    // 2. Deliver invoice.payment_failed -> queues Day 0, Day 3, Day 7 notices.
    await deliver(loadFixture("invoice.payment_failed"));
    // Wait briefly for afterCommit immediate Day 0 tick.
    await new Promise((r) => setTimeout(r, 50));

    const afterFail = await db
      .select()
      .from(schema.dunningNotices)
      .where(eq(schema.dunningNotices.organizationId, orgId));
    assert.equal(afterFail.length, 3, "creates all 3 dunning steps");
    assert.equal(
      afterFail.find((n) => n.step === 1)?.status,
      "sent",
      "Day 0 notice sends immediately",
    );
    assert.equal(afterFail.find((n) => n.step === 2)?.status, "pending");
    assert.equal(afterFail.find((n) => n.step === 3)?.status, "pending");
    assert.equal(sentNotices.length, 1);
    assert.equal(sentNotices[0]?.to, ownerEmail);
    assert.match(sentNotices[0]?.subject ?? "", /payment failed/i);

    // 3. Advance clock +3 days and run tick -> Day 3 reminder sends, Day 7 still pending.
    clock += 3 * DAY_MS + 1000;
    const tickRes = await billing.dunning.tick();
    assert.equal(tickRes.sent, 1);
    assert.equal(sentNotices.length, 2);
    assert.match(sentNotices[1]?.subject ?? "", /still overdue/i);

    // 4. Direct payment-method-update portal flow from PaymentBanner.
    const pmRes = await app.request(
      `/api/organizations/${orgId}/billing/portal`,
      {
        method: "POST",
        headers: headersOf(owner.cookie),
        body: JSON.stringify({ flow: "payment_method_update" }),
      },
    );
    assert.equal(pmRes.status, 200);
    assert.equal(portals.at(-1)?.paymentMethodUpdate, true);

    // 5. Deliver invoice.paid -> cancels remaining pending Day 7 notice.
    await deliver(loadFixture("invoice.paid"));
    const afterPaid = await db
      .select()
      .from(schema.dunningNotices)
      .where(eq(schema.dunningNotices.organizationId, orgId));
    assert.equal(
      afterPaid.find((n) => n.step === 3)?.status,
      "cancelled",
      "recovery cancels pending Day 7 notice",
    );

    // 6. Regular member cannot submit retention actions (403).
    const forbiddenRes = await app.request(
      `/api/organizations/${orgId}/billing/retention`,
      {
        method: "POST",
        headers: headersOf(regularMember.cookie),
        body: JSON.stringify({ reason: "too_expensive", action: "pause" }),
      },
    );
    assert.equal(forbiddenRes.status, 403);

    // 7. Owner chooses Pause for 1 month -> calls Stripe pauseSubscription & records feedback.
    const pauseRes = await app.request(
      `/api/organizations/${orgId}/billing/retention`,
      {
        method: "POST",
        headers: headersOf(owner.cookie),
        body: JSON.stringify({
          reason: "temporary_pause",
          comment: "Back next month",
          action: "pause",
        }),
      },
    );
    assert.equal(pauseRes.status, 200);
    const pauseBody = (await pauseRes.json()) as {
      outcome: string;
      resumesAt: string | null;
      portalUrl: string | null;
    };
    assert.equal(pauseBody.outcome, "paused");
    assert.ok(pauseBody.resumesAt);
    assert.equal(pauseBody.portalUrl, null);
    assert.equal(pauses.length, 1);
    assert.equal(pauses[0]?.subscriptionId, `sub_${suffix}`);

    // 8. Owner chooses Continue to cancel -> opens Stripe cancel portal & records feedback.
    const cancelRes = await app.request(
      `/api/organizations/${orgId}/billing/retention`,
      {
        method: "POST",
        headers: headersOf(owner.cookie),
        body: JSON.stringify({
          reason: "missing_features",
          action: "cancel",
        }),
      },
    );
    assert.equal(cancelRes.status, 200);
    const cancelBody = (await cancelRes.json()) as {
      outcome: string;
      portalUrl: string | null;
    };
    assert.equal(cancelBody.outcome, "proceeded_to_cancel");
    assert.ok(cancelBody.portalUrl?.startsWith("https://billing.stripe.com/"));
    assert.equal(portals.at(-1)?.cancelSubscription, `sub_${suffix}`);

    // 9. Admin retention report returns KPIs, feedback rows, and dunning rows; non-admin gets 403.
    const memberReport = await app.request(
      "/api/admin/subscriptions/retention",
      { headers: headersOf(regularMember.cookie) },
    );
    assert.equal(memberReport.status, 403);

    const adminReport = await app.request(
      "/api/admin/subscriptions/retention",
      { headers: headersOf(owner.cookie) },
    );
    assert.equal(adminReport.status, 200);
    const report = (await adminReport.json()) as {
      surveys: number;
      saved: number;
      paused: number;
      cancelled: number;
      activeDunning: number;
      recentFeedback: Array<{ organizationId: string; outcome: string }>;
      recentDunning: Array<{ organizationId: string; status: string }>;
    };
    assert.ok(report.surveys >= 2);
    assert.ok(report.paused >= 1);
    assert.ok(report.cancelled >= 1);
    assert.equal(
      report.recentFeedback.filter((r) => r.organizationId === orgId).length,
      2,
    );
    assert.equal(
      report.recentDunning.filter((r) => r.organizationId === orgId).length,
      3,
    );
  } finally {
    if (orgId) {
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, orgId));
    }
    if (createdUsers.length) {
      await db.delete(schema.user).where(inArray(schema.user.id, createdUsers));
    }
    await pool.end();
  }
});
