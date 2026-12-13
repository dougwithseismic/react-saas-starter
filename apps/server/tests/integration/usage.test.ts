import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { type BillingSummary, usageLimitCode } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { hello } from "../../src/modules/hooks/examples.js";
import { defineApp } from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

const webhookSecret = "whsec_starter_usage_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const base = {
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
};
const keys = {
  STRIPE_SECRET_KEY: "sk_test_starter_usage",
  STRIPE_WEBHOOK_SECRET: webhookSecret,
  STRIPE_PRICE_PRO: "price_pro_test",
  STRIPE_PRICE_TEAM: "price_team_test",
  STRIPE_USAGE_PRICE_PRO: "price_usage_pro_test",
  STRIPE_USAGE_PRICE_TEAM: "price_usage_team_test",
};
type Reported = Parameters<NonNullable<BillingGateway["reportUsage"]>>[0];
type Sent = { email: string; subject?: string; body?: string; url?: string };

// Stands in for the Stripe API; nothing here reaches Stripe. Meter events
// are recorded, and the next `fail` of them throw.
function fakeGateway(suffix: string) {
  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const reported: Reported[] = [];
  const state = { fail: 0 };
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
    },
    async createPortal() {
      return "https://billing.stripe.com/p/session/test";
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
    async reportUsage(input) {
      if (state.fail > 0) {
        state.fail -= 1;
        throw new Error("Stripe is down");
      }
      reported.push(input);
    },
  };
  return { gateway, checkouts, reported, state };
}

function fakeEmail() {
  const sent: Sent[] = [];
  const sendEmail = (async (message: Sent) => {
    sent.push(message);
  }) as unknown as SendEmail;
  return { sent, sendEmail };
}

function server(
  env: ReturnType<typeof readEnvironment>,
  db: ReturnType<typeof createDatabase>["db"],
  billing: ReturnType<typeof createBilling>,
) {
  const appEvents = createAppEvents(db, {
    app: defineApp({ routes: [hello] }),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    seats: billing.seats,
  });
  return createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    appEvents,
  );
}

// Signs people up, makes their organisation and calls the app's routes.
function harness(app: ReturnType<typeof createApp>, suffix: string) {
  const ipBase = randomInt(1, 200);
  let index = 0;
  const users: string[] = [];
  const orgs: string[] = [];
  async function request(path: string, body?: unknown, cookie?: string) {
    index += 1;
    return app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        origin: base.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `198.51.${100 + (index % 50)}.${ipBase}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(path: string, body: unknown, cookie: string) {
    const response = await request(path, body, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  async function owner(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await request("/api/auth/sign-up/email", {
      email,
      name,
      password: "correct-horse-battery-staple",
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    const org = await ok(
      "/api/auth/organization/create",
      { name: `${name} Ltd`, slug: `${name}-${suffix}` },
      cookie,
    );
    orgs.push(org.id);
    await ok(
      "/api/auth/organization/set-active",
      { organizationId: org.id },
      cookie,
    );
    return { email, cookie, organizationId: org.id as string };
  }
  return { request, ok, owner, users, orgs };
}

// Signs and posts a customer.subscription.updated event for a plan, in a
// period that started two days ago.
function deliverer(app: ReturnType<typeof createApp>, events: string[]) {
  const started = Math.floor(Date.now() / 1000) - 2 * 86_400;
  return async (
    organizationId: string,
    suffix: string,
    priceId: string,
    customer?: string,
  ) => {
    const event = JSON.parse(
      readFileSync(
        new URL(
          "../fixtures/stripe/customer.subscription.updated.seats.json",
          import.meta.url,
        ),
        "utf8",
      )
        .replaceAll("{{suffix}}", suffix)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", ""),
    );
    event.id = `evt_usage_${events.length}_${suffix}`;
    if (customer) event.data.object.customer = customer;
    event.created = Math.floor(Date.now() / 1000) + events.length;
    const [item] = event.data.object.items.data;
    item.price.id = priceId;
    item.quantity = 1;
    item.current_period_start = started;
    item.current_period_end = started + 30 * 86_400;
    // The plan's metered price rides along on its own item.
    event.data.object.items.data.push({
      ...structuredClone(item),
      id: `si_usage_${suffix}`,
      quantity: undefined,
      price: { ...item.price, id: "price_usage_pro_test" },
    });
    const payload = JSON.stringify(event);
    events.push(event.id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
  };
}

const usageOf = async (
  ok: (path: string, body: unknown, cookie: string) => Promise<unknown>,
  organizationId: string,
  cookie: string,
) => {
  const summary = (await ok(
    `/api/organizations/${organizationId}/billing`,
    undefined,
    cookie,
  )) as BillingSummary;
  return summary.usage ?? [];
};

test("usage counts once per key, warns owners at 80%, refuses past a cap and reaches Stripe", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({ ...base, ...keys });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const { gateway, checkouts, reported, state } = fakeGateway(suffix);
  const { sent, sendEmail } = fakeEmail();
  const billing = createBilling(db, env, { gateway, sendEmail });
  const app = server(env, db, billing);
  const { request, ok, owner, users, orgs } = harness(app, suffix);
  const events: string[] = [];
  const deliver = deliverer(app, events);
  try {
    const ada = await owner("ada");
    const { organizationId, cookie } = ada;
    // Free has no API calls: nothing to show.
    assert.deepEqual(await usageOf(ok, organizationId, cookie), []);

    // Checkout adds Pro's metered price beside the plan.
    await ok(
      `/api/organizations/${organizationId}/billing/checkout`,
      { plan: "pro" },
      cookie,
    );
    assert.deepEqual(checkouts[0]?.usagePriceIds, ["price_usage_pro_test"]);
    await deliver(organizationId, suffix, "price_pro_test");

    // Counted once per idempotency key.
    assert.deepEqual(
      await billing.recordUsage(organizationId, "apiCalls", 7_999, "batch-1"),
      { counted: true, used: 7_999, included: 10_000 },
    );
    assert.deepEqual(
      await billing.recordUsage(organizationId, "apiCalls", 7_999, "batch-1"),
      { counted: false, used: 7_999, included: 10_000 },
    );
    // The example route counts each call: this one reaches 80%.
    const greeted = await request("/api/app/hello?name=Ada", undefined, cookie);
    assert.equal(greeted.status, 200, await greeted.clone().text());
    const [meter] = await usageOf(ok, organizationId, cookie);
    assert.ok(meter);
    assert.equal(meter.used, 8_000);
    assert.equal(meter.included, 10_000);
    assert.equal(meter.level, "warning");
    assert.equal(meter.capped, true);
    assert.equal(meter.overage, 0);
    assert.equal(meter.price, null);
    // Two days into thirty: about fifteen times as much by the end.
    assert.ok(meter.projected);
    assert.ok(Math.abs(meter.projected.used - 120_000) < 200);
    assert.equal(meter.currency, "GBP");

    // The reporter sends each recording to Stripe as a meter event and
    // emails the owner the 80% warning, once.
    assert.equal(await billing.usage.report(), 2);
    const stored = await db
      .select()
      .from(schema.usageEvents)
      .where(eq(schema.usageEvents.organizationId, organizationId));
    assert.equal(stored.length, 2);
    assert.ok(stored.every((row) => row.state === "reported"));
    assert.deepEqual(
      reported.map(({ eventName, customerId, value }) => ({
        eventName,
        customerId,
        value,
      })),
      [
        { eventName: "api_calls", customerId: `cus_${suffix}`, value: 7_999 },
        { eventName: "api_calls", customerId: `cus_${suffix}`, value: 1 },
      ],
    );
    assert.deepEqual(
      reported.map((each) => each.identifier).sort(),
      stored.map((row) => row.id).sort(),
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.email, ada.email);
    assert.match(sent[0]?.subject ?? "", /used 80% of its api calls/);
    assert.equal(
      sent[0]?.url,
      `${env.APP_ORIGIN}/organisation/billing?organisationId=${organizationId}`,
    );
    assert.equal(await billing.usage.report(), 0);
    assert.equal(sent.length, 1);

    // Stripe refuses the next one: it waits and is tried again.
    state.fail = 1;
    await billing.recordUsage(organizationId, "apiCalls", 2_000, "batch-2");
    assert.equal(await billing.usage.report(), 0);
    const [waiting] = await db
      .select()
      .from(schema.usageEvents)
      .where(eq(schema.usageEvents.idempotencyKey, "batch-2"));
    assert.equal(waiting?.state, "pending");
    assert.equal(waiting?.attempts, 1);
    assert.equal(waiting?.lastError, "Stripe is down");
    assert.ok((waiting?.nextAttemptAt.getTime() ?? 0) > Date.now() + 50_000);
    assert.equal(await billing.usage.report(), 0, "not due yet");
    await db
      .update(schema.usageEvents)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(schema.usageEvents.idempotencyKey, "batch-2"));
    assert.equal(await billing.usage.report(), 1);
    assert.equal(reported.at(-1)?.value, 2_000);
    // It used Pro's allowance up: a second email says so and names Team.
    assert.equal(sent.length, 2);
    assert.match(sent[1]?.subject ?? "", /used all its api calls/);
    assert.match(sent[1]?.body ?? "", /Upgrade to Team in Billing/);

    // Past the cap, the route answers 402 with the plan that lifts it, and
    // nothing is counted or stored.
    const refused = await request("/api/app/hello", undefined, cookie);
    assert.equal(refused.status, 402);
    const body = (await refused.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, usageLimitCode);
    assert.match(body.error.message, /Pro includes 10,000 calls/);
    assert.match(body.error.message, /Upgrade to Team in Billing/);
    await assert.rejects(
      billing.recordUsage(organizationId, "apiCalls", 1, "one-more"),
      { status: 402 },
    );
    const [full] = await usageOf(ok, organizationId, cookie);
    assert.equal(full?.used, 10_000);
    assert.equal(full?.level, "exhausted");
    assert.equal(
      (
        await db
          .select()
          .from(schema.usageEvents)
          .where(eq(schema.usageEvents.organizationId, organizationId))
      ).length,
      3,
    );

    // Team includes more and bills past it: no cap, and Billing shows the
    // overage and what it costs.
    await deliver(organizationId, suffix, "price_team_test");
    await billing.recordUsage(organizationId, "apiCalls", 140_000, "batch-3");
    const [team] = await usageOf(ok, organizationId, cookie);
    assert.equal(team?.used, 150_000);
    assert.equal(team?.included, 100_000);
    assert.equal(team?.capped, false);
    assert.equal(team?.overage, 50_000);
    assert.equal(team?.overageCost, 2_500);
    assert.deepEqual(team?.price, { amount: 50, per: 1000 });
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});

test("recordings at a cap line up: exactly what's left is counted", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({ ...base, ...keys });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const { gateway } = fakeGateway(suffix);
  const billing = createBilling(db, env, { gateway, sendEmail: null });
  const app = server(env, db, billing);
  const { owner, users, orgs } = harness(app, suffix);
  const events: string[] = [];
  try {
    const { organizationId } = await owner("grace");
    await deliverer(app, events)(organizationId, suffix, "price_pro_test");
    await billing.recordUsage(organizationId, "apiCalls", 9_995, "start");
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        billing.recordUsage(organizationId, "apiCalls", 1, `call-${i}`),
      ),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 5);
    assert.ok(
      results.every(
        (r) =>
          r.status === "fulfilled" ||
          (r.reason as { status?: number }).status === 402,
      ),
    );
    const [period] = await db
      .select()
      .from(schema.usagePeriods)
      .where(eq(schema.usagePeriods.organizationId, organizationId));
    assert.equal(period?.used, 10_000);
    const alerts = await db
      .select()
      .from(schema.usageAlerts)
      .where(eq(schema.usageAlerts.organizationId, organizationId));
    assert.deepEqual(alerts.map((row) => row.level).sort(), [
      "exhausted",
      "warning",
    ]);

    // Settled events go after 90 days; pending ones wait to be reported.
    const mine = eq(schema.usageEvents.organizationId, organizationId);
    await db
      .update(schema.usageEvents)
      .set({ occurredAt: sql`now() - interval '91 days'` })
      .where(mine);
    await db
      .update(schema.usageEvents)
      .set({ state: "reported" })
      .where(and(mine, eq(schema.usageEvents.idempotencyKey, "start")));
    assert.ok((await billing.usage.prune()) >= 1);
    const left = await db
      .select({ key: schema.usageEvents.idempotencyKey })
      .from(schema.usageEvents)
      .where(mine);
    assert.equal(left.length, 5);
    assert.ok(left.every((row) => row.key !== "start"));
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});

test("usage stays local without Stripe keys or for the demo's sample customer", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    ...base,
    STRIPE_SECRET_KEY: "",
    STRIPE_WEBHOOK_SECRET: "",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const { sent, sendEmail } = fakeEmail();
  const billing = createBilling(db, env, { sendEmail });
  const { ok, owner, users, orgs } = harness(server(env, db, billing), suffix);
  const keyed = readEnvironment({ ...base, ...keys });
  const { gateway, reported } = fakeGateway(suffix);
  const on = createBilling(db, keyed, { gateway, sendEmail: null });
  const onApp = server(keyed, db, on);
  const events: string[] = [];
  try {
    // Billing off: nothing can be bought, so nothing is refused, even on
    // Free. Usage is counted and shown, and stays local.
    const hopper = await owner("hopper");
    await billing.recordUsage(hopper.organizationId, "apiCalls", 3, "a");
    const [meter] = await usageOf(ok, hopper.organizationId, hopper.cookie);
    assert.equal(meter?.used, 3);
    assert.equal(meter?.included, 0);
    assert.equal(meter?.capped, false);
    assert.equal(meter?.level, "ok");
    assert.equal(await billing.usage.report(), 0);
    // With keys, Free has no API calls to use.
    await assert.rejects(
      on.recordUsage(hopper.organizationId, "apiCalls", 1, "b"),
      (error: { status?: number; message?: string }) =>
        error.status === 402 &&
        /^Free doesn't include/.test(error.message ?? ""),
    );
    // The demo's sample organisation is never sent to Stripe.
    const demo = await owner("sample");
    await deliverer(onApp, events)(
      demo.organizationId,
      suffix,
      "price_team_test",
      `sample_cus_${suffix}`,
    );
    await on.recordUsage(demo.organizationId, "apiCalls", 5, "c");
    assert.equal(await on.usage.report(), 0);
    assert.deepEqual(reported, []);
    const rows = await db
      .select({ state: schema.usageEvents.state })
      .from(schema.usageEvents)
      .where(inArray(schema.usageEvents.organizationId, orgs));
    assert.deepEqual(
      rows.map((row) => row.state),
      ["local", "local"],
    );
    assert.equal(sent.length, 0);
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
