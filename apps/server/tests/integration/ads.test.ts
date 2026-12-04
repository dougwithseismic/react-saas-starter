import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { AdInsightRow } from "../../src/modules/ads/meta-insights.js";
import {
  type MetaInsights,
  metaAdsConfig,
} from "../../src/modules/ads/meta-insights.js";
import type { DailyRate, RateSource } from "../../src/modules/ads/rates.js";
import { addDays } from "../../src/modules/ads/report.js";
import { createAds } from "../../src/modules/ads/service.js";
import { adTools } from "../../src/modules/agent-tools/ad-tools.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import {
  createEventStore,
  type StoredEvent,
} from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import { MetaGraphError } from "../../src/modules/feeds/meta.js";
import { testIp } from "./client-ip.js";
import { emptyDatabases } from "./databases.js";

/*
 * Ad spend and return on ad spend (PRD 103, part B), against a database of
 * its own (the report counts every order and invoice): the daily import
 * from a fake Meta, Meta visits kept from the event store, Stripe revenue
 * net of refunds credited to them, the report, its routes and its agent
 * tool. Nothing here reaches Meta, Stripe or the rates service.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("return on ad spend counts Meta spend against Stripe revenue net of refunds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const made = await emptyDatabases([`starter_ads_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const base = {
    DATABASE_URL: made.urls[0],
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    // A password session may import (the passkey step-up has its own test).
    ADMIN_PASSKEY_STEP_UP: "off",
  };
  // The app itself has no ad account: Analytics → Ads says how to connect.
  const env = readEnvironment(base);
  const connected = metaAdsConfig(
    readEnvironment({
      ...base,
      META_AD_ACCOUNT_ID: "act_1234567",
      META_ADS_ACCESS_TOKEN: "ads-token-with-twenty-plus-characters",
    }),
  );
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const store = createEventStore(db);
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
  try {
    await db
      .insert(schema.storeSettings)
      .values({ id: "store", currency: "GBP" });

    // Meta, faked: an account billed in dollars.
    const row = (
      day: string,
      campaign: [string, string],
      ad: [string, string],
      spend: number,
    ): AdInsightRow => ({
      day,
      campaignId: campaign[0],
      campaignName: campaign[1],
      adSetId: `set-${ad[0]}`,
      adSetName: `Set ${ad[1]}`,
      adId: ad[0],
      adName: ad[1],
      spend,
      impressions: 1000,
      clicks: 20,
      purchases: 2,
      purchaseValue: spend * 3,
    });
    const winter: [string, string] = ["c1", "Winter"];
    const summer: [string, string] = ["c2", "Summer"];
    let rows = [
      row("2026-11-29", winter, ["a1", "Red scarf"], 5000),
      row("2026-11-30", winter, ["a1", "Red scarf"], 5000),
      row("2026-11-30", winter, ["a2", "Blue hat"], 2500),
      row("2026-12-01", summer, ["a3", "Sandals"], 2500),
    ];
    let refuse = false;
    const ranges: { since: string; until: string }[] = [];
    const insights: MetaInsights = {
      async daily(range) {
        ranges.push(range);
        if (refuse)
          throw new MetaGraphError(
            "Invalid OAuth access token",
            400,
            190,
            "auth",
          );
        return { currency: "USD", rows };
      },
    };
    // The ECB, faked: €1 is $1.25 and £1 every day.
    const fetched: { since: string; until: string }[] = [];
    const rates: RateSource = {
      async daily(range) {
        fetched.push(range);
        const days: DailyRate[] = [];
        for (let day = range.since; day <= range.until; day = addDays(day, 1))
          days.push(
            { day, currency: "EUR", perEuro: 1 },
            { day, currency: "USD", perEuro: 1.25 },
            { day, currency: "GBP", perEuro: 1 },
          );
        return days;
      },
    };
    const quiet = { warn() {}, info() {} };
    const ads = createAds(db, {
      config: connected,
      insights,
      rates,
      logger: quiet,
    });
    const now = new Date("2026-12-01T10:00:00Z");

    // Before the first import: connected, nothing yet.
    const empty = await ads.report({ days: 7, now });
    assert.equal(empty.currency, "GBP");
    assert.deepEqual(empty.setup, {
      connected: true,
      missing: [],
      accountId: "1234567",
      accountCurrency: null,
      importedAt: null,
      error: null,
    });
    assert.deepEqual(empty.campaigns, []);
    assert.equal(empty.daily.length, 7);

    // A day the import doesn't read again stays as it was.
    await db.insert(schema.adSpend).values({
      ...row("2026-11-03", winter, ["a1", "Red scarf"], 1250),
      platform: "meta",
      accountId: "1234567",
      currency: "USD",
      importedAt: new Date("2026-11-04T04:00:00Z"),
    });
    assert.deepEqual(await ads.importSpend(now), {
      rows: 4,
      importedAt: now.toISOString(),
    });
    assert.deepEqual(ranges, [{ since: "2026-11-04", until: "2026-12-01" }]);
    // Rates are fetched because dollars aren't the store's pounds.
    assert.deepEqual(fetched, [{ since: "2026-08-03", until: "2026-12-01" }]);

    // Meta revises a day: the window is replaced, the older day kept.
    rows = rows.map((each) =>
      each.day === "2026-11-30" && each.adId === "a1"
        ? { ...each, spend: 6250, purchaseValue: 18750 }
        : each,
    );
    await ads.importSpend(now);
    const stored = await db
      .select({ day: schema.adSpend.day, spend: schema.adSpend.spend })
      .from(schema.adSpend)
      .where(eq(schema.adSpend.adId, "a1"))
      .orderBy(schema.adSpend.day);
    assert.deepEqual(stored, [
      { day: "2026-11-03", spend: 1250 },
      { day: "2026-11-29", spend: 5000 },
      { day: "2026-11-30", spend: 6250 },
    ]);
    // The rates are up to date: not fetched again.
    assert.equal(fetched.length, 1);

    // A refused token is shown, the spend kept; the next import clears it.
    refuse = true;
    await assert.rejects(
      ads.importSpend(now),
      (error) => error instanceof MetaGraphError,
    );
    const refused = await ads.report({ days: 7, now });
    assert.match(
      refused.setup.error ?? "",
      /^Meta refused the token or the ad account: Invalid OAuth access token/,
    );
    assert.equal(refused.totals.spend, 13000);
    refuse = false;
    await ads.importSpend(now);

    // Meta visits, kept from the event store as they're recorded.
    const event = (
      visitorId: string | null,
      at: string,
      properties: StoredEvent["properties"],
      name = "page_viewed",
    ): StoredEvent => ({
      name,
      source: "client",
      visitorId,
      userId: null,
      sessionId: "s",
      path: "/",
      referrer: null,
      properties,
      occurredAt: new Date(at),
    });
    for (const each of [
      event("v1", "2026-11-29T09:00:00Z", {
        utm_source: "facebook",
        utm_campaign: "c1",
        utm_content: "a1",
      }),
      // Meta's click id alone is a Meta visit.
      event("v2", "2026-11-30T12:00:00Z", { click_id: "fbclid" }),
      event("v3", "2026-11-30T12:00:00Z", {
        utm_source: "google",
        utm_campaign: "c1",
      }),
      // A campaign named, not by id; an address in a tag isn't kept.
      event("v4", "2026-11-28T08:00:00Z", {
        utm_source: "Instagram",
        utm_campaign: "winter",
        utm_content: "someone@example.com",
      }),
      // Too long before its payment to be credited.
      event("v5", "2026-11-20T00:00:00Z", {
        utm_source: "fb",
        utm_campaign: "c2",
      }),
      event(
        "v1",
        "2026-11-29T09:01:00Z",
        { utm_source: "facebook" },
        "signed_up",
      ),
      event(null, "2026-11-29T09:00:00Z", { utm_source: "facebook" }),
    ])
      await ads.recordVisit(each);
    const visits = await db
      .select({
        visitorId: schema.adVisits.visitorId,
        campaign: schema.adVisits.campaign,
        content: schema.adVisits.content,
      })
      .from(schema.adVisits)
      .orderBy(schema.adVisits.visitorId);
    assert.deepEqual(visits, [
      { visitorId: "v1", campaign: "c1", content: "a1" },
      { visitorId: "v2", campaign: null, content: null },
      { visitorId: "v4", campaign: "winter", content: null },
      { visitorId: "v5", campaign: "c2", content: null },
    ]);

    // Store orders, in pounds.
    const fbc = (at: string) => `fb.1.${Date.parse(at)}.IwAR-click`;
    const order = (
      id: string,
      visitorId: string,
      paidAt: string | null,
      total: number,
      extra: Partial<typeof schema.storeOrders.$inferInsert> = {},
    ): typeof schema.storeOrders.$inferInsert => ({
      id: `${id}_${suffix}`,
      status: paidAt ? "paid" : "pending",
      visitorId,
      currency: "gbp",
      subtotal: total,
      total,
      paidAt: paidAt ? new Date(paidAt) : null,
      ...extra,
    });
    const tracked = (cookie: string | null) => ({
      fbp: null,
      fbc: cookie,
      ip: null,
      userAgent: null,
      pageUrl: null,
      consent: "granted",
    });
    await db.insert(schema.storeOrders).values([
      // A quarter refunded: £75 counts.
      order("o1", "v1", "2026-11-30T10:00:00Z", 10000, {
        status: "partially_refunded",
        amountRefunded: 2500,
      }),
      // Refunded in full: a sale worth nothing.
      order("o7", "v1", "2026-11-30T11:00:00Z", 2000, {
        status: "refunded",
        amountRefunded: 2000,
      }),
      order("o2", "v2", "2026-12-01T08:00:00Z", 4000),
      // No Meta visit, but Meta's click cookie from two days before.
      order("o3", "v-cookie", "2026-12-01T09:00:00Z", 3000, {
        attribution: tracked(fbc("2026-11-29T09:00:00Z")),
      }),
      // Not counted: unpaid, a visit too long before, a cookie too old,
      // a visitor Meta never sent.
      order("o4", "v1", null, 9900),
      order("o5", "v5", "2026-12-01T09:30:00Z", 9000),
      order("o6", "v-stale", "2026-12-01T09:30:00Z", 9000, {
        attribution: tracked(fbc("2026-11-10T09:00:00Z")),
      }),
      // A bundle that started a plan: its first invoice is this order's.
      order("o8", "v-bundle", "2026-11-30T09:00:00Z", 6400, {
        stripeInvoiceId: `in_bundle_${suffix}`,
      }),
    ]);

    // A plan invoice in dollars, reaching its buyer's Meta visit through
    // the workspace's first touch; refunded in part through billing's hook.
    await db.insert(schema.organization).values([
      { id: `org_${suffix}`, name: "Acme", slug: `acme-${suffix}` },
      { id: `org2_${suffix}`, name: "Other", slug: `other-${suffix}` },
    ]);
    await db.insert(schema.firstTouches).values({
      visitorId: "v4",
      landingPath: "/",
      firstSeenAt: new Date("2026-11-28T08:00:00Z"),
      organizationId: `org_${suffix}`,
    });
    await db.insert(schema.paidInvoices).values([
      {
        invoiceId: `in_plan_${suffix}`,
        organizationId: `org_${suffix}`,
        amountPaid: 5000,
        currency: "usd",
        paidAt: new Date("2026-11-29T10:00:00Z"),
      },
      // The bundle's invoice: counted once, as its order.
      {
        invoiceId: `in_bundle_${suffix}`,
        organizationId: `org_${suffix}`,
        amountPaid: 8000,
        currency: "usd",
        paidAt: new Date("2026-11-30T09:00:00Z"),
      },
      // A workspace with no first touch.
      {
        invoiceId: `in_other_${suffix}`,
        organizationId: `org2_${suffix}`,
        amountPaid: 7000,
        currency: "usd",
        paidAt: new Date("2026-11-30T09:00:00Z"),
      },
    ]);
    const automations = createAutomations(db, env, {
      alerts: { channel: async () => null },
    });
    const refunded = automations.hooks.invoiceRefunded?.[0];
    assert.ok(refunded);
    const refund = (amountRefunded: number) => ({
      eventId: `evt_${amountRefunded}_${suffix}`,
      invoiceId: `in_plan_${suffix}`,
      organizationId: `org_${suffix}`,
      reason: "refund" as const,
      chargeId: `ch_${suffix}`,
      amount: 5000,
      amountRefunded,
      currency: "usd",
      fullyRefunded: false,
      refundedAt: new Date("2026-11-30T10:00:00Z"),
    });
    await refunded(refund(1000), db as never);
    // An earlier refund's event arriving late doesn't lower the total.
    await refunded(refund(600), db as never);
    const backOf = async (invoiceId: string) =>
      (
        await db
          .select({ amountRefunded: schema.paidInvoices.amountRefunded })
          .from(schema.paidInvoices)
          .where(eq(schema.paidInvoices.invoiceId, invoiceId))
      )[0]?.amountRefunded;
    assert.equal(await backOf(`in_plan_${suffix}`), 1000);
    // A lost chargeback adds its own amount to the refunds, up to what was
    // paid.
    const other = (reason: "refund" | "chargeback", amountRefunded: number) =>
      refunded(
        {
          ...refund(amountRefunded),
          eventId: `evt_other_${reason}_${amountRefunded}_${suffix}`,
          invoiceId: `in_other_${suffix}`,
          organizationId: `org2_${suffix}`,
          amount: 7000,
          reason,
        },
        db as never,
      );
    await other("refund", 2000);
    await other("chargeback", 4000);
    assert.equal(await backOf(`in_other_${suffix}`), 6000);
    await other("chargeback", 3000);
    assert.equal(await backOf(`in_other_${suffix}`), 7000);

    // The acceptance check: return on ad spend from Stripe revenue, net of
    // refunds, in pounds.
    const week = await ads.report({ days: 7, now });
    assert.equal(week.setup.accountCurrency, "USD");
    assert.equal(week.setup.importedAt, now.toISOString());
    assert.equal(week.setup.error, null);
    // $162.50 of spend is £130.
    assert.equal(week.totals.spend, 13000);
    assert.deepEqual(week.totals.accountSpend, [
      { currency: "USD", amount: 16250 },
    ]);
    // £75 + £0 + £40 + £30 + $40 (£32).
    assert.equal(week.totals.revenue, 17700);
    assert.equal(week.totals.sales, 5);
    assert.equal(week.totals.refunded, 2500 + 2000 + 800);
    assert.equal(week.totals.roas, 1.36);
    assert.deepEqual(week.totals.meta, {
      purchases: 8,
      value: 39000,
      roas: 3,
    });
    assert.deepEqual(week.unconverted, []);
    assert.deepEqual(
      week.campaigns.map((each) => [
        each.id,
        each.name,
        each.spend,
        each.sales,
        each.revenue,
        each.roas,
      ]),
      [
        ["c1", "Winter", 11000, 3, 10700, 0.97],
        ["c2", "Summer", 2000, 0, 0, 0],
        [null, "Not matched to a campaign", 0, 2, 7000, null],
      ],
    );
    assert.deepEqual(
      week.campaigns[0]?.ads.map((each) => [
        each.id,
        each.name,
        each.adSetName,
        each.spend,
        each.sales,
        each.revenue,
      ]),
      [
        ["a1", "Red scarf", "Set Red scarf", 9000, 2, 7500],
        ["a2", "Blue hat", "Set Blue hat", 2000, 0, 0],
        [null, "Not matched to an ad", null, 0, 1, 3200],
      ],
    );
    assert.deepEqual(week.daily.at(-2), {
      day: "2026-11-30",
      spend: 7000,
      revenue: 7500,
    });
    // Thirty days take in the day before the import's window.
    const month = await ads.report({ days: 30, now });
    assert.equal(month.totals.spend, 14000);
    assert.equal(month.totals.revenue, 17700);
    assert.equal(month.totals.roas, 1.26);

    // The agent tool reads the same report.
    const tool = adTools({ ads }).find((each) => each.name === "ad_returns");
    assert.ok(tool);
    const context = { session: { user: { id: "u1" } }, headers: new Headers() };
    const read = (await tool.handler(
      tool.input.parse({ days: 7 }),
      context as never,
    )) as { days: number; currency: string; setup: { connected: boolean } };
    assert.equal(read.days, 7);
    assert.equal(read.currency, "GBP");
    assert.equal(read.setup.connected, true);
    // 30 days by default; another window is refused.
    assert.deepEqual(tool.input.parse({}), { days: 30 });
    assert.throws(() => tool.input.parse({ days: 12 }));
    assert.throws(() => tool.input.parse({ days: 7, campaign: "c1" }));
    const none = adTools({}).find((each) => each.name === "ad_returns");
    await assert.rejects(
      none?.handler({}, context as never) ?? Promise.resolve(),
      /isn't available/,
    );

    // The day's import: once, from 04:00 UTC, pruning past retention.
    await db.insert(schema.adVisits).values({
      id: crypto.randomUUID(),
      platform: "meta",
      visitorId: "v-ancient",
      campaign: null,
      content: null,
      at: new Date("2025-10-01T00:00:00Z"),
    });
    assert.equal(await ads.tick(new Date("2026-12-02T03:59:00Z")), "not-due");
    assert.equal(await ads.tick(new Date("2026-12-02T04:05:00Z")), "imported");
    assert.equal(await ads.tick(new Date("2026-12-02T09:00:00Z")), "not-due");
    assert.equal(ranges.at(-1)?.until, "2026-12-02");
    const ancient = await db
      .select()
      .from(schema.adVisits)
      .where(eq(schema.adVisits.visitorId, "v-ancient"));
    assert.deepEqual(ancient, []);
    refuse = true;
    assert.equal(await ads.tick(new Date("2026-12-03T04:00:00Z")), "failed");
    refuse = false;

    // Without an ad account: nothing to import, and what to set.
    const off = createAds(db, {
      config: { accountId: null, accessToken: null, graphVersion: "v21.0" },
      insights: null,
      rates: null,
    });
    assert.equal(await off.tick(now), "off");
    await assert.rejects(off.importSpend(now), { name: "AdsNotConnected" });

    // The routes: admins and viewers read it; only admins import.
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
          email: `${name}-${suffix}@example.com`,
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
    const call = (method: string, url: string, cookie?: string) =>
      app.request(url, {
        method,
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          "user-agent": browser,
          ...(cookie ? { cookie } : {}),
        },
      });
    const boss = await account("ads-admin");
    const viewer = await account("ads-viewer");
    const member = await account("ads-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const url = "/api/admin/analytics/ads";
    assert.equal((await call("GET", url)).status, 401);
    assert.equal((await call("GET", url, member.cookie)).status, 403);
    const shown = await call("GET", url, viewer.cookie);
    assert.equal(shown.status, 200);
    const body = await shown.json();
    assert.equal(body.days, 30);
    assert.equal(body.currency, "GBP");
    assert.deepEqual(body.setup.missing, [
      "META_AD_ACCOUNT_ID",
      "META_ADS_ACCESS_TOKEN",
    ]);
    assert.equal(body.setup.connected, false);
    assert.equal(
      (await call("GET", `${url}?days=7`, viewer.cookie)).status,
      200,
    );
    const odd = await call("GET", `${url}?days=12`, boss.cookie);
    assert.equal((await odd.json()).days, 30);
    assert.equal(
      (await call("POST", `${url}/import`, viewer.cookie)).status,
      403,
    );
    const unconnected = await call("POST", `${url}/import`, boss.cookie);
    assert.equal(unconnected.status, 409);
    assert.match(
      (await unconnected.json()).error.message,
      /META_AD_ACCOUNT_ID/,
    );

    // Through the app: a Meta page view reaches the visits, others don't.
    async function pageView(properties: object) {
      const response = await app.request("/api/events", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          [CLIENT_IP_HEADER]: testIp(),
          "user-agent": browser,
        },
        body: JSON.stringify({
          events: [
            {
              name: "page_viewed",
              sessionId: crypto.randomUUID(),
              path: "/landing",
              properties,
            },
          ],
        }),
      });
      assert.equal(response.status, 204, await response.clone().text());
      await store.flush();
      const visitor = response.headers
        .get("set-cookie")
        ?.match(/exp_vid=([^;]+)/)?.[1];
      assert.ok(visitor);
      return db
        .select({
          campaign: schema.adVisits.campaign,
          content: schema.adVisits.content,
        })
        .from(schema.adVisits)
        .where(eq(schema.adVisits.visitorId, visitor));
    }
    assert.deepEqual(
      await pageView({
        utm_source: "facebook",
        utm_campaign: "c9",
        utm_content: "a9",
      }),
      [{ campaign: "c9", content: "a9" }],
    );
    assert.deepEqual(await pageView({ click_id: "fbclid" }), [
      { campaign: null, content: null },
    ]);
    assert.deepEqual(await pageView({ utm_source: "google" }), []);
  } finally {
    await store.flush();
    await pool.end();
    await made.drop();
  }
});
