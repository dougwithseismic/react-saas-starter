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

// PRD 53: bandits that reward revenue from first invoices, and learn a best
// arm per device or source.

const webhookSecret = "whsec_starter_revenue_bandits_test";
const desktopAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const status = (code: number) => (error: { status?: number }) =>
  error.status === code;

test("revenue bandits: settings, sources, steering per audience and invoice revenue", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_revenue",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const experiments = createExperiments(db, { random: seeded(53) });
  const unused = async () => {
    throw new Error("not used");
  };
  const gateway: BillingGateway = {
    createCustomer: unused,
    createCheckout: unused,
    createPortal: unused,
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
  const pageId = `page-rev-${suffix}`;
  // One started page test per page: the steering test gets its own.
  const otherPageId = `page-rev2-${suffix}`;
  const adminId = `user-rev-${suffix}`;
  const users: string[] = [adminId];
  const orgs: string[] = [];
  const events: string[] = [];
  const visitors: string[] = [];
  const tests: string[] = [];
  const assignments = schema.experimentAssignments;

  const create = async (body: Record<string, unknown>) => {
    const created = await experiments.create(
      adminId,
      experimentCreateSchema.parse({
        name: "Revenue",
        kind: "page",
        pageId,
        goal: { type: "subscribe" },
        ...body,
      }),
    );
    tests.push(created.id);
    return created;
  };
  // Fake visitors, stored straight into the table: device, source, and
  // whether they converted and paid.
  const seed = async (
    experimentId: string,
    variantId: string,
    rows: number,
    fields: Partial<typeof assignments.$inferInsert> = {},
  ) => {
    const values = Array.from({ length: rows }, () => {
      const visitorId = randomUUID();
      visitors.push(visitorId);
      return {
        id: randomUUID(),
        experimentId,
        variantId,
        visitorId,
        ...fields,
      };
    });
    await db.insert(assignments).values(values);
  };

  try {
    await db.insert(schema.user).values({
      id: adminId,
      name: "Ada",
      email: `ada-rev-${suffix}@example.test`,
      role: "admin",
    });
    for (const [id, slug] of [
      [pageId, `revenue-${suffix}`],
      [otherPageId, `revenue-other-${suffix}`],
    ] as const)
      await db.insert(schema.pages).values({
        id,
        slug,
        title: "Revenue",
        content: {},
        published: { title: "Revenue", description: "", content: {} },
        publishedAt: new Date(),
      });

    // Settings: bandits only, locked once started, copied by duplicate.
    const plain = await create({});
    assert.equal(plain.reward, "conversions");
    assert.equal(plain.context, null);
    assert.throws(
      () =>
        experimentCreateSchema.parse({
          name: "Bad",
          kind: "page",
          pageId,
          goal: { type: "subscribe" },
          reward: "revenue",
        }),
      /bandit can reward revenue/,
    );
    await assert.rejects(
      experiments.update(plain.id, { context: "device" }),
      status(400),
    );
    // Turning a draft into a bandit lets it reward revenue per device.
    const turned = await experiments.update(plain.id, {
      allocation: "bandit",
      reward: "revenue",
      context: "device",
    });
    assert.equal(turned.reward, "revenue");
    assert.equal(turned.context, "device");
    // Back to a fixed split drops both.
    const back = await experiments.update(plain.id, { allocation: "split" });
    assert.equal(back.reward, "conversions");
    assert.equal(back.context, null);

    const bandit = await create({
      allocation: "bandit",
      reward: "revenue",
      context: "source",
    });
    assert.equal(bandit.reward, "revenue");
    assert.equal(bandit.context, "source");
    const copy = await experiments.duplicate(adminId, bandit.id);
    tests.push(copy.id);
    assert.equal(copy.reward, "revenue");
    assert.equal(copy.context, "source");
    assert.equal(
      (await experiments.list(pageId)).find((row) => row.id === bandit.id)
        ?.reward,
      "revenue",
    );
    await experiments.act(bandit.id, { action: "start" });
    for (const change of [
      { reward: "conversions" as const },
      { context: null },
      { context: "device" as const },
    ])
      await assert.rejects(
        experiments.update(bandit.id, change),
        status(409),
        JSON.stringify(change),
      );
    assert.equal((await experiments.get(bandit.id)).context, "source");

    // Assign stores the source: the browser's referrer on a first visit...
    const assignOver = async (
      body: Record<string, unknown>,
      cookie?: string,
    ) => {
      const response = await app.request("/api/experiments/assign", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": desktopAgent,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ experimentIds: [bandit.id], ...body }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      const visitor = response.headers
        .get("set-cookie")
        ?.match(/exp_vid=([^;]+)/)?.[1];
      assert.ok(visitor);
      visitors.push(visitor);
      const [row] = await db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.experimentId, bandit.id),
            eq(assignments.visitorId, visitor),
          ),
        );
      return row;
    };
    const fromSocial = await assignOver({ referrer: "t.co" });
    assert.equal(fromSocial?.source, "social");
    assert.equal(fromSocial?.device, "desktop");
    assert.equal(
      (await assignOver({ referrer: "www.google.com" }))?.source,
      "search",
    );
    assert.equal((await assignOver({ referrer: null }))?.source, "direct");
    assert.equal((await assignOver({}))?.source, "direct");
    // ...and the first touch, once there is one, over what the browser says.
    const returning = randomUUID();
    visitors.push(returning);
    await db.insert(schema.firstTouches).values({
      visitorId: returning,
      landingPath: "/",
      referrer: "duckduckgo.com",
      firstSeenAt: new Date(),
    });
    await experiments.assign({
      experimentIds: [bandit.id],
      visitorId: returning,
      bot: false,
      admin: false,
      device: "phone",
      referrer: "t.co",
    });
    const [touched] = await db
      .select()
      .from(assignments)
      .where(eq(assignments.visitorId, returning));
    assert.equal(touched?.source, "search");

    // Steering per audience. Overall the control converts and earns more;
    // visitors from social pay far more on Variant B.
    const steer = await create({
      allocation: "bandit",
      context: "source",
      pageId: otherPageId,
    });
    const [a, b] = steer.variants;
    assert.ok(a && b);
    await experiments.act(steer.id, { action: "start" });
    const at = new Date();
    await seed(steer.id, a.id, 900, { source: "search", convertedAt: at });
    await seed(steer.id, a.id, 1100, { source: "search" });
    await seed(steer.id, b.id, 400, { source: "search", convertedAt: at });
    await seed(steer.id, b.id, 1600, { source: "search" });
    await seed(steer.id, a.id, 10, { source: "social", convertedAt: at });
    await seed(steer.id, a.id, 290, { source: "social" });
    await seed(steer.id, b.id, 120, { source: "social", convertedAt: at });
    await seed(steer.id, b.id, 180, { source: "social" });
    const picks = async (referrer: string, count: number) => {
      const tally = { a: 0, b: 0 } as Record<string, number>;
      for (let i = 0; i < count; i++) {
        const visitorId = randomUUID();
        visitors.push(visitorId);
        const [arm] = await experiments.assign({
          experimentIds: [steer.id],
          visitorId,
          bot: false,
          admin: false,
          device: "desktop",
          referrer,
        });
        tally[arm?.key as string] = (tally[arm?.key as string] ?? 0) + 1;
      }
      return tally;
    };
    const social = await picks("t.co", 40);
    assert.ok((social.b ?? 0) >= 38, JSON.stringify(social));
    const search = await picks("www.bing.com", 40);
    assert.ok((search.a ?? 0) >= 38, JSON.stringify(search));
    // A thin audience (direct: no one yet) splits by weight inside itself,
    // whatever the whole test says, so both arms get enough to learn from.
    const direct = await picks("", 40);
    assert.ok(
      (direct.a ?? 0) >= 10 && (direct.b ?? 0) >= 10,
      JSON.stringify(direct),
    );

    const bySource = await experiments.segments(steer.id, "source");
    const leaderOf = (value: string) =>
      bySource.groups.find((group) => group.value === value)?.leaderId;
    assert.equal(leaderOf("social"), b.id);
    assert.equal(leaderOf("search"), a.id);
    assert.equal(leaderOf("direct"), null, "too thin to lead");

    // Invoice revenue: the first paid invoice, net of tax, lands on the
    // payer's assignments in running revenue tests, through the signed
    // webhook. Conversions tests get no revenue.
    const buyer = `user-buyer-${suffix}`;
    users.push(buyer);
    await db.insert(schema.user).values({
      id: buyer,
      name: "Buyer",
      email: `buyer-rev-${suffix}@example.test`,
    });
    const orgId = `org-rev-${suffix}`;
    orgs.push(orgId);
    await db.insert(schema.organization).values({
      id: orgId,
      name: "Buyers",
      slug: `buyers-rev-${suffix}`,
    });
    await db.insert(schema.member).values({
      id: randomUUID(),
      organizationId: orgId,
      userId: buyer,
      role: "owner",
    });
    const buyerVisitor = randomUUID();
    visitors.push(buyerVisitor);
    await experiments.assign({
      experimentIds: [bandit.id, steer.id],
      visitorId: buyerVisitor,
      userId: buyer,
      bot: false,
      admin: false,
      device: "desktop",
    });
    const fixture = JSON.parse(
      readFileSync(
        new URL("../fixtures/stripe/invoice.paid.json", import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", `rev_${suffix}`),
    );
    async function deliver(
      key: string,
      amounts: { paid: number; tax: number },
      currency = "usd",
      payer = { org: orgId, user: buyer },
    ) {
      const event = structuredClone(fixture);
      event.id = `evt_rev_${key}_${suffix}`;
      const invoice = event.data.object;
      invoice.id = `in_rev_${key}_${suffix}`;
      invoice.currency = currency;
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
      invoice.customer = `cus_rev_${payer.org}`;
      invoice.parent.subscription_details.metadata.organizationId = payer.org;
      invoice.parent.subscription_details.metadata.userId = payer.user;
      events.push(event.id);
      const payload = JSON.stringify(event);
      const response = await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      });
      assert.equal(response.status, 200, await response.clone().text());
    }
    const buyerRow = async (experimentId: string) => {
      const [row] = await db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.experimentId, experimentId),
            eq(assignments.userId, buyer),
          ),
        );
      return row;
    };
    await deliver("trial", { paid: 0, tax: 0 });
    assert.equal((await buyerRow(bandit.id))?.revenue, null);
    await deliver("first", { paid: 2400, tax: 400 });
    const paid = await buyerRow(bandit.id);
    assert.equal(paid?.revenue, 2000);
    assert.equal(paid?.currency, "usd");
    assert.ok(paid?.convertedAt, "the subscribe goal still counts");
    assert.equal((await buyerRow(steer.id))?.revenue, null);
    // A renewal adds nothing: only the first payment counts.
    await deliver("renewal", { paid: 9900, tax: 0 });
    assert.equal((await buyerRow(bandit.id))?.revenue, 2000);

    // A team, or one person on two devices, is booked once: on the earliest
    // assignment. A customer who subscribed before seeing the test adds
    // nothing when it renews.
    const payer = async (key: string, members: number) => {
      const org = `org-rev-${key}-${suffix}`;
      orgs.push(org);
      await db.insert(schema.organization).values({
        id: org,
        name: key,
        slug: `rev-${key}-${suffix}`,
      });
      const ids: string[] = [];
      for (let i = 0; i < members; i++) {
        const id = `user-rev-${key}-${i}-${suffix}`;
        users.push(id);
        ids.push(id);
        await db.insert(schema.user).values({
          id,
          name: key,
          email: `rev-${key}-${i}-${suffix}@example.test`,
        });
        await db.insert(schema.member).values({
          id: randomUUID(),
          organizationId: org,
          userId: id,
          role: i ? "member" : "owner",
        });
      }
      return { org, ids };
    };
    const visit = async (userId: string) => {
      const visitorId = randomUUID();
      visitors.push(visitorId);
      await experiments.assign({
        experimentIds: [bandit.id],
        visitorId,
        userId,
        bot: false,
        admin: false,
        device: "desktop",
      });
      return visitorId;
    };
    const booked = async (userIds: string[]) =>
      (
        await db
          .select({
            visitorId: assignments.visitorId,
            revenue: assignments.revenue,
          })
          .from(assignments)
          .where(
            and(
              eq(assignments.experimentId, bandit.id),
              inArray(assignments.userId, userIds),
            ),
          )
      ).filter((row) => row.revenue !== null);
    const team = await payer("team", 2);
    const [owner, mate] = team.ids as [string, string];
    const laptop = await visit(owner);
    await visit(owner); // the same person on a phone
    await visit(mate);
    // Same-millisecond assignments would tie; make the laptop clearly first.
    await db
      .update(assignments)
      .set({ assignedAt: new Date(Date.now() - 36e5) })
      .where(eq(assignments.visitorId, laptop));
    await deliver("team", { paid: 4900, tax: 0 }, "usd", {
      org: team.org,
      user: owner,
    });
    assert.deepEqual(await booked(team.ids), [
      { visitorId: laptop, revenue: 4900 },
    ]);
    const loyal = await payer("loyal", 1);
    const [regular] = loyal.ids as [string];
    await db.insert(schema.subscriptions).values({
      id: `sub_rev_loyal_${suffix}`,
      organizationId: loyal.org,
      stripeCustomerId: `cus_rev_${loyal.org}`,
      status: "active",
      stripeEventAt: new Date(Date.now() - 365 * 864e5),
      createdAt: new Date(Date.now() - 365 * 864e5),
    });
    await visit(regular);
    await deliver("loyal", { paid: 4900, tax: 0 }, "usd", {
      org: loyal.org,
      user: regular,
    });
    assert.deepEqual(await booked(loyal.ids), []);

    // Results count revenue in the most common payer currency; a payer in
    // another currency converts but adds no revenue.
    const control = bandit.variants[0]?.id as string;
    await seed(bandit.id, control, 3, {
      source: "search",
      convertedAt: at,
      revenue: 1000,
      currency: "usd",
    });
    await seed(bandit.id, control, 1, {
      source: "search",
      convertedAt: at,
      revenue: 50_000,
      currency: "jpy",
    });
    const results = await experiments.results(bandit.id);
    assert.equal(results.currency, "usd");
    const buyerVariant = paid?.variantId;
    const revenueOf = (variantId: string) =>
      results.variants.find((variant) => variant.variantId === variantId)
        ?.revenue;
    const [teamRow] = await db
      .select({ variantId: assignments.variantId })
      .from(assignments)
      .where(eq(assignments.visitorId, laptop));
    assert.equal(
      revenueOf(control),
      3000 +
        (buyerVariant === control ? 2000 : 0) +
        (teamRow?.variantId === control ? 4900 : 0),
    );
    const controlResult = results.variants[0];
    assert.ok(controlResult);
    assert.equal(
      controlResult.revenuePerVisitor,
      (controlResult.revenue ?? 0) / controlResult.visitors,
    );
    const plainResults = await experiments.results(steer.id);
    assert.equal(plainResults.currency, undefined);
    assert.equal(plainResults.variants[0]?.revenue, undefined);
    const dashboard = await experiments.dashboard();
    assert.ok(dashboard.experiments.some((row) => row.id === bandit.id));
  } finally {
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (visitors.length)
      await db
        .delete(schema.firstTouches)
        .where(inArray(schema.firstTouches.visitorId, visitors));
    if (tests.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, tests));
    await db
      .delete(schema.pages)
      .where(inArray(schema.pages.id, [pageId, otherPageId]));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
