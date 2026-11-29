import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { experimentCreateSchema } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { seeded } from "../../src/modules/experiments/stats.js";

// PRD 62: refunds and lost chargebacks take a first payment's revenue back
// out of the revenue test it was booked on. Every Stripe event goes through
// the signed webhook with the stored fixtures; nothing calls Stripe.

const webhookSecret = "whsec_starter_refunds_in_tests";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

test("refunds and lost chargebacks come back out of revenue tests", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_refunds",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const experiments = createExperiments(db, { random: seeded(62) });
  const unused = async () => {
    throw new Error("not used");
  };
  // Which invoice each payment intent paid, as Stripe would answer.
  const invoiceFor = new Map<string, string>();
  const gateway: BillingGateway = {
    createCustomer: unused,
    createCheckout: unused,
    createPortal: unused,
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment(paymentIntentId) {
      return invoiceFor.get(paymentIntentId) ?? null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: experiments.hooks,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    experiments,
  );
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const pageId = `page-ref-${suffix}`;
  const adminId = `user-ref-${suffix}`;
  const users: string[] = [adminId];
  const orgs: string[] = [];
  const events: string[] = [];
  const invoices: string[] = [];
  let experimentId: string | null = null;
  const assignments = schema.experimentAssignments;

  async function webhook(event: { id: string }) {
    events.push(event.id);
    const payload = JSON.stringify(event);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
    return payload;
  }
  // The same signed payload again, as Stripe redelivers it.
  async function redeliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
  }
  const invoiceId = (key: string) => {
    const id = `in_ref_${key}_${suffix}`;
    if (!invoices.includes(id)) invoices.push(id);
    invoiceFor.set(`pi_ref_${key}_${suffix}`, id);
    return id;
  };
  type Customer = { key: string; org: string; user: string };
  function paid(
    customer: Customer,
    key: string,
    amounts: { paid: number; tax: number },
  ) {
    const event = fixture("invoice.paid");
    event.id = `evt_ref_paid_${key}_${suffix}`;
    const invoice = event.data.object;
    invoice.id = invoiceId(key);
    invoice.amount_due = amounts.paid;
    invoice.amount_paid = amounts.paid;
    invoice.subtotal = amounts.paid - amounts.tax;
    invoice.total = amounts.paid;
    invoice.total_taxes = amounts.tax
      ? [
          {
            amount: amounts.tax,
            tax_behavior: "exclusive",
            tax_rate_details: null,
            taxability_reason: "standard_rated",
            taxable_amount: amounts.paid - amounts.tax,
            type: "tax_rate_details",
          },
        ]
      : [];
    invoice.customer = `cus_ref_${customer.org}`;
    invoice.parent.subscription_details.subscription = `sub_ref_${customer.key}_${suffix}`;
    invoice.parent.subscription_details.metadata.organizationId = customer.org;
    invoice.parent.subscription_details.metadata.userId = customer.user;
    return webhook(event);
  }
  // charge.refunded: Stripe sends the charge with its running refund total.
  function refunded(
    customer: Customer,
    key: string,
    eventKey: string,
    charge: { amount: number; refunded: number },
  ) {
    const event = fixture("charge.refunded");
    event.id = `evt_ref_refund_${eventKey}_${suffix}`;
    const object = event.data.object;
    invoiceId(key);
    object.id = `ch_ref_${key}_${suffix}`;
    object.amount = charge.amount;
    object.amount_captured = charge.amount;
    object.amount_refunded = charge.refunded;
    object.refunded = charge.refunded >= charge.amount;
    object.customer = `cus_ref_${customer.org}`;
    object.payment_intent = `pi_ref_${key}_${suffix}`;
    return webhook(event);
  }
  function disputed(
    key: string,
    eventKey: string,
    amount: number,
    status = "lost",
  ) {
    const event = fixture("charge.dispute.closed");
    event.id = `evt_ref_dispute_${eventKey}_${suffix}`;
    const dispute = event.data.object;
    invoiceId(key);
    dispute.id = `dp_ref_${key}_${suffix}`;
    dispute.amount = amount;
    dispute.charge = `ch_ref_${key}_${suffix}`;
    dispute.payment_intent = `pi_ref_${key}_${suffix}`;
    dispute.status = status;
    return webhook(event);
  }

  try {
    await db.insert(schema.user).values({
      id: adminId,
      name: "Ada",
      email: `ada-ref-${suffix}@example.test`,
      role: "admin",
    });
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `refunds-${suffix}`,
      title: "Refunds",
      content: {},
      published: { title: "Refunds", description: "", content: {} },
      publishedAt: new Date(),
    });
    const bandit = await experiments.create(
      adminId,
      experimentCreateSchema.parse({
        name: "Refunds",
        kind: "page",
        pageId,
        goal: { type: "subscribe" },
        allocation: "bandit",
        reward: "revenue",
      }),
    );
    experimentId = bandit.id;
    await experiments.act(bandit.id, { action: "start" });

    // A new customer: an organisation of one, assigned to the test.
    async function customer(key: string): Promise<Customer> {
      const org = `org-ref-${key}-${suffix}`;
      const user = `user-ref-${key}-${suffix}`;
      orgs.push(org);
      users.push(user);
      await db.insert(schema.user).values({
        id: user,
        name: key,
        email: `ref-${key}-${suffix}@example.test`,
      });
      await db
        .insert(schema.organization)
        .values({ id: org, name: key, slug: `ref-${key}-${suffix}` });
      await db.insert(schema.member).values({
        id: randomUUID(),
        organizationId: org,
        userId: user,
        role: "owner",
      });
      await experiments.assign({
        experimentIds: [bandit.id],
        visitorId: randomUUID(),
        userId: user,
        bot: false,
        admin: false,
        device: "desktop",
      });
      return { key, org, user };
    }
    const row = async (who: Customer) => {
      const [found] = await db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.experimentId, bandit.id),
            eq(assignments.userId, who.user),
          ),
        );
      assert.ok(found);
      return found;
    };
    const revenueOf = async (who: Customer) => (await row(who)).revenue;
    const variantRevenue = async (variantId: string) =>
      (await experiments.results(bandit.id)).variants.find(
        (variant) => variant.variantId === variantId,
      )?.revenue ?? 0;

    // A full refund returns the assignment to zero, and the variant's total
    // drops by what was booked. Revenue is net of tax, and so is what a
    // refund takes back: refunding the whole $24 (tax included) removes the
    // $20 booked, not $24.
    const full = await customer("full");
    await paid(full, "full", { paid: 2400, tax: 400 });
    assert.equal(await revenueOf(full), 2000);
    const fullVariant = (await row(full)).variantId;
    const before = await variantRevenue(fullVariant);
    assert.deepEqual((await experiments.results(bandit.id)).refunds, {
      payments: 0,
      amount: 0,
    });
    // The arm's payers, conversions and currency, from the whole test's sums
    // and from the by-device breakdown (each counts payers its own way).
    const armOf = async () => {
      const results = await experiments.results(bandit.id);
      const whole = results.variants.find(
        (variant) => variant.variantId === fullVariant,
      );
      const byDevice = await experiments.segments(bandit.id, "device");
      const desktop = byDevice.groups
        .find((group) => group.value === "desktop")
        ?.variants.find((variant) => variant.variantId === fullVariant);
      return {
        payers: whole?.payers,
        conversions: whole?.conversions,
        currency: results.currency,
        segmentPayers: desktop?.payers,
        segmentConversions: desktop?.conversions,
        segmentCurrency: byDevice.currency,
      };
    };
    const beforeRefund = await armOf();
    assert.equal(beforeRefund.payers, 1);
    assert.equal(beforeRefund.segmentPayers, 1);
    assert.equal(beforeRefund.currency, "usd");
    await refunded(full, "full", "full", { amount: 2400, refunded: 2400 });
    assert.equal(await revenueOf(full), 0);
    assert.equal(await variantRevenue(fullVariant), before - 2000);
    // The payer rule: a fully refunded payment no longer counts as a payer,
    // but the conversion stays and the test keeps its currency.
    assert.deepEqual(await armOf(), {
      ...beforeRefund,
      payers: (beforeRefund.payers ?? 0) - 1,
      segmentPayers: (beforeRefund.segmentPayers ?? 0) - 1,
    });
    assert.deepEqual((await experiments.results(bandit.id)).refunds, {
      payments: 1,
      amount: 2000,
    });
    // It stays booked at 0, so a later payment from the same customer never
    // books it afresh.
    await paid(full, "full-again", { paid: 2400, tax: 400 });
    assert.equal(await revenueOf(full), 0);

    // The same refund twice changes revenue once: a redelivered event, and
    // another event carrying the same running total.
    const twice = await customer("twice");
    await paid(twice, "twice", { paid: 5000, tax: 0 });
    const payload = await refunded(twice, "twice", "twice-1", {
      amount: 5000,
      refunded: 1000,
    });
    assert.equal(await revenueOf(twice), 4000);
    await redeliver(payload);
    assert.equal(await revenueOf(twice), 4000);
    await refunded(twice, "twice", "twice-1-again", {
      amount: 5000,
      refunded: 1000,
    });
    assert.equal(await revenueOf(twice), 4000);

    // Two partial refunds subtract both: Stripe's total grows from $12 to
    // $18 of a $24 payment, so the $20 booked keeps a quarter, $5.
    const partial = await customer("partial");
    await paid(partial, "partial", { paid: 2400, tax: 400 });
    await refunded(partial, "partial", "partial-1", {
      amount: 2400,
      refunded: 1200,
    });
    assert.equal(await revenueOf(partial), 1000);
    await refunded(partial, "partial", "partial-2", {
      amount: 2400,
      refunded: 1800,
    });
    assert.equal(await revenueOf(partial), 500);
    // An older event arriving late takes nothing more.
    await refunded(partial, "partial", "partial-late", {
      amount: 2400,
      refunded: 1200,
    });
    assert.equal(await revenueOf(partial), 500);

    // A lost chargeback counts like a refund of the disputed amount; one the
    // business won takes nothing.
    const dispute = await customer("dispute");
    await paid(dispute, "dispute", { paid: 3000, tax: 0 });
    await disputed("dispute", "dispute-won", 3000, "won");
    assert.equal(await revenueOf(dispute), 3000);
    await disputed("dispute", "dispute-lost", 3000);
    assert.equal(await revenueOf(dispute), 0);

    // A refund of a payment no test booked changes nothing: a renewal, and
    // a customer who was never in a revenue test.
    await paid(twice, "twice-renewal", { paid: 9900, tax: 0 });
    assert.equal(await revenueOf(twice), 4000);
    await refunded(twice, "twice-renewal", "twice-renewal", {
      amount: 9900,
      refunded: 9900,
    });
    assert.equal(await revenueOf(twice), 4000);
    const outsider = `org-ref-outsider-${suffix}`;
    orgs.push(outsider);
    await db
      .insert(schema.organization)
      .values({ id: outsider, name: "Outsider", slug: `ref-out-${suffix}` });
    const stranger = { key: "outsider", org: outsider, user: adminId };
    await paid(stranger, "outsider", { paid: 1900, tax: 0 });
    await refunded(stranger, "outsider", "outsider", {
      amount: 1900,
      refunded: 1900,
    });
    const unbooked = await db
      .select()
      .from(schema.experimentPayments)
      .where(
        inArray(schema.experimentPayments.invoiceId, [
          invoiceId("twice-renewal"),
          invoiceId("outsider"),
        ]),
      );
    assert.deepEqual(unbooked, [], "nothing recorded for unbooked payments");

    // Floored at zero: a partial refund and then a lost chargeback for the
    // whole payment take back more than was paid, and leave 0, not less.
    const floor = await customer("floor");
    await paid(floor, "floor", { paid: 2000, tax: 0 });
    await refunded(floor, "floor", "floor-refund", {
      amount: 2000,
      refunded: 1500,
    });
    assert.equal(await revenueOf(floor), 500);
    await disputed("floor", "floor-dispute", 2000);
    assert.equal(await revenueOf(floor), 0);
    // A refund total above the amount paid floors too.
    const over = await customer("over");
    await paid(over, "over", { paid: 1000, tax: 0 });
    await refunded(over, "over", "over", { amount: 1500, refunded: 1400 });
    assert.equal(await revenueOf(over), 0);

    // A refund Stripe delivers before its payment is kept, and the payment
    // books what is left of it.
    const early = await customer("early");
    await refunded(early, "early", "early", { amount: 4000, refunded: 1000 });
    assert.equal(await revenueOf(early), null);
    await paid(early, "early", { paid: 4000, tax: 0 });
    assert.equal(await revenueOf(early), 3000);

    // The same with the organisation already known to billing: it still has
    // an assignment a first payment could book, so the refund is held.
    const held = (id: string) =>
      db
        .select()
        .from(schema.experimentPayments)
        .where(eq(schema.experimentPayments.invoiceId, id));
    const knownCustomer = async (key: string) => {
      const who = await customer(key);
      await db.insert(schema.billingCustomers).values({
        organizationId: who.org,
        stripeCustomerId: `cus_ref_${who.org}`,
      });
      return who;
    };
    const known = await knownCustomer("known");
    await refunded(known, "known", "known", { amount: 4000, refunded: 1000 });
    const [kept] = await held(invoiceId("known"));
    assert.equal(kept?.paidAt, null);
    assert.equal(kept?.refunded, 1000);
    assert.equal(kept?.currency, "usd");
    await paid(known, "known", { paid: 4000, tax: 0 });
    assert.equal(await revenueOf(known), 3000);

    // A known organisation whose members were only assigned after it first
    // subscribed has nothing a payment could book: nothing is held.
    const loyal = await knownCustomer("loyal");
    await db.insert(schema.subscriptions).values({
      id: `sub_ref_loyal_${suffix}`,
      organizationId: loyal.org,
      stripeCustomerId: `cus_ref_${loyal.org}`,
      status: "active",
      stripeEventAt: new Date(Date.now() - 365 * 864e5),
      createdAt: new Date(Date.now() - 365 * 864e5),
    });
    await refunded(loyal, "loyal", "loyal", { amount: 4000, refunded: 4000 });
    assert.deepEqual(await held(invoiceId("loyal")), []);

    // A held refund whose payment books nothing (nothing left after tax) is
    // dropped when the payment arrives.
    const taxed = await customer("taxed");
    await refunded(taxed, "taxed", "taxed", { amount: 1000, refunded: 500 });
    assert.equal((await held(invoiceId("taxed"))).length, 1);
    await paid(taxed, "taxed", { paid: 1000, tax: 1000 });
    assert.deepEqual(await held(invoiceId("taxed")), []);
    assert.equal(await revenueOf(taxed), null);

    // A held chargeback in another currency than the invoice counts as the
    // whole payment once it is booked.
    const foreign = await customer("foreign");
    {
      const event = fixture("charge.dispute.closed");
      event.id = `evt_ref_dispute_foreign_${suffix}`;
      const dispute = event.data.object;
      invoiceId("foreign");
      dispute.id = `dp_ref_foreign_${suffix}`;
      dispute.amount = 500;
      dispute.currency = "eur";
      dispute.charge = `ch_ref_foreign_${suffix}`;
      dispute.payment_intent = `pi_ref_foreign_${suffix}`;
      await webhook(event);
    }
    await paid(foreign, "foreign", { paid: 3000, tax: 0 });
    assert.equal(await revenueOf(foreign), 0);

    // The paid and refunded events for one invoice at once: whichever goes
    // first, the lock per invoice makes the other see it.
    for (const order of ["a", "b"]) {
      const race = await knownCustomer(`race-${order}`);
      const key = `race-${order}`;
      const both = [
        () => paid(race, key, { paid: 4000, tax: 0 }),
        () => refunded(race, key, key, { amount: 4000, refunded: 1000 }),
      ];
      await Promise.all(
        (order === "a" ? both : [...both].reverse()).map((send) => send()),
      );
      assert.equal(await revenueOf(race), 3000, key);
    }

    // Results read the net figures: each variant's revenue is the sum of
    // what its payers have left, and the refunds line adds up what went.
    const results = await experiments.results(bandit.id);
    const rows = await db
      .select()
      .from(assignments)
      .where(eq(assignments.experimentId, bandit.id));
    for (const variant of results.variants)
      assert.equal(
        variant.revenue,
        rows
          .filter((entry) => entry.variantId === variant.variantId)
          .reduce((sum, entry) => sum + (entry.revenue ?? 0), 0),
      );
    // full 2000, twice 1000, partial 1500, dispute 3000, floor 2000,
    // over 1000, early 1000 and known 1000 (booked net of the refund held
    // first), foreign 3000, race-a 1000, race-b 1000.
    assert.deepEqual(results.refunds, { payments: 11, amount: 17_500 });
    const dashboard = await experiments.dashboard();
    assert.ok(dashboard.experiments.some((entry) => entry.id === bandit.id));
  } finally {
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (invoices.length)
      await db
        .delete(schema.experimentPayments)
        .where(inArray(schema.experimentPayments.invoiceId, invoices));
    if (experimentId)
      await db
        .delete(schema.experiments)
        .where(eq(schema.experiments.id, experimentId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
