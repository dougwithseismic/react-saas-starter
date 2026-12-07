/*
 * Monthly or yearly (PRD 125), against a stand-in for Stripe's API with
 * signed webhook payloads: checkout at either price, the webhook writing
 * which one is paid, Switch to yearly asked of Stripe and shown only once
 * the webhook writes it, a declined card, the yearly offer made once before
 * a renewal (emailed to owners, put away with Not now), and a yearly
 * subscription getting the plan's metered prices.
 */
import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { samplePlanNote } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import {
  type BillingGateway,
  PaymentDeclined,
  type PlanPrice,
} from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_yearly_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

test("monthly or yearly: checkout, Switch to yearly through Stripe, and the offer", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_yearly",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_PRO_YEARLY: "price_pro_yearly_test",
    // Team is sold monthly only.
    STRIPE_PRICE_TEAM: "price_team_test",
    STRIPE_USAGE_PRICE_PRO: "price_usage_pro_test",
    // The starter's demo: its plans are samples.
    DEMO_EMAIL: "demo@example.com",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const captured: { event: string; plan?: string }[] = [];
  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const switches: Parameters<NonNullable<BillingGateway["switchPrice"]>>[0][] =
    [];
  const added: Parameters<NonNullable<BillingGateway["addPrices"]>>[0][] = [];
  let decline: string | null = null;
  const stripePrices: Record<string, PlanPrice> = {
    price_pro_test: {
      unitAmount: 1900,
      currency: "usd",
      interval: "month",
      count: 1,
    },
    price_pro_yearly_test: {
      unitAmount: 19000,
      currency: "usd",
      interval: "year",
      count: 1,
    },
  };
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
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
    async planPrice(priceId) {
      const price = stripePrices[priceId];
      if (!price) throw new Error(`No such price: ${priceId}`);
      return price;
    },
    async switchPrice(input) {
      switches.push(input);
      if (decline) throw new PaymentDeclined(decline);
    },
    async addPrices(input) {
      added.push(input);
    },
  };
  const sent: { message: Parameters<SendEmail>[0]; key?: string }[] = [];
  const sendEmail: SendEmail = async (message, options) => {
    sent.push({ message, key: options?.idempotencyKey });
  };
  const billing = createBilling(db, env, {
    gateway,
    sendEmail,
    analytics: {
      capture(event: string, _userId: string, properties?: { plan?: string }) {
        captured.push({ event, plan: properties?.plan });
      },
      identify() {},
      async shutdown() {},
    },
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);
  const users: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const ipBase = randomInt(1, 200);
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
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id as string, cookie };
  }
  function call(path: string, cookie: string, body?: unknown) {
    return app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function deliver(name: string, organizationId: string, userId: string) {
    const payload = readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    )
      .replaceAll("{{suffix}}", suffix)
      .replaceAll("{{organizationId}}", organizationId)
      .replaceAll("{{userId}}", userId);
    events.push(JSON.parse(payload).id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
    // What the webhook asks of Stripe runs after its commit.
    await new Promise((done) => setImmediate(done));
  }
  try {
    // Site pricing cards, paywalls and the sign-up page ask, signed out,
    // which plans checkout sells (Pro and Team), and which yearly: Pro, not
    // Team, whose yearly label has no Stripe price here.
    const sold = await app.request("/api/billing/plans");
    assert.equal(sold.status, 200);
    // On the starter's demo (DEMO_EMAIL set) they're samples.
    assert.deepEqual(await sold.json(), {
      sold: ["pro", "team"],
      yearly: ["pro"],
      samples: true,
    });
    // None while billing is off, labels or not.
    const off = readEnvironment({
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
      BETTER_AUTH_URL: "http://localhost:4300",
      APP_ORIGIN: "http://localhost:4300",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      STRIPE_PRICE_PRO_YEARLY: "price_pro_yearly_test",
    });
    // A buyer's own copy, without DEMO_EMAIL, sells its own plans.
    assert.deepEqual(createBilling(db, off).plans(), {
      sold: [],
      yearly: [],
      samples: false,
    });

    const owner = await signup("owner", 0);
    const member = await signup("member", 1);
    const created = await call("/api/auth/organization/create", owner.cookie, {
      name: "Merlin",
      slug: `merlin-${suffix}`,
    });
    assert.equal(created.status, 200, await created.clone().text());
    const org = (await created.json()) as { id: string };
    orgs.push(org.id);
    await db.insert(schema.member).values({
      id: crypto.randomUUID(),
      organizationId: org.id,
      userId: member.id,
      role: "member",
    });
    const billingPath = `/api/organizations/${org.id}/billing`;
    const summary = async (cookie = owner.cookie) => {
      const response = await call(billingPath, cookie);
      assert.equal(response.status, 200, await response.clone().text());
      return response.json();
    };

    // What checkout sells: Pro both ways, Team monthly.
    const fresh = await summary();
    assert.deepEqual(fresh.checkoutPrices, [
      { plan: "pro", interval: "month" },
      { plan: "pro", interval: "year" },
      { plan: "team", interval: "month" },
    ]);
    assert.equal(fresh.yearly, null);

    // Yearly checkout: the yearly price, and no metered price (Checkout
    // can't mix a monthly one in).
    const yearlyCheckout = await call(`${billingPath}/checkout`, owner.cookie, {
      plan: "pro",
      interval: "year",
    });
    assert.equal(
      yearlyCheckout.status,
      200,
      await yearlyCheckout.clone().text(),
    );
    assert.equal(checkouts[0]?.priceId, "price_pro_yearly_test");
    assert.equal(checkouts[0]?.usagePriceIds, undefined);
    // The starter's demo sells sample plans, and Checkout says so.
    assert.equal(checkouts[0]?.note, samplePlanNote);
    // Monthly, as before: the monthly price with its metered one.
    assert.equal(
      (await call(`${billingPath}/checkout`, owner.cookie, { plan: "pro" }))
        .status,
      200,
    );
    assert.equal(checkouts[1]?.priceId, "price_pro_test");
    assert.deepEqual(checkouts[1]?.usagePriceIds, ["price_usage_pro_test"]);
    // A plan not sold yearly says so.
    const teamYearly = await call(`${billingPath}/checkout`, owner.cookie, {
      plan: "team",
      interval: "year",
    });
    assert.equal(teamYearly.status, 400);
    assert.match(
      (await teamYearly.json()).error.message,
      /Team isn't sold yearly/,
    );

    // Monthly: the webhook writes the price's period and amount.
    await deliver("customer.subscription.created", org.id, owner.id);
    const [stored] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    assert.equal(stored?.priceInterval, "month");
    assert.equal(stored?.priceIntervalCount, 1);
    assert.equal(stored?.priceAmount, 1900);
    assert.equal(stored?.priceCurrency, "usd");
    // A monthly subscription has its metered price from Checkout.
    assert.equal(added.length, 0);
    const monthly = await summary();
    assert.equal(monthly.subscription.interval, "month");
    // Owners see Stripe's prices and the saving; members see no switch.
    assert.deepEqual(monthly.yearly, {
      monthlyAmount: 1900,
      yearlyAmount: 19000,
      currency: "usd",
      quantity: 1,
      saving: 16,
      offer: null,
    });
    assert.equal((await summary(member.cookie)).yearly, null);

    // The offer, a few days before the renewal: made once, emailed to the
    // owner, shown in Billing until Not now.
    await db
      .update(schema.subscriptions)
      .set({ currentPeriodEnd: new Date(Date.now() + 3 * 864e5) })
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    // Renewing sooner, subscriptions the offer skips (yearly, the demo's
    // samples, a payment failing) fill more than a batch, and still don't
    // keep the monthly one from its offer.
    const crowd = `org_crowd_${suffix}`;
    await db
      .insert(schema.organization)
      .values({ id: crowd, name: "Crowd", slug: `crowd-${suffix}` });
    orgs.push(crowd);
    const sooner = new Date(Date.now() + 2 * 864e5);
    await db.insert(schema.subscriptions).values(
      Array.from({ length: 102 }, (_, index) => ({
        id: `sub_crowd_${index}_${suffix}`,
        organizationId: crowd,
        stripeCustomerId:
          index === 100 ? `sample_cus_${suffix}` : `cus_crowd_${suffix}`,
        stripePriceId: index < 100 ? "price_pro_yearly_test" : "price_pro_test",
        plan: "pro",
        status: "active",
        priceInterval: index < 100 ? "year" : "month",
        priceIntervalCount: 1,
        currentPeriodEnd: sooner,
        paymentFailedAt: index === 101 ? new Date() : null,
        stripeEventAt: new Date(),
      })),
    );
    assert.equal(await billing.yearly.sweep(), 1);
    assert.equal(await billing.yearly.sweep(), 0, "once a term");
    const offers = await db
      .select()
      .from(schema.billingYearlyOffers)
      .where(eq(schema.billingYearlyOffers.organizationId, org.id));
    assert.equal(offers.length, 1);
    const offer = offers[0];
    assert.ok(offer?.emailedAt);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.message.email, `owner-${suffix}@example.com`);
    assert.equal(sent[0]?.message.kind, "notice");
    assert.equal(
      (sent[0]?.message as { subject?: string } | undefined)?.subject,
      "Pay yearly for Pro and save 16%",
    );
    assert.equal(sent[0]?.key, `yearly-offer-${offer.id}-${owner.id}`);
    const offered = await summary();
    assert.equal(offered.yearly.offer.id, offer.id);
    const dismissPath = `${billingPath}/yearly-offers/${offer.id}/dismiss`;
    assert.equal((await call(dismissPath, member.cookie, {})).status, 403);
    assert.equal(
      (
        await call(
          `${billingPath}/yearly-offers/nope/dismiss`,
          owner.cookie,
          {},
        )
      ).status,
      404,
    );
    assert.equal((await call(dismissPath, owner.cookie, {})).status, 204);
    assert.equal((await summary()).yearly.offer, null);
    // Dismissed once: a second Not now keeps when and by whom.
    const [first] = await db
      .select()
      .from(schema.billingYearlyOffers)
      .where(eq(schema.billingYearlyOffers.id, offer.id));
    assert.equal((await call(dismissPath, owner.cookie, {})).status, 204);
    const [second] = await db
      .select()
      .from(schema.billingYearlyOffers)
      .where(eq(schema.billingYearlyOffers.id, offer.id));
    assert.deepEqual(second?.dismissedAt, first?.dismissedAt);
    assert.equal(second?.dismissedBy, owner.id);

    // Switch to yearly: members can't; a declined card changes nothing.
    const yearlyPath = `${billingPath}/yearly`;
    assert.equal((await call(yearlyPath, member.cookie, {})).status, 403);
    decline = "Your card was declined.";
    const declined = await call(yearlyPath, owner.cookie, {});
    assert.equal(declined.status, 402);
    assert.match(
      (await declined.json()).error.message,
      /^The card was declined, so nothing changed: Your card was declined\./,
    );
    decline = null;
    const asked = await call(yearlyPath, owner.cookie, {});
    assert.equal(asked.status, 202, await asked.clone().text());
    assert.deepEqual(await asked.json(), { requested: true });
    const { idempotencyKey, ...switched } = switches.at(-1) ?? {};
    assert.deepEqual(switched, {
      subscriptionId: `sub_${suffix}`,
      fromPriceId: "price_pro_test",
      priceId: "price_pro_yearly_test",
      trialing: false,
    });
    // Keyed by ten seconds, so a try after the declined card is updated
    // isn't Stripe replaying the decline.
    assert.match(
      idempotencyKey ?? "",
      new RegExp(`^yearly-sub_${suffix}-price_pro_test-\\d+$`),
    );
    assert.ok(
      captured.some(
        (entry) =>
          entry.event === "billing.yearly_switch_requested" &&
          entry.plan === "pro",
      ),
    );
    // Nothing written until Stripe's webhook says so.
    assert.equal((await summary()).subscription.interval, "month");

    // The webhook writes it: yearly, the plan's entitlements unchanged, its
    // metered price asked for, and no switch offered again.
    await deliver("customer.subscription.updated.yearly", org.id, owner.id);
    const paidYearly = await summary();
    assert.equal(paidYearly.subscription.interval, "year");
    assert.equal(paidYearly.plan, "pro");
    assert.equal(paidYearly.entitlements.seats, 5);
    assert.equal(paidYearly.yearly, null);
    assert.equal(added.length, 1);
    const { idempotencyKey: addKey, ...addition } = added[0] ?? {};
    assert.deepEqual(addition, {
      subscriptionId: `sub_${suffix}`,
      priceIds: ["price_usage_pro_test"],
    });
    // A new key each hour, so a failed add is asked again.
    assert.match(
      addKey ?? "",
      new RegExp(`^usage-prices-sub_${suffix}-price_usage_pro_test-\\d+$`),
    );
    const again = await call(yearlyPath, owner.cookie, {});
    assert.equal(again.status, 409);
    assert.match((await again.json()).error.message, /already paid yearly/);
    assert.equal(await billing.yearly.sweep(), 0, "no offer to a yearly plan");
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
