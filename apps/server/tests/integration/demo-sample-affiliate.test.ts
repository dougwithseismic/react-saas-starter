/*
 * The demo account's sample organisation and affiliate account (PRD 85).
 * Planning writes nothing. Applying runs sample invoices, a refund and the
 * plan through the real webhook handler, so the commission listener writes
 * pending, approved, paid and reversed commissions, and payouts are recorded
 * the way an admin records them. The affiliate screens read it like a real
 * account; its link counts nothing and billing never reaches Stripe. A
 * second apply inserts nothing, and removing it lets it be applied again.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { sampleTour } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { readEnvironment } from "../../src/config/env.js";
import { createReferrals } from "../../src/modules/affiliates/referrals.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { noopAnalytics } from "../../src/modules/analytics/analytics.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import {
  applySampleAffiliate,
  planSampleAffiliate,
  removeSampleAffiliate,
} from "../../src/modules/demo/sample-affiliate.js";

const day = 24 * 60 * 60 * 1000;

// Any call means a sample id reached Stripe.
const untouchedStripe = new Proxy(
  {},
  {
    get: (_target, name) =>
      name === "then"
        ? undefined
        : async () => {
            throw new Error(`Stripe was called: ${String(name)}`);
          },
  },
) as BillingGateway;

test("the demo's sample organisation and affiliate account", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_sample_affiliate",
    STRIPE_WEBHOOK_SECRET: "whsec_sample_affiliate",
    STRIPE_PRICE_PRO: "price_sample_pro",
    STRIPE_PRICE_TEAM: "price_sample_team",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().slice(0, 8);
  const demo = { id: `demo-${suffix}`, email: `demo-${suffix}@example.com` };
  const stranger = `stranger-${suffix}`;
  const now = new Date("2026-11-29T12:00:00.000Z");
  const options = { demoUser: demo, now, env };
  const fail = (message: string) => new Error(message);
  const sampleRows = async () => {
    const [row] = await db
      .execute<Record<string, string>>(sql`select
      (select count(*) from organization where id like 'sample\\_%') as organizations,
      (select count(*) from "user" where id like 'sample\\_%') as users,
      (select count(*) from affiliates where id like 'sample\\_%') as affiliates,
      (select coalesce(sum(visits), 0) from affiliate_visits where affiliate_id = ${sampleTour.affiliateId}) as visits,
      (select count(*) from billing_events where id like 'sample\\_%') as events,
      (select count(*) from affiliate_commissions where affiliate_id = ${sampleTour.affiliateId}) as commissions,
      (select count(*) from affiliate_payouts where affiliate_id = ${sampleTour.affiliateId}) as payouts`)
      .then((result) => result.rows);
    return Object.fromEntries(
      Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)]),
    );
  };
  const statuses = async () => {
    const rows = await db
      .select({
        status: schema.affiliateCommissions.status,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.affiliateCommissions)
      .where(
        eq(schema.affiliateCommissions.affiliateId, sampleTour.affiliateId),
      )
      .groupBy(schema.affiliateCommissions.status);
    const counts = { pending: 0, approved: 0, paid: 0, reversed: 0 };
    for (const row of rows)
      counts[row.status as keyof typeof counts] = row.count;
    return counts;
  };
  const empty = {
    organizations: 0,
    users: 0,
    affiliates: 0,
    visits: 0,
    events: 0,
    commissions: 0,
    payouts: 0,
  };

  try {
    // A leftover from an interrupted run would make the first apply a no-op.
    await db.transaction((tx) => removeSampleAffiliate(tx));
    await db.insert(schema.user).values({
      id: demo.id,
      name: "Demo",
      email: demo.email,
      role: "viewer",
    });

    // A dry run describes every row and writes none of them.
    const plan = await planSampleAffiliate(db, options, fail);
    assert.deepEqual(await sampleRows(), empty);
    assert.equal(plan.existing.organization, false);
    assert.equal(plan.organization.id, sampleTour.organizationId);
    assert.equal(plan.affiliate.id, sampleTour.affiliateId);
    assert.equal(plan.affiliate.status, "approved");
    assert.equal(plan.signups.length, 18);
    assert.ok(plan.subscription, "a Pro price is set, so the plan is applied");
    assert.ok(
      plan.invoices.every((invoice) => invoice.event.id.startsWith("sample_")),
    );
    const expected = plan.expected.commissions;
    assert.ok(expected.pending > 0 && expected.approved > 0);
    assert.ok(expected.paid > 0);
    assert.equal(expected.reversed, 1);
    assert.ok(plan.expected.payouts.length > 0);
    // The same inputs build the same rows.
    const again = await planSampleAffiliate(db, options, fail);
    assert.deepEqual(again.visits, plan.visits);
    assert.deepEqual(
      again.invoices.map((invoice) => invoice.event.id),
      plan.invoices.map((invoice) => invoice.event.id),
    );

    // The first apply writes the organisation, the account and its history.
    const first = await applySampleAffiliate(db, plan, fail);
    const total =
      expected.pending + expected.approved + expected.paid + expected.reversed;
    assert.equal(first.commissions, total);
    assert.equal(first.payouts, plan.expected.payouts.length);
    assert.equal(first.signups, plan.signups.length);
    assert.deepEqual(await statuses(), expected);
    const payouts = await db
      .select({
        month: schema.affiliatePayouts.month,
        amount: schema.affiliatePayouts.amount,
      })
      .from(schema.affiliatePayouts)
      .where(eq(schema.affiliatePayouts.affiliateId, sampleTour.affiliateId))
      .orderBy(schema.affiliatePayouts.month);
    assert.deepEqual(payouts, plan.expected.payouts);

    // The organisation is on Pro, with the demo account as its owner.
    const [subscription] = await db
      .select()
      .from(schema.subscriptions)
      .where(
        eq(schema.subscriptions.organizationId, sampleTour.organizationId),
      );
    assert.equal(subscription?.plan, "pro");
    const members = await db
      .select({ userId: schema.member.userId, role: schema.member.role })
      .from(schema.member)
      .where(eq(schema.member.organizationId, sampleTour.organizationId));
    assert.equal(members.length, 4);
    assert.deepEqual(
      members.find((member) => member.userId === demo.id)?.role,
      "owner",
    );

    // The affiliate screens read it as a working account.
    const affiliates = createAffiliates(db, env, {
      now: () => now,
      sendEmail: async () => {},
    });
    const overview = await affiliates.overview(demo.id);
    assert.equal(overview.affiliate?.id, sampleTour.affiliateId);
    assert.equal(overview.affiliate?.status, "approved");
    assert.equal(overview.stats?.signups, plan.signups.length);
    assert.equal(
      overview.stats?.visits,
      plan.visits.reduce((sum, row) => sum + (row.visits ?? 0), 0),
    );
    assert.ok((overview.stats?.customers ?? 0) > 0);
    assert.ok(overview.commissions.length > 0);
    const dashboard = await affiliates.dashboard(demo.id);
    assert.ok(dashboard.visits.total > 0);
    assert.ok(dashboard.tags.some((tag) => tag.tag === "newsletter"));

    // Its link counts nothing and sets no cookie.
    const visitsBefore = await sampleRows();
    const visit = await affiliates.recordVisit(
      plan.affiliate.code ?? "",
      "newsletter",
      undefined,
    );
    assert.equal(visit.cookie, null);
    assert.deepEqual(await sampleRows(), visitsBefore);
    // Nor does a referral cookie written by hand credit a real sign-up.
    await db.insert(schema.user).values({
      id: stranger,
      name: "Stranger",
      email: `${stranger}@example.com`,
    });
    const referrals = createReferrals(db, {
      analytics: noopAnalytics,
      logger: { warn() {} },
      now: () => now,
    });
    await referrals.recordSignup(stranger, {
      code: plan.affiliate.code ?? "",
      tag: null,
    });
    const credited = await db
      .select({ id: schema.affiliateSignups.userId })
      .from(schema.affiliateSignups)
      .where(eq(schema.affiliateSignups.userId, stranger));
    assert.deepEqual(credited, []);

    // Billing never sends the sample customer to Stripe.
    const billing = createBilling(db, env, { gateway: untouchedStripe });
    assert.deepEqual(
      await billing.invoices(sampleTour.organizationId, demo.id),
      [],
    );
    await assert.rejects(
      billing.openPortal(sampleTour.organizationId, demo.id),
      (error) =>
        error instanceof HTTPException &&
        error.status === 409 &&
        /sample organisation/.test(error.message),
    );

    // A later run plans the same rows and inserts nothing.
    const later = { ...options, now: new Date(now.getTime() + 6 * day) };
    const replan = await planSampleAffiliate(db, later, fail);
    assert.equal(replan.existing.organization, true);
    assert.equal(replan.existing.commissions, total);
    assert.deepEqual(replan.visits, plan.visits);
    const before = await sampleRows();
    const second = await applySampleAffiliate(db, replan, fail);
    assert.deepEqual(second, {
      users: 0,
      organizations: 0,
      members: 0,
      visits: 0,
      signups: 0,
      referrals: 0,
      events: 0,
      commissions: 0,
      payouts: 0,
    });
    assert.deepEqual(await sampleRows(), before);

    // Removing it takes every sample row, and it can be applied again.
    const removed = await db.transaction((tx) => removeSampleAffiliate(tx));
    assert.equal(removed.affiliates, 1);
    assert.equal(removed.commissions, total);
    assert.deepEqual(await sampleRows(), empty);
    const [demoUser] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.id, demo.id));
    assert.equal(demoUser?.id, demo.id);
    const fresh = await planSampleAffiliate(db, options, fail);
    const third = await applySampleAffiliate(db, fresh, fail);
    assert.equal(third.commissions, total);
  } finally {
    await db.transaction((tx) => removeSampleAffiliate(tx));
    await db
      .delete(schema.user)
      .where(inArray(schema.user.id, [demo.id, stranger]));
    await pool.end();
  }
});
