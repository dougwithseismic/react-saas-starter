import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { revenueReportSchema } from "@repo/contracts";
import { asc, createDatabase, eq, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { fullView } from "../../src/lib/demo-privacy.js";
import { revenueTools } from "../../src/modules/agent-tools/revenue-tools.js";
import { revenueReport } from "../../src/modules/analytics/revenue.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { revenueReport as newsletterRevenue } from "../../src/modules/newsletter/revenue.js";
import { testIp } from "./client-ip.js";
import { emptyDatabases } from "./databases.js";

/*
 * Analytics → Revenue (PRD 127), against a database of its own (the report
 * counts every subscription, invoice, order and gift): Stripe's signed
 * event fixtures through the webhook, which keeps each change to a
 * subscription and the reason given for cancelling; MRR and its movements
 * by month and by plan from them, a yearly price a twelfth a month; plan
 * invoices, store, course and gift takings less refunds, and the
 * newsletter's share; and the route, for admins and viewers only, with no
 * customer's name for the read-only demo login. Nothing reaches Stripe.
 */

const webhookSecret = "whsec_starter_revenue_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
/** The fixtures' first event: 2026-11-01T08:00:01Z. */
const fixtureStart = 1793520001;

test("Analytics → Revenue counts MRR, its movements, other takings less refunds and cancellation reasons", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const made = await emptyDatabases([`starter_revenue_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const env = readEnvironment({
    DATABASE_URL: made.urls[0],
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_revenue",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_PRO_YEARLY: "price_pro_yearly_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  // Stands in for Stripe's API: the refunded charge paid the first invoice.
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout() {
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
    },
    async createPortal() {
      return `https://billing.stripe.com/p/session/test_${suffix}`;
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return `in_create_${suffix}`;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  // The listener that keeps paid invoices and their refunds, as in the app.
  const automations = createAutomations(db, env, {
    alerts: { channel: async () => null },
  });
  const billing = createBilling(db, env, {
    gateway,
    hooks: automations.hooks,
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);
  try {
    async function account(name: string) {
      const response = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          "user-agent": browser,
          [CLIENT_IP_HEADER]: testIp(),
        },
        body: JSON.stringify({
          email: `${name.toLowerCase().replaceAll(" ", ".")}-${suffix}@example.com`,
          name,
          password: "correct-horse-battery-staple",
        }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      const result = await response.json();
      const cookie = response.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      return { id: result.user.id as string, cookie };
    }
    const call = (url: string, cookie?: string, body?: unknown) =>
      app.request(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          "user-agent": browser,
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const owner = await account("Jane Owner");
    async function organisation(name: string) {
      const created = await call(
        "/api/auth/organization/create",
        owner.cookie,
        {
          name,
          slug: `${name.toLowerCase().replaceAll(" ", "-")}-${suffix}`,
        },
      );
      assert.equal(created.status, 200, await created.clone().text());
      return ((await created.json()) as { id: string }).id;
    }
    const merlin = await organisation("Merlin Ltd");
    const heron = await organisation("Heron Works");
    const zephyr = await organisation("Zephyr Holdings");

    /**
     * Delivers a signed fixture for a subscription `key` names, after
     * `change` has had its say, optionally with every time in it moved on
     * by `shift` seconds.
     */
    async function deliver(
      name: string,
      key: string,
      organizationId: string,
      {
        change,
        shift = 0,
      }: {
        change?: (event: {
          id: string;
          created: number;
          // biome-ignore lint/suspicious/noExplicitAny: a Stripe event, edited freely.
          data: { object: any };
        }) => void;
        shift?: number;
      } = {},
    ) {
      const text = readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      )
        .replaceAll("{{suffix}}", key)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", owner.id)
        .replace(/\b17\d{8}\b/g, (seconds) => String(Number(seconds) + shift));
      const event = JSON.parse(text);
      change?.(event);
      const payload = JSON.stringify(event);
      const response = await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      });
      assert.equal(response.status, 200, await response.clone().text());
      await new Promise((done) => setImmediate(done));
    }
    const changesOf = (subscriptionId: string) =>
      db
        .select()
        .from(schema.subscriptionChanges)
        .where(eq(schema.subscriptionChanges.subscriptionId, subscriptionId))
        .orderBy(asc(schema.subscriptionChanges.at));

    // Merlin: Pro monthly ($19) on 1 November, its first invoice paid.
    await deliver("customer.subscription.created", suffix, merlin);
    await deliver("invoice.paid", suffix, merlin);
    // $4 of that invoice refunded the next day.
    await deliver("charge.refunded", suffix, merlin, {
      change(event) {
        event.data.object.amount_refunded = 400;
        event.data.object.refunded = false;
      },
    });
    // Switched to yearly ($190) on 6 November: $15.83 a month.
    await deliver("customer.subscription.updated.yearly", suffix, merlin);
    // The same event again changes nothing.
    await deliver("customer.subscription.updated.yearly", suffix, merlin);
    // Cancelled on 16 December, saying why in Stripe's portal.
    await deliver("customer.subscription.deleted", suffix, merlin, {
      change(event) {
        event.data.object.cancellation_details = {
          comment: "Jane here: we ran out of budget",
          feedback: "too_expensive",
          reason: "cancellation_requested",
        };
      },
    });
    const merlinChanges = await changesOf(`sub_${suffix}`);
    assert.deepEqual(
      merlinChanges.map((row) => [
        row.previousStatus,
        row.previousAmount,
        row.previousInterval,
        row.status,
        row.amount,
        row.interval,
      ]),
      [
        [null, null, null, "active", 1900, "month"],
        ["active", 1900, "month", "active", 19000, "year"],
        ["active", 19000, "year", "canceled", 1900, "month"],
      ],
    );
    assert.equal(merlinChanges[0]?.organizationId, merlin);
    assert.equal(
      merlinChanges[0]?.at.toISOString(),
      "2026-11-01T08:00:01.000Z",
    );
    const [merlinRow] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    // The reason is kept; what they typed isn't.
    assert.equal(merlinRow?.cancellationFeedback, "too_expensive");
    assert.equal(merlinRow?.cancellationReason, "cancellation_requested");
    assert.equal(JSON.stringify(merlinRow).includes("budget"), false);

    // Heron: Team, three seats at $10, since 10 September, from before
    // changes were kept: only its row says so.
    const heronKey = `heron${suffix}`;
    await db.insert(schema.subscriptions).values({
      id: `sub_${heronKey}`,
      organizationId: heron,
      stripeCustomerId: `cus_${heronKey}`,
      stripePriceId: "price_team_test",
      plan: "team",
      status: "active",
      quantity: 3,
      priceInterval: "month",
      priceIntervalCount: 1,
      priceAmount: 1000,
      priceCurrency: "usd",
      stripeEventAt: new Date("2026-09-10T09:00:00Z"),
      createdAt: new Date("2026-09-10T09:00:00Z"),
    });
    // Down to two seats on 1 November: the first change kept, with what
    // it was before.
    await deliver("customer.subscription.updated.seats", heronKey, heron);
    // Stripe saying the same again later (a renewal) records nothing.
    await deliver("customer.subscription.updated.seats", heronKey, heron, {
      change(event) {
        event.id = `evt_renewal_${heronKey}`;
        event.created += 3600;
      },
    });
    const heronChanges = await changesOf(`sub_${heronKey}`);
    assert.equal(heronChanges.length, 1);
    assert.equal(heronChanges[0]?.previousQuantity, 3);
    // And what the row it overwrote said of when: Stripe's last word.
    assert.equal(
      heronChanges[0]?.previousEventAt?.toISOString(),
      "2026-09-10T09:00:00.000Z",
    );
    assert.equal(heronChanges[0]?.previousEndedAt, null);
    assert.equal(heronChanges[0]?.quantity, 2);
    assert.equal(
      heronChanges[0]?.startedAt.toISOString(),
      "2026-09-10T09:00:00.000Z",
    );

    // What else was paid, in dollars. Heron's October invoice:
    await db.insert(schema.paidInvoices).values([
      {
        invoiceId: `in_heron_${suffix}`,
        organizationId: heron,
        amountPaid: 3000,
        currency: "usd",
        paidAt: new Date("2026-10-10T09:00:00Z"),
      },
      // An invoice that paid a store order is that order's, counted once.
      {
        invoiceId: `in_bundle_${suffix}`,
        organizationId: heron,
        amountPaid: 9900,
        currency: "usd",
        paidAt: new Date("2026-11-20T09:00:00Z"),
      },
    ]);
    const order = (
      id: string,
      paidAt: string,
      total: number,
      extra: Partial<typeof schema.storeOrders.$inferInsert> = {},
    ) => ({
      id: `${id}_${suffix}`,
      status: "paid",
      currency: "USD",
      subtotal: total,
      total,
      paidAt: new Date(paidAt),
      ...extra,
    });
    await db.insert(schema.storeOrders).values([
      // A $60 course and a $50 mug with $10 shipping, $50 refunded: the
      // refund comes off the mug and the shipping first.
      order("mixed", "2026-11-10T09:00:00Z", 12000, {
        subtotal: 11000,
        shipping: 1000,
        amountRefunded: 5000,
        status: "partially_refunded",
        visitorId: `visitor_${suffix}`,
        email: "buyer@example.com",
        name: "Bea Buyer",
      }),
      // The bundle that started a plan, paid by its first invoice.
      order("bundle", "2026-11-20T09:00:00Z", 9900, {
        stripeInvoiceId: `in_bundle_${suffix}`,
      }),
      // A course on a payment plan: each payment counts when it's paid.
      order("plan", "2026-11-12T09:00:00Z", 4000, { instalments: 3 }),
      // Never paid: not counted.
      order("pending", "2026-11-13T09:00:00Z", 7700, {
        status: "pending",
      }),
      // Pounds are another currency's.
      order("pounds", "2026-11-14T09:00:00Z", 2500, { currency: "GBP" }),
    ]);
    const line = (orderId: string, kind: string, unitPrice: number) => ({
      id: crypto.randomUUID(),
      orderId: `${orderId}_${suffix}`,
      position: 0,
      title: kind,
      kind,
      unitPrice,
      quantity: 1,
    });
    await db
      .insert(schema.storeOrderItems)
      .values([
        line("mixed", "course", 6000),
        line("mixed", "physical", 5000),
        line("plan", "course", 6000),
      ]);
    await db.insert(schema.storeOrderInstalments).values([
      {
        invoiceId: `in_plan1_${suffix}`,
        orderId: `plan_${suffix}`,
        paymentIntentId: `pi_plan1_${suffix}`,
        status: "paid",
        amount: 2000,
        paidAt: new Date("2026-11-12T09:00:00Z"),
        stripeEventAt: new Date("2026-11-12T09:00:00Z"),
      },
      {
        invoiceId: `in_plan2_${suffix}`,
        orderId: `plan_${suffix}`,
        paymentIntentId: `pi_plan2_${suffix}`,
        status: "paid",
        amount: 2000,
        paidAt: new Date("2026-12-12T09:00:00Z"),
        stripeEventAt: new Date("2026-12-12T09:00:00Z"),
      },
      {
        invoiceId: `in_plan3_${suffix}`,
        orderId: `plan_${suffix}`,
        paymentIntentId: null,
        status: "failed",
        amount: 2000,
        stripeEventAt: new Date("2026-12-13T09:00:00Z"),
      },
    ]);
    const gift = (
      id: string,
      status: string,
      amount: number,
      paidAt: string | null,
    ) => ({
      id: `${id}_${suffix}`,
      plan: "pro",
      months: 3,
      status,
      amount,
      currency: "usd",
      fromName: "Gil Giver",
      recipientEmail: "friend@example.com",
      sendAt: new Date("2026-11-15T09:00:00Z"),
      paymentIntentId: `pi_${id}_${suffix}`,
      paidAt: paidAt ? new Date(paidAt) : null,
    });
    await db
      .insert(schema.gifts)
      .values([
        gift("gift", "paid", 4500, "2026-11-15T09:00:00Z"),
        gift("gift_back", "refunded", 4500, "2026-11-16T09:00:00Z"),
        gift("gift_unpaid", "expired", 4500, null),
      ]);
    // $5 of the second plan payment and $5 of the gift came back.
    const back = (paymentIntentId: string, refunded: number) => ({
      paymentIntentId: `${paymentIntentId}_${suffix}`,
      refunded,
      currency: "usd",
      lastEventId: `evt_${paymentIntentId}_${suffix}`,
      refundedAt: new Date("2026-12-14T09:00:00Z"),
    });
    await db
      .insert(schema.storePaymentRefunds)
      .values([back("pi_plan2", 500), back("pi_gift", 500)]);
    // The newsletter: Merlin first paid two days after a visit from an
    // email, and the mixed order's buyer came from one the day before.
    await db.insert(schema.firstTouches).values({
      visitorId: `merlin_${suffix}`,
      landingPath: "/",
      firstSeenAt: new Date("2026-10-20T09:00:00Z"),
      organizationId: merlin,
      paidAt: new Date("2026-11-01T08:00:01Z"),
    });
    await db.insert(schema.newsletterVisits).values([
      {
        id: crypto.randomUUID(),
        campaign: "autumn-letter",
        visitorId: `merlin_${suffix}`,
        at: new Date("2026-10-30T09:00:00Z"),
      },
      {
        id: crypto.randomUUID(),
        campaign: "autumn-letter",
        visitorId: `visitor_${suffix}`,
        at: new Date("2026-11-09T09:00:00Z"),
      },
    ]);

    // The acceptance check, on 20 December 2026.
    const now = new Date("2026-12-20T12:00:00Z");
    const report = await revenueReport(db, {
      months: 6,
      now,
      billing: true,
      privacy: fullView,
    });
    revenueReportSchema.parse(report);
    assert.equal(report.currency, "USD");
    assert.deepEqual(report.currencies, ["GBP", "USD"]);
    assert.equal(report.everPaid, true);
    assert.ok(report.recordedSince);
    // Heron's two seats are what's left.
    assert.deepEqual(report.now, {
      mrr: 2000,
      arr: 24000,
      customers: 1,
      subscriptions: 1,
      trials: { count: 0, mrr: 0 },
      pastDue: { count: 0, mrr: 0 },
      unpriced: 0,
    });
    const months = Object.fromEntries(
      report.series.map((row) => [row.month, row]),
    );
    assert.deepEqual(
      report.series.map((row) => row.month),
      ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
    );
    const movement = (month: string) => {
      const row = months[month];
      assert.ok(row, month);
      return {
        new: row.new,
        reactivation: row.reactivation,
        expansion: row.expansion,
        contraction: row.contraction,
        churn: row.churn,
        net: row.net,
        mrr: row.mrr,
        customers: row.customers,
      };
    };
    const none = { new: 0, reactivation: 0, expansion: 0, contraction: 0 };
    assert.equal(months["2026-08"]?.mrr, 0);
    // Heron, drawn from its row: three seats from the day it was seen.
    assert.deepEqual(movement("2026-09"), {
      ...none,
      new: 3000,
      churn: 0,
      net: 3000,
      mrr: 3000,
      customers: 1,
    });
    assert.deepEqual(movement("2026-10"), {
      ...none,
      churn: 0,
      net: 0,
      mrr: 3000,
      customers: 1,
    });
    // Merlin starts ($19), Heron drops a seat ($10), and Merlin's yearly
    // price counts a twelfth a month: $19 → $15.83, $3.17 of contraction.
    assert.deepEqual(movement("2026-11"), {
      ...none,
      new: 1900,
      contraction: 1317,
      churn: 0,
      net: 583,
      mrr: 3583,
      customers: 2,
    });
    assert.deepEqual(months["2026-11"]?.plans, [
      { plan: "pro", mrr: 1583 },
      { plan: "team", mrr: 2000 },
    ]);
    assert.deepEqual(movement("2026-12"), {
      ...none,
      churn: 1583,
      net: -1583,
      mrr: 2000,
      customers: 1,
    });
    assert.equal(months["2026-12"]?.partial, true);
    assert.equal(months["2026-11"]?.partial, false);
    // November is the last whole month: nothing churned of the $30 it
    // started with.
    assert.deepEqual(report.churn, {
      month: "2026-11",
      churned: 0,
      startMrr: 3000,
      incomplete: false,
      rate: 0,
    });
    assert.equal(report.incompleteBefore, null);
    assert.deepEqual(report.plans, [
      {
        plan: "team",
        name: "Team",
        subscriptions: 1,
        mrr: 2000,
        ...none,
        new: 3000,
        contraction: 1000,
        churn: 0,
      },
      {
        plan: "pro",
        name: "Pro",
        subscriptions: 0,
        mrr: 0,
        ...none,
        new: 1900,
        contraction: 317,
        churn: 1583,
      },
    ]);
    // Takings less refunds, beside it. October: Heron's invoice.
    assert.deepEqual(months["2026-10"]?.revenue, {
      plans: 3000,
      store: 0,
      courses: 0,
      gifts: 0,
      newsletter: 0,
    });
    assert.deepEqual(months["2026-11"]?.revenue, {
      // Merlin's $19 less the $4 refund; the bundle's invoice is its order's.
      plans: 1500,
      // The mug and shipping less the refund ($10), and the bundle ($99).
      store: 10900,
      // The course in the mixed order ($60) and the plan's first payment.
      courses: 8000,
      // One gift less $5; the other came back whole.
      gifts: 4000,
      // Merlin's invoice and the mixed order, both less refunds.
      newsletter: 8500,
    });
    assert.deepEqual(months["2026-12"]?.revenue, {
      plans: 0,
      store: 0,
      // The second payment less the $5 that came back; the failed third
      // isn't money.
      courses: 1500,
      gifts: 0,
      newsletter: 0,
    });
    assert.deepEqual(report.totals, {
      new: 4900,
      reactivation: 0,
      expansion: 0,
      contraction: 1317,
      churn: 1583,
      revenue: {
        plans: 4500,
        store: 10900,
        courses: 9500,
        gifts: 4000,
        newsletter: 8500,
      },
    });
    assert.deepEqual(report.cancellations, {
      total: 1,
      reasons: [{ reason: "too_expensive", count: 1 }],
    });
    // Newest first; two on one day come in no promised order.
    assert.deepEqual(
      report.changes.map((row) => row.day),
      ["2026-12-16", "2026-11-06", "2026-11-01", "2026-11-01", "2026-09-10"],
    );
    assert.deepEqual(
      report.changes
        .map((row) =>
          [
            row.day,
            row.kind,
            row.amount,
            row.mrr,
            row.plan,
            row.organization?.name,
          ].join(" "),
        )
        .sort(),
      [
        "2026-09-10 new 3000 3000 team Heron Works",
        "2026-11-01 contraction 1000 2000 team Heron Works",
        "2026-11-01 new 1900 1900 pro Merlin Ltd",
        "2026-11-06 contraction 317 1583 pro Merlin Ltd",
        "2026-12-16 churn 1583 0 pro Merlin Ltd",
      ],
    );

    // One plan alone, and a plan nobody has reads as every plan.
    const pro = await revenueReport(db, { months: 6, now, plan: "pro" });
    assert.equal(pro.plan, "pro");
    // A caller that doesn't say how it sees people is listed no movement.
    assert.deepEqual(pro.changes, []);
    assert.equal(pro.now.mrr, 0);
    assert.equal(pro.series.at(-2)?.mrr, 1583);
    assert.equal(pro.series.at(-2)?.new, 1900);
    assert.equal(pro.series.at(-1)?.churn, 1583);
    assert.equal(pro.cancellations.total, 1);
    const team = await revenueReport(db, { months: 6, now, plan: "team" });
    assert.equal(team.now.mrr, 2000);
    assert.equal(team.cancellations.total, 0);
    assert.equal(
      (await revenueReport(db, { months: 6, now, plan: "enterprise" })).plan,
      null,
    );
    // Pounds: the one order, and no subscriptions.
    const pounds = await revenueReport(db, { months: 6, now, currency: "gbp" });
    assert.equal(pounds.currency, "GBP");
    assert.equal(pounds.now.mrr, 0);
    assert.equal(pounds.totals.revenue.store, 2500);
    assert.equal(pounds.totals.revenue.plans, 0);
    // Before any of it, in March 2026: nothing counts.
    const early = await revenueReport(db, {
      months: 6,
      now: new Date("2026-03-15T12:00:00Z"),
    });
    assert.equal(early.now.mrr, 0);
    assert.equal(early.everPaid, false);
    assert.deepEqual(early.changes, []);

    // Subscriptions from before prices were kept: every price column null,
    // the currency with them. One still paying since June, one cancelled
    // in November with a reason.
    const legacy = await organisation("Legacy Ltd");
    const legacyKey = `legacy${suffix}`;
    await db.insert(schema.subscriptions).values([
      {
        id: `sub_${legacyKey}`,
        organizationId: legacy,
        stripeCustomerId: `cus_${legacyKey}`,
        stripePriceId: "price_pro_test",
        plan: "pro",
        status: "active",
        quantity: 1,
        stripeEventAt: new Date("2026-06-01T09:00:00Z"),
        createdAt: new Date("2026-06-01T09:00:00Z"),
      },
      {
        id: `sub_gone_${suffix}`,
        organizationId: legacy,
        stripeCustomerId: `cus_${legacyKey}`,
        stripePriceId: "price_pro_test",
        plan: "pro",
        status: "canceled",
        quantity: 1,
        canceledAt: new Date("2026-11-28T09:00:00Z"),
        endedAt: new Date("2026-11-28T09:00:00Z"),
        cancellationReason: "cancellation_requested",
        cancellationFeedback: "unused",
        stripeEventAt: new Date("2026-11-28T09:00:00Z"),
        createdAt: new Date("2026-02-01T09:00:00Z"),
      },
    ]);
    const unpriced = await revenueReport(db, { months: 6, now });
    // They're the usual currency's (dollars), and counted, not lost: the
    // live one is warned about, and the cancelled one's reason counts.
    assert.equal(unpriced.currency, "USD");
    assert.equal(unpriced.now.unpriced, 1);
    assert.equal(unpriced.now.mrr, 2000);
    assert.deepEqual(unpriced.cancellations, {
      total: 2,
      reasons: [
        { reason: "too_expensive", count: 1 },
        { reason: "unused", count: 1 },
      ],
    });
    // Months before the cancelled one stopped leave it out, and say so;
    // November opened without both, so there's no honest churn rate.
    assert.equal(unpriced.incompleteBefore, "2026-11-28T09:00:00.000Z");
    assert.deepEqual(unpriced.churn, {
      month: "2026-11",
      churned: 0,
      startMrr: 3000,
      incomplete: true,
      rate: null,
    });
    // One plan's view counts its own; another currency's doesn't.
    assert.equal(
      (await revenueReport(db, { months: 6, now, plan: "team" })).now.unpriced,
      0,
    );
    const elsewhere = await revenueReport(db, {
      months: 6,
      now,
      currency: "GBP",
    });
    assert.equal(elsewhere.now.unpriced, 0);
    assert.equal(elsewhere.cancellations.total, 0);
    assert.equal(elsewhere.incompleteBefore, null);
    // Its renewal on 11 December is the first event to say what the live
    // one pays ($19 a month): the webhook keeps it with no price before.
    await deliver("customer.subscription.created", legacyKey, legacy, {
      shift: 40 * 86_400,
      change(event) {
        event.id = `evt_renewal_${legacyKey}`;
      },
    });
    const [renewal] = await changesOf(`sub_${legacyKey}`);
    assert.equal(renewal?.at.toISOString(), "2026-12-11T08:00:01.000Z");
    assert.deepEqual(
      [renewal?.previousStatus, renewal?.previousAmount, renewal?.amount],
      ["active", null, 1900],
    );
    // It isn't new in December: it counts $19 from June, in every month.
    const renewed = await revenueReport(db, { months: 6, now });
    assert.equal(renewed.now.unpriced, 0);
    assert.deepEqual(
      renewed.series.map((row) => row.mrr),
      report.series.map((row) => row.mrr + 1900),
    );
    assert.deepEqual(
      renewed.series.map((row) => row.new),
      report.series.map((row) => row.new),
    );
    assert.equal(renewed.now.mrr, 3900);
    // The cancelled one never gets another event: its months stay short.
    assert.equal(renewed.incompleteBefore, "2026-11-28T09:00:00.000Z");
    assert.equal(renewed.churn?.rate, null);

    // A change the webhook couldn't keep: the row says Heron's subscription
    // ended on 18 December, the record still says two seats. The row has
    // the last word, so its MRR doesn't count for good.
    await db
      .update(schema.subscriptions)
      .set({
        status: "canceled",
        endedAt: new Date("2026-12-18T09:00:00Z"),
        stripeEventAt: new Date("2026-12-18T09:00:00Z"),
      })
      .where(eq(schema.subscriptions.id, `sub_${heronKey}`));
    const lost = await revenueReport(db, { months: 6, now });
    assert.equal(lost.now.mrr, 1900);
    assert.equal(lost.series.at(-1)?.churn, 1583 + 2000);
    await db
      .update(schema.subscriptions)
      .set({
        status: "active",
        endedAt: null,
        stripeEventAt: new Date(heronChanges[0]?.at ?? 0),
      })
      .where(eq(schema.subscriptions.id, `sub_${heronKey}`));
    assert.equal((await revenueReport(db, { months: 6, now })).now.mrr, 3900);

    // The newsletter's own report now counts invoices less refunds too:
    // Merlin's $19 with $4 back.
    const letters = await newsletterRevenue(db, { days: 60, now });
    assert.deepEqual(
      letters.rows.map((row) => [row.campaign, row.lastTouch.revenue]),
      [
        [
          "autumn-letter",
          [
            { currency: "USD", amount: 7000 },
            { currency: "usd", amount: 1500 },
          ],
        ],
      ],
    );

    // Zephyr, in euros, subscribed two days ago by the clock: something
    // every window holds, whenever this runs.
    await deliver("customer.subscription.created", `zephyr${suffix}`, zephyr, {
      shift: Math.floor(Date.now() / 1000) - 2 * 86_400 - fixtureStart,
      change(event) {
        const subscription = event.data.object;
        subscription.currency = "eur";
        for (const item of subscription.items.data) item.price.currency = "eur";
      },
    });

    // And one of the demo seed's own organisations, a day ago.
    const sample = `sample_revenue_${suffix}`;
    await db.insert(schema.organization).values({
      id: sample,
      name: "Sample Studio",
      slug: `sample-studio-${suffix}`,
    });
    await db.insert(schema.subscriptions).values({
      id: `sub_sample_${suffix}`,
      organizationId: sample,
      stripeCustomerId: `cus_sample_${suffix}`,
      plan: "pro",
      status: "active",
      quantity: 1,
      priceInterval: "month",
      priceIntervalCount: 1,
      priceAmount: 900,
      priceCurrency: "eur",
      stripeEventAt: new Date(Date.now() - 86_400_000),
      createdAt: new Date(Date.now() - 86_400_000),
    });

    // The route: admins and viewers only.
    const boss = await account("Revenue Admin");
    const viewer = await account("Revenue Viewer");
    const member = await account("Revenue Member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const url = "/api/admin/analytics/revenue";
    assert.equal((await call(url)).status, 401);
    assert.equal((await call(url, member.cookie)).status, 403);
    assert.equal((await call(url, owner.cookie)).status, 403);
    const shown = await call(`${url}?currency=EUR`, boss.cookie);
    assert.equal(shown.status, 200, await shown.clone().text());
    const body = revenueReportSchema.parse(await shown.json());
    assert.equal(body.months, 12);
    assert.equal(body.billing, true);
    assert.equal(body.currency, "EUR");
    assert.deepEqual(body.currencies, ["EUR", "GBP", "USD"]);
    assert.equal(body.now.mrr, 2800);
    assert.equal(body.now.arr, 33600);
    // An admin is listed each movement, and whose it was.
    assert.deepEqual(
      body.changes.map((row) => [row.kind, row.amount, row.organization]),
      [
        ["new", 900, { id: sample, name: "Sample Studio" }],
        ["new", 1900, { id: zephyr, name: "Zephyr Holdings" }],
      ],
    );
    // The read-only demo login sees the same totals and charts. A real
    // customer's movement isn't listed for it at all (its day, plan and
    // amount would point at them); the demo seed's own is.
    const demo = await call(`${url}?currency=EUR`, viewer.cookie);
    assert.equal(demo.status, 200);
    const demoText = await demo.text();
    const masked = revenueReportSchema.parse(JSON.parse(demoText));
    assert.deepEqual(masked.now, body.now);
    assert.deepEqual(masked.series, body.series);
    assert.deepEqual(masked.plans, body.plans);
    assert.deepEqual(
      masked.changes.map((row) => [row.kind, row.amount, row.organization]),
      [["new", 900, { id: sample, name: "Sample Studio" }]],
    );
    // In dollars every customer is real: nothing is listed.
    const dollars = revenueReportSchema.parse(
      await (await call(`${url}?currency=USD`, viewer.cookie)).json(),
    );
    assert.deepEqual(dollars.changes, []);
    assert.ok(dollars.series.some((row) => row.mrr > 0));
    assert.ok(
      revenueReportSchema.parse(
        await (await call(`${url}?currency=USD`, boss.cookie)).json(),
      ).changes.length > 0,
    );
    for (const text of [
      demoText,
      await (await call(url, viewer.cookie)).text(),
    ])
      for (const secret of [
        "Zephyr",
        "Merlin",
        "Heron",
        zephyr,
        merlin,
        "@example.com",
        "Jane",
        "Bea Buyer",
        "Gil Giver",
        "budget",
      ])
        assert.equal(text.includes(secret), false, secret);
    // An admin's own answer holds no email address or buyer's name either.
    const whole = await (await call(url, boss.cookie)).text();
    for (const secret of ["@example.com", "Bea Buyer", "Gil Giver", "budget"])
      assert.equal(whole.includes(secret), false, secret);
    // A viewer can't change anything, and there's nothing to change.
    assert.equal((await call(url, viewer.cookie, {})).status, 403);
    // Another window, another plan; an odd window reads as 12 months.
    const two = revenueReportSchema.parse(
      await (await call(`${url}?months=24&plan=pro`, boss.cookie)).json(),
    );
    assert.equal(two.months, 24);
    assert.equal(two.series.length, 24);
    const odd = await call(`${url}?months=7&currency=zzz`, boss.cookie);
    assert.equal(odd.status, 200);
    assert.equal((await odd.json()).months, 12);

    // The agent tool reads the same report, with no customer in it.
    const tool = revenueTools({
      revenue: (input) => revenueReport(db, input),
    }).find((each) => each.name === "revenue_report");
    assert.ok(tool);
    const context = {
      session: { user: { id: boss.id } },
      headers: new Headers(),
    };
    const read = revenueReportSchema.parse(
      await tool.handler(
        tool.input.parse({ currency: "EUR" }),
        context as never,
      ),
    );
    assert.equal(read.months, 12);
    assert.equal(read.now.mrr, 2800);
    assert.deepEqual(
      read.changes.map((row) => [row.kind, row.amount, row.organization]),
      [
        ["new", 900, null],
        ["new", 1900, null],
      ],
    );
    assert.equal(JSON.stringify(read).includes("Zephyr"), false);
    // Called by the read-only demo login, it lists the demo seed's alone.
    const demoRead = revenueReportSchema.parse(
      await tool.handler(tool.input.parse({ currency: "EUR" }), {
        session: { user: { id: viewer.id, role: "viewer" } },
        headers: new Headers(),
      } as never),
    );
    assert.equal(demoRead.now.mrr, 2800);
    assert.deepEqual(
      demoRead.changes.map((row) => [row.kind, row.amount, row.organization]),
      [["new", 900, null]],
    );
    assert.deepEqual(tool.input.parse({}), { months: 12 });
    assert.throws(() => tool.input.parse({ months: 7 }));
    assert.throws(() => tool.input.parse({ months: 6, customer: "x" }));
    const unwired = revenueTools({}).find(
      (each) => each.name === "revenue_report",
    );
    await assert.rejects(
      unwired?.handler({}, context as never) ?? Promise.resolve(),
      /isn't available/,
    );

    // With Stripe's keys unset the view says billing is off, and still
    // shows what was sold before.
    const offEnv = readEnvironment({
      DATABASE_URL: made.urls[0],
      BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
      BETTER_AUTH_URL: "http://localhost:4300",
      APP_ORIGIN: "http://localhost:4300",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    });
    const offApp = createApp(db, createAuth(db, offEnv), offEnv);
    const off = await offApp.request(url, {
      headers: { cookie: boss.cookie, origin: offEnv.APP_ORIGIN },
    });
    assert.equal(off.status, 200, await off.clone().text());
    const offBody = revenueReportSchema.parse(await off.json());
    assert.equal(offBody.billing, false);
    assert.equal(offBody.everPaid, true);
  } finally {
    await pool.end();
    await made.drop();
  }
});
