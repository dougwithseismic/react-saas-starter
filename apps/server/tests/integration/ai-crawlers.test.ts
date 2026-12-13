import assert from "node:assert/strict";
import test from "node:test";
import { buildAiRobotsPolicy } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAiCrawlerTracker } from "../../src/modules/analytics/ai-crawlers.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("server captures AI crawler visits cleanly, pairs human AI referrals, and serves admin report & CSV export", {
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
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const aiCrawlers = createAiCrawlerTracker(db);
  const app = createApp(db, auth, env, { aiCrawlers });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const insertedEventIds: string[] = [];

  // Clear table before test so counts are exact.
  await db.delete(schema.aiCrawlerVisits);
  const beforeSettings = await db.select().from(schema.siteSettings);

  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }

  try {
    const admin = await signup("ai-admin");
    const member = await signup("ai-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Signed-out & non-admin requests are rejected.
    assert.equal(
      (await app.request("/api/admin/analytics/ai-agents")).status,
      401,
    );
    assert.equal(
      (
        await app.request("/api/admin/analytics/ai-agents", {
          headers: { cookie: member.cookie },
        })
      ).status,
      403,
    );

    // Simulate real AI crawler & live user fetches hitting public endpoints.
    const resLlms = await app.request("/llms.txt", {
      headers: {
        "user-agent":
          "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0",
      },
    });
    assert.equal(resLlms.status, 200);

    const resLlmsFull = await app.request("/llms-full.txt", {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; Claude-SearchBot/1.0)",
      },
    });
    assert.equal(resLlmsFull.status, 200);

    const resRobots = await app.request("/robots.txt", {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; GPTBot/1.2)",
      },
    });
    assert.equal(resRobots.status, 200);

    const resSitemap = await app.request("/sitemap.xml", {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; PerplexityBot/1.0)",
      },
    });
    assert.equal(resSitemap.status, 200);

    // API endpoints and human browsers must NOT be recorded in ai_crawler_visits.
    await app.request("/api/platform/modules", {
      headers: { "user-agent": "Mozilla/5.0 (compatible; GPTBot/1.2)" },
    });
    await app.request("/llms.txt", {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36",
      },
    });

    await aiCrawlers.flush();

    // Seed a human referral from chatgpt.com to verify the AI-to-human loop.
    const eventId = `ai-ref-${suffix}`;
    insertedEventIds.push(eventId);
    await db.insert(schema.analyticsEvents).values({
      id: eventId,
      name: "page_viewed",
      source: "client",
      visitorId: `vis-${suffix}`,
      path: "/llms.txt",
      referrer: "chatgpt.com",
      properties: {},
    });

    const reportRes = await app.request(
      "/api/admin/analytics/ai-agents?days=30",
      {
        headers: { cookie: admin.cookie },
      },
    );
    assert.equal(reportRes.status, 200, await reportRes.clone().text());
    const report = await reportRes.json();

    assert.equal(report.totals.hits, 4);
    assert.equal(report.totals.userFetchHits, 1);
    assert.equal(report.totals.searchHits, 2);
    assert.equal(report.totals.trainingHits, 1);
    assert.equal(report.totals.uniqueBots, 4);
    assert.equal(report.totals.llmsTxtHits, 2);
    assert.equal(report.totals.humanReferrals, 1);
    assert.equal(report.robotsPolicy, "welcome_all");

    // Filtering by intent=user_fetch returns only ChatGPT-User.
    const ufRes = await app.request(
      "/api/admin/analytics/ai-agents?days=30&intent=user_fetch",
      {
        headers: { cookie: admin.cookie },
      },
    );
    const uf = await ufRes.json();
    assert.equal(uf.totals.hits, 1);
    assert.equal(uf.bots.length, 1);
    assert.equal(uf.bots[0].botId, "chatgpt-user");

    // CSV export returns valid CSV headers and rows.
    const csvRes = await app.request(
      "/api/admin/analytics/ai-agents/export?days=30",
      {
        headers: { cookie: admin.cookie },
      },
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
    const csv = await csvRes.text();
    assert.ok(csv.startsWith("Path,Resource,AI Visits,"));
    assert.ok(csv.includes("/llms.txt"));

    // Updating robots.txt policy via Site Settings reflects blocked status for training bots immediately.
    const searchOnlyRules = buildAiRobotsPolicy("search_only");
    const putRes = await app.request("/api/admin/site/settings", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        cookie: admin.cookie,
      },
      body: JSON.stringify({
        name: "",
        summary: "",
        shareImage: "",
        robots: searchOnlyRules,
        googleVerification: "",
      }),
    });
    assert.equal(putRes.status, 200, await putRes.clone().text());
    const policyRes = await app.request(
      "/api/admin/analytics/ai-agents?days=30",
      {
        headers: { cookie: admin.cookie },
      },
    );
    const policyReport = await policyRes.json();
    assert.equal(policyReport.robotsPolicy, "search_only");
    const gptBot = policyReport.bots.find(
      (b: { botId: string }) => b.botId === "gptbot",
    );
    const chatgptUser = policyReport.bots.find(
      (b: { botId: string }) => b.botId === "chatgpt-user",
    );
    assert.equal(gptBot?.robotsStatus, "blocked");
    assert.equal(chatgptUser?.robotsStatus, "allowed");
  } finally {
    await db.delete(schema.aiCrawlerVisits);
    if (insertedEventIds.length) {
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, insertedEventIds));
    }
    if (users.length) {
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    if (beforeSettings.length > 0 && beforeSettings[0]) {
      await db
        .update(schema.siteSettings)
        .set({ robots: beforeSettings[0].robots });
    } else {
      await db.delete(schema.siteSettings);
    }
    await pool.end();
  }
});
