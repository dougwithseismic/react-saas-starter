import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import type { AnalyticsContent, FirstTouch } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import { createAttribution } from "../../src/modules/analytics/attribution.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("first touch follows a visitor to its account and organisation, and the content report credits the page", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const store = createEventStore(db);
  const attribution = createAttribution(db);
  const auth = createAuth(
    db,
    env,
    createAnalytics(env, { warn() {} } as never, store),
  );
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    store,
    undefined,
    attribution,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const path = (name: string) => `/t-${suffix}/${name}`;
  const users: string[] = [];
  const visitors: string[] = [];
  const orgId = `org-${suffix}`;
  const pageId = `page-${suffix}`;
  const headers = (cookie?: string) => ({
    "content-type": "application/json",
    origin: env.APP_ORIGIN,
    "user-agent": browser,
    [CLIENT_IP_HEADER]: `203.0.113.${randomInt(1, 250)}`,
    ...(cookie ? { cookie } : {}),
  });

  async function visit(
    session: string,
    steps: {
      name: string;
      path?: string;
      properties?: object;
      referrer?: string;
    }[],
    cookie?: string,
  ) {
    const response = await app.request("/api/events", {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify({
        events: steps.map((step, index) => ({
          sessionId: session,
          age: (steps.length - index) * 1000,
          ...step,
        })),
      }),
    });
    assert.equal(response.status, 204);
    const visitor = response.headers
      .get("set-cookie")
      ?.match(/exp_vid=([^;]+)/)?.[1];
    if (visitor) visitors.push(visitor);
    await store.flush();
    return visitor ? `exp_vid=${visitor}` : (cookie ?? "");
  }
  async function account(name: string, cookie?: string) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify({
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, cookie: session };
  }
  const get = (url: string, cookie: string) =>
    app.request(url, { headers: headers(cookie) });

  try {
    const boss = await account("content-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));

    // A stranger lands on the comparison from a campaign, clicks through and
    // tries a tool, then signs up from the same browser.
    const reader = await visit(`a-${suffix}`, [
      {
        name: "page_viewed",
        path: path("compare"),
        referrer: "https://www.google.com/search?q=x",
        properties: {
          utm_source: "newsletter",
          utm_campaign: "launch",
          utm_bogus: "x",
          utm_content: "someone@example.com",
        },
      },
      {
        name: "link_clicked",
        path: path("compare"),
        properties: { href: path("pricing") },
      },
      { name: "page_viewed", path: path("pricing") },
      {
        name: "tool_used",
        path: path("pricing"),
        properties: { slug: "revenue" },
      },
    ]);
    const customer = await account("content-customer", reader);
    // A later view from the same visitor doesn't move the first touch.
    await visit(
      `a2-${suffix}`,
      [{ name: "page_viewed", path: path("blog") }],
      `${reader}; ${customer.cookie}`,
    );

    // Another stranger reads the blog and leaves.
    await visit(`b-${suffix}`, [{ name: "page_viewed", path: path("blog") }]);

    const touch = await attribution.forUser(customer.id);
    assert.equal(touch?.landingPath, path("compare"));
    assert.equal(touch?.referrer, "google.com");
    assert.deepEqual(touch?.utm, {
      utm_source: "newsletter",
      utm_campaign: "launch",
    });
    assert.ok(touch?.signedUpAt);
    assert.equal(touch?.paidAt, null);

    // The customer's organisation pays: its first touch is the customer's.
    await db
      .insert(schema.organization)
      .values({ id: orgId, name: "Acme", slug: orgId, createdAt: new Date() });
    await db.insert(schema.member).values({
      id: `m-${suffix}`,
      organizationId: orgId,
      userId: customer.id,
      role: "owner",
      createdAt: new Date(),
    });
    const onPaid = attribution.hooks.invoicePaid?.[0];
    assert.ok(onPaid);
    const paid = (amountPaid: number) =>
      db.transaction((tx) =>
        onPaid(
          {
            eventId: `evt-${suffix}-${amountPaid}`,
            invoiceId: `in-${suffix}`,
            organizationId: orgId,
            stripeCustomerId: `cus-${suffix}`,
            subscriptionId: null,
            plan: "pro",
            amountPaid,
            tax: 0,
            currency: "usd",
            billingReason: "subscription_create",
            paidAt: new Date(),
          },
          tx,
          { afterCommit() {} },
        ),
      );
    await paid(0);
    assert.equal(
      await attribution.forOrganization(orgId),
      null,
      "a free invoice isn't a payment",
    );
    await paid(2900);
    const orgTouch = await attribution.forOrganization(orgId);
    assert.equal(orgTouch?.landingPath, path("compare"));
    assert.ok(orgTouch?.paidAt);

    // A page nobody has changed in 200 days is flagged.
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `t-${suffix}/old`,
      title: "An old page",
      content: {},
      published: { title: "An old page", description: "", content: {} },
      publishedAt: old,
      createdAt: old,
      updatedAt: old,
    });

    // Ten visitors arrived on a page last week and none this week: falling.
    const lastWeek = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const faded = Array.from(
      { length: 10 },
      (_, index) => `fade-${suffix}-${index}`,
    );
    visitors.push(...faded);
    await db.insert(schema.firstTouches).values(
      faded.map((visitorId) => ({
        visitorId,
        landingPath: path("faded"),
        firstSeenAt: lastWeek,
      })),
    );

    // Only admins read the report.
    assert.equal(
      (await get("/api/admin/analytics/content", customer.cookie)).status,
      403,
    );
    assert.equal(
      (
        await get(
          `/api/admin/analytics/first-touch?userId=${customer.id}`,
          customer.cookie,
        )
      ).status,
      403,
    );

    const response = await get(
      "/api/admin/analytics/content?days=7",
      boss.cookie,
    );
    assert.equal(response.status, 200);
    const report = (await response.json()) as AnalyticsContent;
    const row = (name: string) =>
      report.pages.find((page) => page.path === path(name));
    assert.deepEqual(
      { ...row("compare"), updatedAt: undefined },
      {
        path: path("compare"),
        title: null,
        kind: "other",
        newVisitors: 1,
        earlierVisitors: 0,
        falling: false,
        sessions: 1,
        nextSteps: 1,
        exits: 0,
        signUps: 1,
        paid: 1,
        updatedAt: undefined,
        staleDays: null,
      },
    );
    assert.equal(row("pricing")?.nextSteps, 1, "using a tool is a next step");
    assert.equal(row("faded")?.earlierVisitors, 10);
    assert.equal(row("faded")?.newVisitors, 0);
    assert.equal(row("faded")?.falling, true);
    assert.equal(
      row("blog")?.falling,
      false,
      "too few earlier visitors to tell",
    );
    assert.equal(row("pricing")?.newVisitors, 0);
    assert.equal(row("blog")?.newVisitors, 1);
    assert.equal(row("blog")?.exits, 2);
    assert.equal(row("old")?.title, "An old page");
    assert.equal(row("old")?.kind, "page");
    assert.ok((row("old")?.staleDays ?? 0) >= 200);
    assert.equal(report.staleAfterDays, 180);

    // The funnel for visitors who first landed on the comparison.
    const narrowed = (await (
      await get(
        `/api/admin/analytics/content?days=7&page=${encodeURIComponent(path("compare"))}`,
        boss.cookie,
      )
    ).json()) as AnalyticsContent;
    assert.equal(narrowed.page, path("compare"));
    assert.deepEqual(narrowed.funnel, {
      landed: 1,
      tookStep: 1,
      signedUp: 1,
      paid: 1,
      signedUpAfterStep: 1,
      signedUpWithoutStep: 0,
    });
    const blogFunnel = (await (
      await get(
        `/api/admin/analytics/content?page=${encodeURIComponent(path("blog"))}`,
        boss.cookie,
      )
    ).json()) as AnalyticsContent;
    assert.equal(blogFunnel.funnel.landed, 1);
    assert.equal(blogFunnel.funnel.signedUp, 0);

    // The admin panel reads an account's and an organisation's first touch.
    const forUser = (await (
      await get(
        `/api/admin/analytics/first-touch?userId=${customer.id}`,
        boss.cookie,
      )
    ).json()) as { firstTouch: FirstTouch };
    assert.equal(forUser.firstTouch.landingPath, path("compare"));
    const forOrg = (await (
      await get(
        `/api/admin/analytics/first-touch?organizationId=${orgId}`,
        boss.cookie,
      )
    ).json()) as { firstTouch: FirstTouch };
    assert.equal(forOrg.firstTouch.utm.utm_campaign, "launch");
    const none = await (
      await get(
        `/api/admin/analytics/first-touch?userId=${boss.id}`,
        boss.cookie,
      )
    ).json();
    assert.deepEqual(none, { firstTouch: null });
    assert.equal(
      (await get("/api/admin/analytics/first-touch", boss.cookie)).status,
      400,
    );
  } finally {
    await store.flush();
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (visitors.length) {
      await db
        .delete(schema.firstTouches)
        .where(inArray(schema.firstTouches.visitorId, visitors));
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.visitorId, visitors));
    }
    await db
      .delete(schema.analyticsEvents)
      .where(sql`${schema.analyticsEvents.path} like ${`/t-${suffix}/%`}`);
    // Deleting the organisation removes its members; its last owner can't be removed alone.
    await db
      .delete(schema.organization)
      .where(eq(schema.organization.id, orgId));
    if (users.length) {
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.userId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
