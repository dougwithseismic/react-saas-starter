import assert from "node:assert/strict";
import test from "node:test";
import { type AdminLive, type LiveVisitor, liveLimits } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import {
  createPresence,
  liveReport,
} from "../../src/modules/analytics/live.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const phone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// Admin → Live and the Right now strip (PRD 141, part A), against a database.
test("Admin → Live lists who's on the site now, for admins only", {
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
  // Sign-ups reach the same store as account.created, as in index.ts.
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const path = (name: string) => `/live-${suffix}/${name}`;
  const users: string[] = [];
  const visitors: string[] = [];
  const organisations: string[] = [];
  const orders: string[] = [];
  const incidents: string[] = [];
  const before = await db.select().from(schema.siteSettings);

  async function call(
    method: string,
    url: string,
    options: {
      cookie?: string;
      body?: unknown;
      agent?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    return app.request(url, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": options.agent ?? browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...options.headers,
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function account(name: string) {
    const response = await call("POST", "/api/auth/sign-up/email", {
      body: {
        email: `${name.toLowerCase().replaceAll(" ", "-")}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await store.flush();
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id as string, cookie };
  }
  // A visit: its events, in order, from one browser.
  async function visit(
    steps: {
      name: string;
      path?: string;
      properties?: object;
      referrer?: string;
    }[],
    options: {
      cookie?: string;
      agent?: string;
      country?: string;
      session?: string;
    } = {},
  ) {
    const session =
      options.session ?? `live-${suffix}-${crypto.randomUUID().slice(0, 8)}`;
    const headers: Record<string, string> = options.country
      ? { "cf-ipcountry": options.country }
      : {};
    const events = steps.filter((step) => step.name !== "engagement");
    let visitor: string | undefined;
    if (events.length) {
      const response = await call("POST", "/api/events", {
        cookie: options.cookie,
        agent: options.agent,
        headers,
        body: {
          events: events.map((step, index) => ({
            sessionId: session,
            age: (events.length - index) * 1000,
            ...step,
          })),
        },
      });
      assert.equal(response.status, 204);
      visitor = response.headers
        .get("set-cookie")
        ?.match(/exp_vid=([^;]+)/)?.[1];
      if (visitor) visitors.push(visitor);
    }
    // A page that stays visible beats on its own, in the same visit.
    for (const step of steps.filter((item) => item.name === "engagement")) {
      const response = await call("POST", "/api/events/beat", {
        cookie: [options.cookie, visitor && `exp_vid=${visitor}`]
          .filter(Boolean)
          .join("; "),
        agent: options.agent,
        headers,
        body: { sessionId: session, path: step.path },
      });
      assert.equal(response.status, 204);
      // Never hands out a visitor id (the banner may take one back).
      assert.doesNotMatch(
        response.headers.get("set-cookie") ?? "",
        /exp_vid=[^;]/,
      );
    }
    await store.flush();
    // Country and device are noted once the header's been read.
    await new Promise((resolve) => setTimeout(resolve, 20));
    return visitor ? `exp_vid=${visitor}` : options.cookie;
  }
  async function live(cookie?: string, status = 200) {
    const response = await call("GET", "/api/admin/live", { cookie });
    assert.equal(response.status, status, await response.clone().text());
    return status === 200 ? ((await response.json()) as AdminLive) : null;
  }
  const row = (data: AdminLive | null, at: string) =>
    data?.rows.find((item: LiveVisitor) => item.path === at);
  const presence = (
    body: unknown,
    options: { cookie?: string; agent?: string } = {},
  ) => call("POST", "/api/presence", { ...options, body });

  try {
    const boss = await account("live-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, boss.id));
    const editor = await account("live-editor");
    await db
      .update(schema.user)
      .set({ role: "content-editor" })
      .where(eq(schema.user.id, editor.id));
    const demo = await account("live-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    const member = await account("Wilhelmina Fairweather");

    // Admins only.
    await live(undefined, 401);
    await live(editor.cookie, 403);
    await live(member.cookie, 403);
    const empty = await live(boss.cookie);
    assert.ok(empty);
    assert.equal(empty.trend.minutes.at(-1)?.visitors, empty.visitors);
    assert.equal(typeof empty.openChats, "number", "support counts them");

    // The site's proxy names the country.
    assert.equal(
      (
        await call("PUT", "/api/admin/site/country", {
          cookie: boss.cookie,
          body: { header: "cf-ipcountry" },
        })
      ).status,
      200,
    );

    // A visitor from a campaign who's read two pages, then stayed on the
    // second: listed on it, with where they came from.
    const reading = `live-${suffix}-reader`;
    const reader = await visit(
      [
        {
          name: "page_viewed",
          path: path("home"),
          referrer: `https://news-${suffix}.example/a`,
          properties: { utm_source: "newsletter", utm_campaign: "spring" },
        },
        { name: "page_viewed", path: path("pricing") },
        { name: "engagement", path: path("pricing") },
      ],
      { country: "DE", session: reading },
    );
    assert.ok(reader);
    const first = await live(boss.cookie);
    const listed = row(first, path("pricing"));
    assert.ok(listed, "the reader is listed on the page they're on");
    assert.equal(listed.pages, 2);
    assert.equal(listed.campaign, "newsletter · spring");
    assert.equal(listed.referrer, `news-${suffix}.example`);
    assert.equal(listed.country, "DE");
    assert.equal(listed.device, "desktop");
    assert.equal(listed.user, null);
    assert.equal(row(first, path("home")), undefined, "one row per visitor");

    // A beat keeps them on the same row, in the same visit.
    await visit([{ name: "engagement", path: path("pricing") }], {
      cookie: reader,
      session: reading,
    });
    const beaten = await live(boss.cookie);
    assert.equal(
      beaten?.rows.filter((item) => item.path === path("pricing")).length,
      1,
    );
    assert.equal(row(beaten, path("pricing"))?.id, reading);
    assert.equal(row(beaten, path("pricing"))?.pages, 2);
    // A beat needs the visitor's cookie: it never makes a visitor.
    const lonely = `live-${suffix}-lonely`;
    assert.equal(
      (
        await call("POST", "/api/events/beat", {
          body: { sessionId: lonely, path: path("lonely") },
        })
      ).status,
      204,
    );
    await store.flush();
    assert.equal(
      (
        await db
          .select()
          .from(schema.analyticsEvents)
          .where(eq(schema.analyticsEvents.sessionId, lonely))
      ).length,
      0,
    );

    // One visit seen under two visitor ids (the cookie went between pages)
    // is one person, listed once.
    const counted = (await live(boss.cookie))?.visitors ?? 0;
    const twice = `live-${suffix}-twice`;
    await visit([{ name: "page_viewed", path: path("once") }], {
      session: twice,
    });
    await visit([{ name: "page_viewed", path: path("twice") }], {
      session: twice,
    });
    const once = await live(boss.cookie);
    assert.ok(once);
    assert.equal(once.visitors, counted + 1);
    assert.equal(row(once, path("once")), undefined);
    assert.equal(row(once, path("twice"))?.id, twice);
    assert.equal(
      new Set(once.rows.map((item) => item.id)).size,
      once.rows.length,
    );
    assert.equal(once.trend.minutes.at(-1)?.visitors, once.visitors);

    // Signed in: who, their plan and their workspace.
    const organisation = `org_live_${suffix}`;
    organisations.push(organisation);
    await db.insert(schema.organization).values({
      id: organisation,
      name: "Fairweather Studio",
      slug: `fairweather-${suffix}`,
    });
    await db.insert(schema.member).values({
      id: `member_live_${suffix}`,
      organizationId: organisation,
      userId: member.id,
      role: "owner",
    });
    await db.insert(schema.subscriptions).values({
      id: `sub_live_${suffix}`,
      organizationId: organisation,
      stripeCustomerId: `cus_live_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    const memberVisitor = await visit(
      [{ name: "page_viewed", path: path("account") }],
      { cookie: member.cookie, agent: phone },
    );
    const signedIn = row(await live(boss.cookie), path("account"));
    assert.ok(signedIn);
    assert.equal(signedIn.device, "phone");
    assert.deepEqual(signedIn.user, {
      id: member.id,
      name: "Wilhelmina Fairweather",
      plan: "pro",
      organisation: { id: organisation, name: "Fairweather Studio" },
    });

    // The read-only demo sees the pages, never the names.
    const masked = await live(demo.cookie);
    const shown = row(masked, path("account"));
    assert.ok(shown?.user);
    assert.equal(shown.path, path("account"));
    assert.equal(shown.user.name, "W. F.");
    assert.equal(shown.user.organisation?.name, "F. S.");
    assert.ok(!JSON.stringify(masked).includes("Fairweather"));
    assert.equal(row(masked, path("pricing"))?.country, "DE");

    // Signed out: the row goes by their latest event, with no account.
    await visit([{ name: "page_viewed", path: path("signed-out") }], {
      cookie: memberVisitor,
      agent: phone,
    });
    const out = await live(boss.cookie);
    assert.equal(row(out, path("account")), undefined);
    assert.equal(row(out, path("signed-out"))?.user, null);

    // Today, counted as Admin → Analytics counts it: a sign-up and a paid
    // order add one each, and the order's takings less refunds.
    const before = await live(boss.cookie);
    assert.ok(before);
    const { today } = before;
    await account("live-newcomer");
    const order = `order_live_${suffix}`;
    orders.push(order);
    await db.insert(schema.storeOrders).values({
      id: order,
      status: "partially_refunded",
      currency: "usd",
      subtotal: 4_000,
      total: 4_500,
      amountRefunded: 500,
      paidAt: new Date(),
    });
    // And one paid yesterday, a minute before this time of day.
    const dayStart = new Date(new Date().toISOString().slice(0, 10));
    const yesterdayOrder = `order_live_y_${suffix}`;
    orders.push(yesterdayOrder);
    await db.insert(schema.storeOrders).values({
      id: yesterdayOrder,
      status: "paid",
      currency: "usd",
      subtotal: 1_000,
      total: 1_000,
      paidAt: new Date(
        Math.max(
          dayStart.getTime() - 24 * 3_600_000,
          Date.now() - 24 * 3_600_000 - 60_000,
        ),
      ),
    });
    const after = await live(boss.cookie);
    assert.ok(after);
    const later = after.today;
    assert.equal(later.signUps, today.signUps + 1);
    assert.equal(later.orders, today.orders + 1);
    const usd = (sums: AdminLive["today"]["revenue"]) =>
      sums.find((sum) => sum.currency === "usd")?.amount ?? 0;
    assert.equal(usd(later.revenue), usd(today.revenue) + 4_000);
    assert.equal(after.yesterday.orders, before.yesterday.orders + 1);
    assert.equal(
      usd(after.yesterday.revenue),
      usd(before.yesterday.revenue) + 1_000,
    );
    // Today's hours add up to today: one for each hour so far.
    const { hours, minutes } = after.trend;
    assert.equal(hours.length, new Date(after.at).getUTCHours() + 1);
    assert.equal(hours[0]?.at, dayStart.toISOString());
    const sum = (pick: (hour: (typeof hours)[number]) => number) =>
      hours.reduce((total, hour) => total + pick(hour), 0);
    assert.equal(
      sum((hour) => hour.signUps),
      later.signUps,
    );
    assert.equal(
      sum((hour) => hour.orders),
      later.orders,
    );
    assert.equal(
      sum((hour) => usd(hour.revenue)),
      usd(later.revenue),
    );
    // The half-hour chart ends now, on the counts above.
    assert.equal(minutes.length, liveLimits.trendMinutes);
    assert.equal(minutes.at(-1)?.at, after.at);
    assert.equal(minutes.at(-1)?.visitors, after.visitors);
    assert.equal(minutes.at(-1)?.unlistedTabs, after.unlistedTabs);
    // Thirty minutes, each ending once, even on the minute itself.
    const turn = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    const onTheMinute = await liveReport(db, {
      presence: createPresence(),
      now: turn,
    });
    const ends = onTheMinute.trend.minutes.map((item) => item.at);
    assert.equal(new Set(ends).size, liveLimits.trendMinutes);
    assert.equal(ends.at(-1), turn.toISOString());
    assert.deepEqual([...ends].sort(), ends);

    // The newest open incident on /status.
    const incident = `inc_live_${suffix}`;
    incidents.push(incident);
    await db.insert(schema.statusIncidents).values({
      id: incident,
      title: `Slow checkout ${suffix}`,
      impact: "major",
      status: "identified",
      createdAt: new Date(Date.now() + 60_000),
    });
    assert.deepEqual((await live(boss.cookie))?.incident, {
      id: incident,
      title: `Slow checkout ${suffix}`,
      impact: "major",
      status: "identified",
    });
    await db
      .update(schema.statusIncidents)
      .set({ status: "resolved" })
      .where(eq(schema.statusIncidents.id, incident));
    assert.notEqual((await live(boss.cookie))?.incident?.id, incident);
    // Under an opt-in banner, a visitor who hasn't answered is counted by
    // their open tab, apart from the visitors, and never listed.
    assert.equal(
      (
        await call("PUT", "/api/admin/site/consent", {
          cookie: boss.cookie,
          body: {
            mode: "opt-in",
            regional: false,
            text: "",
            policyUrl: "/privacy",
          },
        })
      ).status,
      200,
    );
    const opened = await live(boss.cookie);
    assert.ok(opened);
    const tabs = opened.unlistedTabs;
    const tab = crypto.randomUUID();
    assert.equal((await presence({ tab })).status, 204);
    // Saying it again counts the tab once.
    assert.equal((await presence({ tab })).status, 204);
    const unlisted = await live(boss.cookie);
    assert.ok(unlisted);
    assert.equal(unlisted.unlistedTabs, tabs + 1);
    assert.equal(unlisted.visitors, opened.visitors, "a tab isn't a visitor");
    assert.equal(unlisted.trend.minutes.at(-1)?.unlistedTabs, tabs + 1);
    assert.equal(
      unlisted.trend.minutes.at(-1)?.visitors,
      opened.visitors,
      "nor in the chart",
    );
    assert.equal(
      unlisted.rows.filter((item) => item.path?.startsWith(`/live-${suffix}/`))
        .length,
      3,
      "nothing was stored for the tab",
    );
    // A beat from a visitor who hasn't said yes is ignored too.
    await visit([{ name: "engagement", path: path("pricing") }], {
      cookie: reader,
      session: `live-${suffix}-unanswered`,
    });
    assert.equal(
      (
        await db
          .select()
          .from(schema.analyticsEvents)
          .where(
            eq(schema.analyticsEvents.sessionId, `live-${suffix}-unanswered`),
          )
      ).length,
      0,
    );
    // A visitor who said yes is listed from their events instead; one who
    // said no isn't counted at all; bots, admins and bad tabs aren't either.
    await presence(
      { tab: crypto.randomUUID() },
      { cookie: "site_consent=yes" },
    );
    await presence({ tab: crypto.randomUUID() }, { cookie: "site_consent=no" });
    await presence({ tab: crypto.randomUUID() }, { agent: "Googlebot/2.1" });
    await presence({ tab: crypto.randomUUID() }, { cookie: boss.cookie });
    assert.equal((await presence({ tab: "not-a-tab" })).status, 400);
    assert.equal((await live(boss.cookie))?.unlistedTabs, tabs + 1);
    // The read-only demo counts on the site's pages only.
    const demoTab = crypto.randomUUID();
    await presence({ tab: demoTab }, { cookie: demo.cookie });
    assert.equal((await live(boss.cookie))?.unlistedTabs, tabs + 1);
    await presence({ tab: demoTab, site: true }, { cookie: demo.cookie });
    assert.equal((await live(boss.cookie))?.unlistedTabs, tabs + 2);
    // Off the site again, it's taken off.
    await presence({ tab: demoTab }, { cookie: demo.cookie });
    assert.equal((await live(boss.cookie))?.unlistedTabs, tabs + 1);
    // Closing the tab takes it off at once.
    assert.equal((await presence({ tab, left: true })).status, 204);
    assert.equal((await live(boss.cookie))?.unlistedTabs, tabs);
  } finally {
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (incidents.length)
      await db
        .delete(schema.statusIncidents)
        .where(inArray(schema.statusIncidents.id, incidents));
    if (orders.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orders));
    if (organisations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organisations));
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
