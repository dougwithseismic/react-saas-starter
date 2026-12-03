import assert from "node:assert/strict";
import test from "node:test";
import {
  type ExperimentSpeed,
  experimentCreateSchema,
  type SpeedSummary,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { alertSlowPages } from "../../src/modules/alerts/producers.js";
import type { Alerts } from "../../src/modules/alerts/service.js";
import { windowDays } from "../../src/modules/analytics/metrics.js";
import { createSpeed } from "../../src/modules/analytics/speed.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { testIp } from "./client-ip.js";

const desktop =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const phone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

/** Postgres' percentile_cont(0.75): linear between the samples around it. */
function p75(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = 0.75 * (sorted.length - 1);
  const low = sorted[Math.floor(at)] ?? 0;
  const high = sorted[Math.ceil(at)] ?? 0;
  return low + (high - low) * (at - Math.floor(at));
}

// Real-user speed (PRD 69): samples in through the public beacon, out as
// p75 per page and per variant, with Poor pages raised as alerts.
test("speed samples become p75 per page and per variant", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const experiments = createExperiments(db);
  const speed = createSpeed(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const path = (name: string) => `/t-${suffix}/${name}`;
  const pageId = `page-${suffix}`;
  const users: string[] = [];
  let experimentId = "";
  const ip = () => testIp();

  async function vitals(
    body: unknown,
    options: { cookie?: string; agent?: string } = {},
  ) {
    const response = await app.request("/api/vitals", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip(),
        "user-agent": options.agent ?? desktop,
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
    return response.status;
  }
  async function account(name: string) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": desktop,
        [CLIENT_IP_HEADER]: ip(),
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
  const get = (url: string, cookie: string) =>
    app.request(url, {
      headers: { origin: env.APP_ORIGIN, "user-agent": desktop, cookie },
    });
  const stored = (name: string) =>
    db
      .select()
      .from(schema.webVitals)
      .where(eq(schema.webVitals.path, path(name)));

  try {
    const boss = await account("speed-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    const member = await account("speed-member");

    // Input is validated: known metrics once each, bounded values and paths.
    const one = [{ name: "LCP", value: 1200 }];
    assert.equal(await vitals({ path: "/x", metrics: [] }), 400);
    assert.equal(
      await vitals({ path: "/x", metrics: [{ name: "FID", value: 10 }] }),
      400,
    );
    assert.equal(
      await vitals({ path: "/x", metrics: [{ name: "LCP", value: -1 }] }),
      400,
    );
    assert.equal(
      await vitals({ path: "/x", metrics: [{ name: "CLS", value: 99 }] }),
      400,
    );
    assert.equal(await vitals({ path: "/x", metrics: [...one, ...one] }), 400);
    assert.equal(
      await vitals({ path: `/${"a".repeat(400)}`, metrics: one }),
      400,
    );
    assert.equal(await vitals({ path: "x", metrics: one }), 400);

    // Bots, the app's own screens and signed-in admins aren't stored.
    assert.equal(
      await vitals({ path: path("bot"), metrics: one }, { agent: "Googlebot" }),
      204,
    );
    assert.equal(await vitals({ path: "/admin/analytics", metrics: one }), 204);
    assert.equal(
      await vitals(
        { path: path("boss"), metrics: one },
        { cookie: boss.cookie },
      ),
      204,
    );
    assert.equal((await stored("bot")).length, 0);
    assert.equal((await stored("boss")).length, 0);
    const before = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.webVitals)
      .where(eq(schema.webVitals.path, "/admin/analytics"));
    assert.equal(before[0]?.n, 0);
    // The read-only demo anyone opens from a feature page (PRD 106) is a
    // signed-out visitor on the site: its samples count, as a visitor's.
    const demo = await account("speed-demo");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    assert.equal(
      await vitals(
        { path: path("demo"), metrics: one },
        { cookie: demo.cookie },
      ),
      204,
    );
    assert.equal((await stored("demo")).length, 1);

    // A query is dropped; the device comes from the user agent.
    assert.equal(
      await vitals({
        path: `${path("home")}?utm_source=x`,
        metrics: [
          { name: "LCP", value: 1800 },
          { name: "CLS", value: 0.05 },
          { name: "INP", value: 120 },
          { name: "TTFB", value: 300 },
        ],
      }),
      204,
    );
    assert.equal(
      await vitals(
        { path: path("home"), metrics: [{ name: "LCP", value: 3000 }] },
        { agent: phone },
      ),
      204,
    );
    const home = await stored("home");
    assert.equal(home.length, 5);
    assert.deepEqual([...new Set(home.map((row) => row.device))].sort(), [
      "desktop",
      "mobile",
    ]);

    // A running page test: each sample counts towards the visitor's stored
    // variant, whatever the browser claims.
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `speed-${suffix}`,
      title: "Speed",
      content: {},
      published: { title: "Speed", description: "", content: {} },
      publishedAt: new Date(),
    });
    const created = await experiments.create(
      boss.id,
      experimentCreateSchema.parse({
        name: `Speed ${suffix}`,
        kind: "page",
        pageId,
        goal: {
          type: "events",
          match: "any",
          events: [{ name: "subscribed" }],
        },
      }),
    );
    experimentId = created.id;
    await experiments.act(experimentId, { action: "start" });
    const lcp: Record<string, number[]> = { a: [], b: [] };
    for (let i = 0; i < 160; i++) {
      const visitorId = crypto.randomUUID();
      const [assigned] = await experiments.assign({
        experimentIds: [experimentId],
        visitorId,
        bot: false,
        admin: false,
        device: "desktop",
      });
      const key = assigned?.key === "b" ? "b" : "a";
      // Variant B is about a second slower.
      const value = (key === "b" ? 2600 : 1500) + (i % 20) * 25;
      lcp[key]?.push(value);
      assert.equal(
        await vitals(
          {
            path: path("landing"),
            experimentIds: [experimentId, "not-a-test"],
            metrics: [
              { name: "LCP", value },
              { name: "CLS", value: key === "b" ? 0.2 : 0.02 },
            ],
          },
          { cookie: `exp_vid=${visitorId}` },
        ),
        204,
      );
    }
    // Naming the test without an assignment counts towards no variant.
    await vitals(
      {
        path: path("landing"),
        experimentIds: [experimentId],
        metrics: [{ name: "INP", value: 90 }],
      },
      { cookie: `exp_vid=${crypto.randomUUID()}` },
    );
    const landing = await stored("landing");
    const tagged = landing.filter((row) => row.experiments[experimentId]);
    assert.equal(tagged.length, 320);
    assert.ok(tagged.every((row) => Object.keys(row.experiments).length === 1));
    assert.equal(landing.length - tagged.length, 1);
    assert.ok((lcp.a?.length ?? 0) >= 50 && (lcp.b?.length ?? 0) >= 50);

    // The summary: p75 per page and metric, admins only.
    assert.equal(
      (await get("/api/admin/analytics/speed", member.cookie)).status,
      403,
    );
    const response = await get(
      "/api/admin/analytics/speed?days=7",
      boss.cookie,
    );
    assert.equal(response.status, 200);
    const summary = (await response.json()) as SpeedSummary;
    assert.equal(summary.days, 7);
    const page = summary.pages.find((row) => row.path === path("landing"));
    assert.ok(page);
    const all = [...(lcp.a ?? []), ...(lcp.b ?? [])];
    assert.deepEqual(page.metrics.LCP, {
      p75: Math.round(p75(all)),
      samples: 160,
    });
    assert.equal(page.metrics.INP.samples, 1);
    assert.deepEqual(page.metrics.TTFB, { p75: null, samples: 0 });
    const homeRow = summary.pages.find((row) => row.path === path("home"));
    assert.deepEqual(homeRow?.metrics.LCP, { p75: 2700, samples: 2 });
    const mobile = (await (
      await get("/api/admin/analytics/speed?days=28&device=mobile", boss.cookie)
    ).json()) as SpeedSummary;
    assert.deepEqual(
      mobile.pages.find((row) => row.path === path("home"))?.metrics.LCP,
      { p75: 3000, samples: 1 },
    );
    assert.equal(
      mobile.pages.some((row) => row.path === path("landing")),
      false,
    );

    // Per variant, in the summary and for the results page.
    const test = summary.experiments.find(
      (row) => row.experimentId === experimentId,
    );
    assert.ok(test);
    const [control, variant] = test.variants;
    assert.equal(control?.verdict, "control");
    assert.equal(control?.lcp.p75, Math.round(p75(lcp.a ?? [])));
    assert.equal(control?.cls.p75, 0.02);
    assert.equal(variant?.verdict, "slower");
    assert.equal(variant?.cls.p75, 0.2);
    const fromResults = (await (
      await get(
        `/api/admin/analytics/speed/experiments/${experimentId}`,
        boss.cookie,
      )
    ).json()) as ExperimentSpeed;
    assert.deepEqual(fromResults.variants, test.variants);
    assert.equal(
      (await get("/api/admin/analytics/speed/experiments/missing", boss.cookie))
        .status,
      404,
    );

    // A page Poor for a day is raised once per page and day.
    for (let i = 0; i < 50; i++)
      await vitals({
        path: path("slow"),
        metrics: [
          { name: "LCP", value: 4500 + i },
          { name: "CLS", value: 0.05 },
        ],
      });
    const [today] = windowDays(1);
    assert.ok(today);
    const poor = await speed.poorPages(today);
    const slow = poor.find((row) => row.path === path("slow"));
    assert.deepEqual(
      slow?.metrics.map((metric) => metric.metric),
      ["LCP"],
    );
    // B's CLS (0.2) is Needs work, and the landing page's LCP isn't Poor.
    assert.equal(
      poor.some((row) => row.path === path("landing")),
      false,
    );
    const sent: { event: string; key: string; title: string }[] = [];
    const alerts = {
      async enqueue(event: string, message: { key: string; title: string }) {
        sent.push({ event, key: message.key, title: message.title });
      },
    } as unknown as Alerts;
    await alertSlowPages(alerts, speed, [today]);
    const mine = sent.filter((alert) => alert.key.includes(suffix));
    assert.deepEqual(mine, [
      {
        event: "speed.poor",
        key: `speed.poor:${path("slow")}:${today}`,
        title: `${path("slow")} is slow for visitors`,
      },
    ]);

    // Old samples are pruned.
    const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);
    assert.ok((await speed.prune(later)) >= 371);
    assert.equal((await stored("landing")).length, 0);
  } finally {
    await db
      .delete(schema.webVitals)
      .where(sql`${schema.webVitals.path} like ${`/t-${suffix}/%`}`);
    if (experimentId)
      await db
        .delete(schema.experiments)
        .where(eq(schema.experiments.id, experimentId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
