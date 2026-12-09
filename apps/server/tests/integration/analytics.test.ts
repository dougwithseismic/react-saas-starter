import assert from "node:assert/strict";
import test from "node:test";
import type { AnalyticsConversion, AnalyticsOverview } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("analytics stores events first-party and measures sessions, bounces and conversions", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    // The shared demo login, made read-only below.
    DEMO_EMAIL: `analytics-demo-${suffix}@example.com`,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const store = createEventStore(db);
  // Server events reach the same store, as in index.ts.
  const analytics = createAnalytics(env, { warn() {} } as never, store);
  const auth = createAuth(db, env, analytics);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    store,
  );
  const path = (name: string) => `/t-${suffix}/${name}`;
  const users: string[] = [];
  const visitors: string[] = [];
  const ip = () => testIp();

  async function events(
    body: unknown,
    options: { cookie?: string; agent?: string | null } = {},
  ) {
    const agent = options.agent === undefined ? browser : options.agent;
    const response = await app.request("/api/events", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip(),
        ...(agent ? { "user-agent": agent } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
    const visitor = response.headers
      .get("set-cookie")
      ?.match(/exp_vid=([^;]+)/)?.[1];
    if (visitor) visitors.push(visitor);
    await store.flush();
    return {
      status: response.status,
      cookie: visitor ? `exp_vid=${visitor}` : options.cookie,
    };
  }
  // A new visitor's session: page views and other events, in order.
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
    return events(
      {
        events: steps.map((step, index) => ({
          sessionId: session,
          age: (steps.length - index) * 1000,
          ...step,
        })),
      },
      { cookie },
    );
  }
  async function account(name: string, cookie?: string) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: ip(),
        ...(cookie ? { cookie } : {}),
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
    await store.flush();
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, cookie: session };
  }
  async function admin(
    method: string,
    url: string,
    cookie: string,
    body?: unknown,
  ) {
    return app.request(url, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        cookie,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  try {
    const boss = await account("analytics-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    const member = await account("analytics-member");

    // Ingest: unknown names, server names and unknown properties are dropped,
    // the address is cleaned, a cookie is set.
    const first = await visit(`s1-${suffix}`, [
      {
        name: "page_viewed",
        path: `${path("home")}?utm=x#top`,
        referrer: `https://www.ref-${suffix}.example/a?b`,
      },
      {
        name: "link_clicked",
        path: path("home"),
        properties: {
          href: `http://localhost:4300${path("pricing")}?plan=pro`,
          email: "a@b.c",
          label: "Buy",
        },
      },
      { name: "made_up" },
      { name: "account.created" },
    ]);
    assert.equal(first.status, 204);
    assert.ok(first.cookie);
    const visitorId = first.cookie.split("=")[1];
    const rows = await db
      .select()
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.visitorId, visitorId ?? ""))
      .orderBy(schema.analyticsEvents.occurredAt);
    assert.deepEqual(
      rows.map((row) => row.name),
      ["page_viewed", "link_clicked"],
    );
    assert.equal(rows[0]?.path, path("home"));
    assert.equal(rows[0]?.referrer, `ref-${suffix}.example`);
    assert.deepEqual(rows[1]?.properties, {
      href: path("pricing"),
      external: false,
    });
    assert.ok(
      (rows[0]?.occurredAt.getTime() ?? 0) <
        (rows[1]?.occurredAt.getTime() ?? 0),
    );

    // Bots and admins are not stored; signed-in members are, with their id.
    const before = await db.$count(schema.analyticsEvents);
    assert.equal(
      (
        await events(
          { events: [{ name: "page_viewed", path: path("bot") }] },
          { agent: "Googlebot/2.1" },
        )
      ).status,
      204,
    );
    assert.equal(
      (
        await events(
          { events: [{ name: "page_viewed", path: path("bot") }] },
          { agent: null },
        )
      ).status,
      204,
    );
    assert.equal(
      (
        await events(
          { events: [{ name: "page_viewed", path: path("admin") }] },
          { cookie: boss.cookie },
        )
      ).status,
      204,
    );
    assert.equal(await db.$count(schema.analyticsEvents), before);
    await events(
      {
        events: [
          {
            name: "page_viewed",
            sessionId: `s-m-${suffix}`,
            path: path("member"),
          },
        ],
      },
      { cookie: member.cookie },
    );
    const [memberView] = await db
      .select()
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.path, path("member")));
    assert.equal(memberView?.userId, member.id);
    // The read-only demo anyone opens from a feature page (PRD 106) is a
    // signed-out visitor on the site: counted there with no account, and
    // not on the admin screens it looks around.
    const demo = await account("analytics-demo");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    const looked = await events(
      {
        events: [
          {
            name: "page_viewed",
            sessionId: `s-d-${suffix}`,
            path: path("demo"),
          },
          {
            name: "page_viewed",
            sessionId: `s-d-${suffix}`,
            path: "/admin/pages",
          },
        ],
      },
      { cookie: demo.cookie },
    );
    assert.equal(looked.status, 204);
    const demoViews = await db
      .select({
        path: schema.analyticsEvents.path,
        userId: schema.analyticsEvents.userId,
      })
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.sessionId, `s-d-${suffix}`));
    assert.deepEqual(demoViews, [{ path: path("demo"), userId: null }]);
    // Only admin screens: nothing.
    assert.equal(
      (
        await events(
          { events: [{ name: "page_viewed", path: "/admin/analytics" }] },
          { cookie: demo.cookie },
        )
      ).status,
      204,
    );

    // Server events are stored with the user.
    const created = await db
      .select({
        name: schema.analyticsEvents.name,
        source: schema.analyticsEvents.source,
      })
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.userId, member.id));
    assert.ok(
      created.some(
        (row) => row.name === "account.created" && row.source === "server",
      ),
    );

    // Sessions and bounces: s1 clicked (engaged); s2 bounced; s3 viewed two
    // pages; s4 stayed ten seconds.
    await visit(`s2-${suffix}`, [{ name: "page_viewed", path: path("home") }]);
    await visit(`s3-${suffix}`, [
      { name: "page_viewed", path: path("home") },
      { name: "page_viewed", path: path("pricing") },
    ]);
    await visit(`s4-${suffix}`, [
      { name: "page_viewed", path: path("pricing") },
      { name: "page_engaged", path: path("pricing") },
    ]);
    const overview = await admin(
      "GET",
      "/api/admin/analytics/overview?days=7",
      boss.cookie,
    );
    assert.equal(overview.status, 200);
    const data = (await overview.json()) as AnalyticsOverview;
    assert.equal(data.days, 7);
    assert.equal(data.daily.length, 7);
    assert.equal(data.sample, undefined);
    // The demo login reads a busy site's sample report instead, the same on
    // every load, and a day reads the same in every window.
    const sample = async (days: number) => {
      const response = await admin(
        "GET",
        `/api/admin/analytics/overview?days=${days}`,
        demo.cookie,
      );
      assert.equal(response.status, 200);
      return (await response.json()) as AnalyticsOverview;
    };
    const week = await sample(7);
    assert.equal(week.sample, true);
    assert.equal(week.daily.length, 7);
    assert.ok(week.totals.visitors > data.totals.visitors * 10, "busier");
    assert.ok(
      !week.pages.some((page) => page.path.startsWith(`/t-${suffix}/`)),
    );
    const again = await sample(7);
    assert.deepEqual(
      [again.totals, again.daily, again.pages, again.referrers],
      [week.totals, week.daily, week.pages, week.referrers],
    );
    assert.deepEqual((await sample(30)).daily.slice(-7), week.daily);
    const home = data.pages.find((page) => page.path === path("home"));
    const pricing = data.pages.find((page) => page.path === path("pricing"));
    assert.deepEqual(
      home && {
        views: home.views,
        visitors: home.visitors,
        entrances: home.entrances,
      },
      { views: 3, visitors: 3, entrances: 3 },
    );
    assert.equal(home?.bounceRate, 1 / 3);
    assert.deepEqual(
      pricing && {
        views: pricing.views,
        entrances: pricing.entrances,
        bounceRate: pricing.bounceRate,
      },
      { views: 2, entrances: 1, bounceRate: 0 },
    );
    assert.ok(
      data.referrers.some(
        (row) => row.host === `ref-${suffix}.example` && row.sessions === 1,
      ),
    );
    assert.ok(data.events.some((row) => row.name === "affiliate_applied"));
    assert.ok(data.totals.sessions >= 4);
    // An unknown window falls back to 30 days.
    const fallback = (await (
      await admin("GET", "/api/admin/analytics/overview?days=12", boss.cookie)
    ).json()) as AnalyticsOverview;
    assert.equal(fallback.days, 30);

    // Conversion: of the visitors who viewed home, who clicked to pricing,
    // and who did both a pricing view and a sign-up (a server event, joined
    // through the visitor's signed-in events).
    const conversion = async (body: unknown) => {
      const response = await admin(
        "POST",
        "/api/admin/analytics/conversion",
        boss.cookie,
        body,
      );
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json()) as AnalyticsConversion;
    };
    const clicks = await conversion({
      path: path("home"),
      goal: {
        match: "any",
        events: [
          {
            name: "link_clicked",
            filter: { op: "starts_with", value: path("pricing") },
          },
        ],
      },
    });
    assert.deepEqual(
      {
        visitors: clicks.visitors,
        converted: clicks.converted,
        rate: clicks.rate,
        reliable: clicks.reliable,
      },
      { visitors: 3, converted: 1, rate: 1 / 3, reliable: false },
    );
    // The s3 visitor signs up; its next page view links the account.
    const s3 = await db
      .select({ visitorId: schema.analyticsEvents.visitorId })
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.sessionId, `s3-${suffix}`));
    const s3Cookie = `exp_vid=${s3[0]?.visitorId}`;
    const joined = await account("analytics-joiner", s3Cookie);
    await events(
      {
        events: [
          {
            name: "page_viewed",
            sessionId: `s3-${suffix}`,
            path: path("welcome"),
          },
        ],
      },
      { cookie: `${s3Cookie}; ${joined.cookie}` },
    );
    const goal = (match: "any" | "all") => ({
      path: path("home"),
      goal: {
        match,
        events: [
          {
            name: "page_viewed",
            filter: { op: "equals", value: path("pricing") },
          },
          { name: "account.created" },
        ],
      },
    });
    assert.equal((await conversion(goal("all"))).converted, 1);
    assert.equal((await conversion(goal("any"))).converted, 1);
    const anyClick = await conversion({
      path: path("home"),
      goal: {
        match: "any",
        events: [
          {
            name: "page_viewed",
            filter: { op: "equals", value: path("pricing") },
          },
          { name: "link_clicked" },
        ],
      },
    });
    assert.equal(anyClick.converted, 2);
    // Invalid goals are refused.
    const refused = await admin(
      "POST",
      "/api/admin/analytics/conversion",
      boss.cookie,
      {
        path: path("home"),
        goal: { match: "any", events: [{ name: "signed_out" }] },
      },
    );
    assert.equal(refused.status, 400);
    // The read-only demo runs it too, as the demo tour's experiment form
    // does: it only reads. A viewer's other admin POSTs stay refused.
    const viewed = await admin(
      "POST",
      "/api/admin/analytics/conversion",
      demo.cookie,
      goal("any"),
    );
    assert.equal(viewed.status, 200, await viewed.clone().text());
    assert.equal(((await viewed.json()) as AnalyticsConversion).converted, 1);
    assert.equal(
      (
        await admin(
          "POST",
          "/api/admin/analytics/conversion",
          member.cookie,
          goal("any"),
        )
      ).status,
      403,
    );

    // Admin routes need an admin.
    assert.equal(
      (await app.request("/api/admin/analytics/overview")).status,
      401,
    );
    assert.equal(
      (await admin("GET", "/api/admin/analytics/overview", member.cookie))
        .status,
      403,
    );

    // Pruning removes events past the retention window only.
    const old = crypto.randomUUID();
    await db.insert(schema.analyticsEvents).values({
      id: old,
      name: "page_viewed",
      source: "client",
      path: path("old"),
      occurredAt: new Date(Date.now() - 500 * 24 * 60 * 60 * 1000),
    });
    assert.ok((await store.prune()) >= 1);
    const left = await db
      .select({ id: schema.analyticsEvents.id })
      .from(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.id, old));
    assert.equal(left.length, 0);

    // A server event for a user deleted a moment ago is kept without the user.
    const gone = await account("analytics-gone");
    await db.delete(schema.user).where(eq(schema.user.id, gone.id));
    const since = new Date(Date.now() - 1000);
    analytics.capture("account.deleted", gone.id);
    await store.flush();
    const kept = await db
      .select()
      .from(schema.analyticsEvents)
      .where(
        sql`${schema.analyticsEvents.name} = 'account.deleted' and ${schema.analyticsEvents.occurredAt} >= ${since} and ${schema.analyticsEvents.userId} is null`,
      );
    assert.ok(kept.length >= 1);
    await db.delete(schema.analyticsEvents).where(
      inArray(
        schema.analyticsEvents.id,
        kept.map((row) => row.id),
      ),
    );

    // Any other viewer, someone who only needs the reports, reads the real
    // traffic report, not the demo's sample.
    const watcher = await account("analytics-watcher");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, watcher.id));
    const real = await admin(
      "GET",
      "/api/admin/analytics/overview?days=7",
      watcher.cookie,
    );
    assert.equal(real.status, 200);
    assert.equal(((await real.json()) as AnalyticsOverview).sample, undefined);
  } finally {
    await store.flush();
    await db
      .delete(schema.analyticsEvents)
      .where(sql`${schema.analyticsEvents.path} like ${`/t-${suffix}/%`}`);
    if (visitors.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.visitorId, visitors));
    if (users.length) {
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.userId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
