import assert from "node:assert/strict";
import test from "node:test";
import type { AdminCommissionList, CommissionQuery } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";

// The admin commissions table (PRD 86). Rows are seeded straight into the
// database: what's under test is how they're read, filtered, sorted, paged,
// totalled and exported, not how billing writes them. Every query is scoped
// to this test's groups, since other tests write commissions to the same
// database at the same time.
test("the admin commissions table filters, sorts, pages, totals and exports", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const readToken = "commission-table-read-token-0123456789abcdef";
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_commission_table",
    STRIPE_WEBHOOK_SECRET: "whsec_starter_commission_table",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
    AFFILIATES_READ_TOKEN: readToken,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // The real time, so approving what's due only touches what any read would.
  const clock = new Date();
  const unused = async () => {
    throw new Error("not used");
  };
  const gateway: BillingGateway = {
    createCustomer: unused,
    createCheckout: unused,
    createPortal: unused,
    listInvoices: async () => [],
    findInvoiceForPayment: async () => null,
    invoicePromotionCodes: async () => [],
  };
  const affiliates = createAffiliates(db, env, { now: () => clock });
  const billing = createBilling(db, env, { gateway, hooks: affiliates.hooks });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing, affiliates);

  const id = (name: string) => `${name}_${suffix}`;
  const users = [id("u_ada"), id("u_bo"), id("u_cy"), id("u_di")];
  const signedUp: string[] = [];
  const groups = [id("g_main"), id("g_other"), id("g_many")];
  const affiliateIds = [id("a_ada"), id("a_bo"), id("a_cy"), id("a_di")];
  const orgId = id("org");
  const payoutId = id("payout");
  const [main, other, many] = groups as [string, string, string];
  const [ada, bo, cy, di] = affiliateIds as [string, string, string, string];
  const tag = `spring-${suffix}`;
  const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

  async function account(name: string, role?: string) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `198.51.100.${signedUp.length + 40}`,
      },
      body: JSON.stringify({
        email: `${name.toLowerCase()}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    signedUp.push(result.user.id);
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, cookie };
  }
  function call(path: string, options: { cookie?: string; token?: string }) {
    return app.request(path, {
      headers: {
        origin: env.APP_ORIGIN,
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
    });
  }
  const list = (query: CommissionQuery) => affiliates.commissions(query);
  const ids = (result: AdminCommissionList) =>
    result.commissions.map((row) => row.id);

  try {
    await db.insert(schema.user).values([
      { id: users[0] as string, name: "Ada", email: `ada-${suffix}@x.test` },
      // Starts like a formula, to check the export defuses it.
      { id: users[1] as string, name: "=Bo", email: `bo-${suffix}@x.test` },
      { id: users[2] as string, name: "Cy", email: `cy-${suffix}@x.test` },
      { id: users[3] as string, name: "Di", email: `di-${suffix}@x.test` },
    ]);
    await db.insert(schema.affiliateGroups).values([
      { id: main, slug: `main-${suffix}`, name: "Partners" },
      { id: other, slug: `other-${suffix}`, name: "Others" },
      { id: many, slug: `many-${suffix}`, name: "Many" },
    ]);
    await db.insert(schema.affiliates).values(
      [
        [ada, users[0], main, "ADA"],
        [bo, users[1], main, "BO"],
        [cy, users[2], other, "CY"],
        [di, users[3], many, "DI"],
      ].map(([affiliateId, userId, groupId, code]) => ({
        id: affiliateId as string,
        userId: userId as string,
        groupId: groupId as string,
        code: `${code}${suffix}`,
        status: "approved",
        pitch: "",
        payoutMethod: "wise",
        payoutDetails: "",
      })),
    );
    await db
      .insert(schema.organization)
      .values({ id: orgId, name: "Kestrel Ltd", slug: `kestrel-${suffix}` });
    const grace = await account("Grace", "admin");
    await db.insert(schema.affiliatePayouts).values({
      id: payoutId,
      affiliateId: bo,
      month: "2026-01",
      currency: "usd",
      amount: 3000,
      method: "wise",
      reference: "T-100",
      paidAt: day("2026-02-02"),
      recordedBy: grace.id,
    });
    const commission = (
      key: string,
      values: {
        affiliateId: string;
        status: string;
        amount: number;
        earnedAt: Date;
        currency?: string;
        tag?: string;
        organizationId?: string;
      },
    ) => ({
      id: id(`c_${key}`),
      invoiceId: `in_${key}${suffix}`,
      stripeEventId: `evt_${key}${suffix}`,
      currency: "usd",
      amountPaid: values.amount * 5,
      tax: 0,
      base: values.amount * 5,
      rateBasisPoints: 2000,
      earned: values.amount,
      approvesAt: new Date(values.earnedAt.getTime() + 30 * 86_400_000),
      ...values,
    });
    const c1 = commission("one", {
      affiliateId: ada,
      status: "pending",
      amount: 1000,
      // Late on the 10th, so a range ending on the 10th includes it.
      earnedAt: new Date("2026-03-10T23:30:00.000Z"),
      tag,
      organizationId: orgId,
    });
    const c2 = commission("two", {
      affiliateId: ada,
      status: "approved",
      amount: 2000,
      earnedAt: day("2026-02-05"),
    });
    const c3 = commission("three", {
      affiliateId: bo,
      status: "paid",
      amount: 3000,
      earnedAt: day("2026-01-15"),
    });
    const c4 = commission("four", {
      affiliateId: bo,
      status: "reversed",
      amount: 500,
      earnedAt: day("2026-03-01"),
    });
    const c5 = commission("five", {
      affiliateId: bo,
      status: "approved",
      amount: 700,
      currency: "eur",
      earnedAt: day("2026-03-20"),
    });
    const c6 = commission("six", {
      affiliateId: cy,
      status: "approved",
      amount: 9999,
      earnedAt: day("2026-03-05"),
    });
    await db.insert(schema.affiliateCommissions).values([
      // Still in its refund window.
      { ...c1, approvesAt: new Date(clock.getTime() + 30 * 86_400_000) },
      { ...c2, approvedAt: day("2026-03-07") },
      {
        ...c3,
        approvedAt: day("2026-01-30"),
        payoutId,
        paidAt: day("2026-02-02"),
      },
      { ...c4, reversedAt: day("2026-03-03") },
      { ...c5, approvedAt: day("2026-03-25") },
      { ...c6, approvedAt: day("2026-03-25") },
      ...Array.from({ length: 27 }, (_, index) => ({
        ...commission(`many${index}`, {
          affiliateId: di,
          status: "approved",
          amount: 100 + index,
          earnedAt: day(`2026-02-${String(index + 1).padStart(2, "0")}`),
        }),
        approvedAt: day("2026-03-25"),
      })),
    ]);

    // Newest first by default, every status, totals per currency and status.
    const all = await list({ groupId: main });
    assert.deepEqual(ids(all), [c5.id, c1.id, c4.id, c2.id, c3.id]);
    assert.equal(all.total, 5);
    assert.equal(all.page, 1);
    assert.equal(all.pageSize, 50);
    assert.deepEqual(
      all.totals.map((line) => [
        line.currency,
        line.status,
        line.count,
        line.amount,
      ]),
      [
        ["eur", "approved", 1, 700],
        ["usd", "pending", 1, 1000],
        ["usd", "approved", 1, 2000],
        ["usd", "paid", 1, 3000],
        ["usd", "reversed", 1, 500],
      ],
    );
    assert.ok(all.tags.includes(tag));

    // A row carries who, which customer, which payout and the invoice link.
    const paid = all.commissions.find((row) => row.id === c3.id);
    assert.deepEqual(paid?.affiliate, {
      id: bo,
      name: "=Bo",
      email: `bo-${suffix}@x.test`,
      code: `BO${suffix}`,
      group: { id: main, slug: `main-${suffix}`, name: "Partners" },
    });
    assert.deepEqual(paid?.payout, {
      id: payoutId,
      month: "2026-01",
      method: "wise",
      reference: "T-100",
    });
    assert.deepEqual(paid?.paidBy, { id: grace.id, name: "Grace" });
    assert.equal(
      paid?.invoiceUrl,
      `https://dashboard.stripe.com/test/invoices/${c3.invoiceId}`,
    );
    const referred = all.commissions.find((row) => row.id === c1.id);
    assert.deepEqual(referred?.organization, {
      id: orgId,
      name: "Kestrel Ltd",
    });
    assert.equal(referred?.status, "pending", "still in its refund window");

    // A status filters the rows but not the totals, so every status keeps
    // its figure while one is picked.
    const approved = await list({ groupId: main, status: ["approved"] });
    assert.deepEqual(ids(approved), [c5.id, c2.id]);
    assert.equal(approved.total, 2);
    assert.deepEqual(approved.totals, all.totals);
    const owedOrPaid = await list({
      groupId: main,
      status: ["approved", "paid"],
    });
    assert.equal(owedOrPaid.total, 3);

    // Affiliate, group, campaign and earned dates (both ends included).
    assert.deepEqual(ids(await list({ affiliateId: ada })), [c1.id, c2.id]);
    assert.deepEqual(ids(await list({ groupId: other })), [c6.id]);
    assert.deepEqual(ids(await list({ tag })), [c1.id]);
    assert.deepEqual(
      ids(await list({ groupId: main, from: "2026-03-01", to: "2026-03-10" })),
      [c1.id, c4.id],
    );

    // Search: customer, invoice, affiliate code and the commission's id, with
    // LIKE's wildcards taken literally.
    assert.deepEqual(ids(await list({ groupId: main, q: "kestrel" })), [c1.id]);
    assert.deepEqual(ids(await list({ groupId: main, q: c3.invoiceId })), [
      c3.id,
    ]);
    assert.deepEqual(
      ids(await list({ groupId: main, q: `ada${suffix}`.toLowerCase() })),
      [c1.id, c2.id],
    );
    assert.deepEqual(ids(await list({ groupId: main, q: c4.id })), [c4.id]);
    assert.equal((await list({ groupId: main, q: "%" })).total, 0);
    assert.equal((await list({ groupId: main, q: "in%three" })).total, 0);

    // Sorting, with the newest first among equals.
    assert.deepEqual(ids(await list({ groupId: main, sort: "amount" })), [
      c3.id,
      c2.id,
      c1.id,
      c5.id,
      c4.id,
    ]);
    assert.deepEqual(
      ids(await list({ groupId: main, sort: "amount", dir: "asc" })),
      [c4.id, c5.id, c1.id, c2.id, c3.id],
    );
    // "=Bo" sorts before "Ada": "=" comes before letters.
    assert.deepEqual(ids(await list({ groupId: main, sort: "affiliate" })), [
      c5.id,
      c4.id,
      c3.id,
      c1.id,
      c2.id,
    ]);
    assert.deepEqual(ids(await list({ groupId: main, sort: "status" })), [
      c1.id,
      c5.id,
      c2.id,
      c3.id,
      c4.id,
    ]);
    // Unpaid commissions have no paid date and sort last either way.
    assert.equal(
      ids(await list({ groupId: main, sort: "paid", dir: "asc" }))[0],
      c3.id,
    );
    assert.equal(ids(await list({ groupId: main, sort: "paid" }))[0], c3.id);

    // Pages don't overlap and cover every row in order.
    const first = await list({ groupId: many, pageSize: 25, sort: "amount" });
    const second = await list({
      groupId: many,
      pageSize: 25,
      page: 2,
      sort: "amount",
    });
    assert.equal(first.total, 27);
    assert.equal(first.commissions.length, 25);
    assert.equal(second.commissions.length, 2);
    assert.equal(second.page, 2);
    assert.deepEqual(
      [...first.commissions, ...second.commissions].map((row) => row.amount),
      Array.from({ length: 27 }, (_, index) => 126 - index),
    );
    assert.equal(
      (await list({ groupId: many, pageSize: 25, page: 3 })).commissions.length,
      0,
    );

    // The export: every matching row in the table's order, money as
    // decimals, formula-like cells defused.
    const csv = await affiliates.commissionsCsv({
      groupId: main,
      status: ["approved"],
    });
    const lines = csv.trimEnd().split("\r\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[0]?.startsWith("commission_id,earned_at,status,"));
    assert.ok(lines[1]?.startsWith(`${c5.id},`));
    assert.ok(lines[1]?.includes(",'=Bo,"));
    assert.ok(lines[1]?.includes(",EUR,"));
    assert.ok(lines[1]?.includes(",7.00,"));
    assert.ok(lines[2]?.startsWith(`${c2.id},`));
    assert.ok(lines[2]?.includes(",20.00,"));

    // Over HTTP: admins and viewers read, and admins export (a viewer's
    // export is refused, PRD 114); the read token and everyone else can't;
    // a bad filter is a 400.
    const viewer = await account("Vee", "viewer");
    const outsider = await account("Otto");
    const path = `/api/admin/affiliates/commissions?groupId=${main}&status=approved,paid&sort=amount`;
    for (const cookie of [grace.cookie, viewer.cookie]) {
      const response = await call(path, { cookie });
      assert.equal(response.status, 200, await response.clone().text());
      const body = (await response.json()) as AdminCommissionList;
      assert.deepEqual(ids(body), [c3.id, c2.id, c5.id]);
    }
    const exportPath = `/api/admin/affiliates/commissions/export?groupId=${main}&status=paid`;
    const refused = await call(exportPath, { cookie: viewer.cookie });
    assert.equal(refused.status, 403);
    assert.match(await refused.text(), /read-only/);
    const exported = await call(exportPath, { cookie: grace.cookie });
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      exported.headers.get("content-disposition") ?? "",
      /attachment; filename="affiliate-commissions\.csv"/,
    );
    assert.equal((await exported.text()).trimEnd().split("\r\n").length, 2);
    for (const target of [path, `/api/admin/affiliates/commissions/export`]) {
      assert.equal((await call(target, { token: readToken })).status, 403);
      assert.equal(
        (await call(target, { cookie: outsider.cookie })).status,
        403,
      );
      assert.equal((await call(target, {})).status, 401);
    }
    for (const bad of [
      "status=owed",
      "pageSize=7",
      "from=2026-13-01",
      "to=2026-02-30",
    ])
      assert.equal(
        (
          await call(`/api/admin/affiliates/commissions?${bad}`, {
            cookie: grace.cookie,
          })
        ).status,
        400,
        bad,
      );
  } finally {
    await db
      .delete(schema.affiliateCommissions)
      .where(inArray(schema.affiliateCommissions.affiliateId, affiliateIds));
    await db
      .delete(schema.affiliatePayouts)
      .where(eq(schema.affiliatePayouts.id, payoutId));
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, affiliateIds));
    await db
      .delete(schema.affiliateGroups)
      .where(inArray(schema.affiliateGroups.id, groups));
    await db
      .delete(schema.organization)
      .where(eq(schema.organization.id, orgId));
    await db
      .delete(schema.user)
      .where(inArray(schema.user.id, [...users, ...signedUp]));
    await pool.end();
  }
});
