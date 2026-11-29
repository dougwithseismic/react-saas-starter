/*
 * What to test next (PRD 65) against a real database: a published page with
 * traffic and no test is listed with its numbers and a reason, a finished
 * test whose winner isn't on the page is listed to ship, a page with a
 * running test is left out, and the agent tool returns exactly the list the
 * admin route does. Admins only. A visitor counts once across a page's
 * addresses in every language, and only a sign-up after their first view
 * converts them. A winner stays applied through later edits elsewhere on
 * the page.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  experimentCreateSchema,
  type GrowthOpportunities,
  starterPageContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createOpportunities } from "../../src/modules/experiments/opportunities.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

test("growth opportunities rank pages and tests, the same for admins and agents", {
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
  const app = createApp(db, auth, env);
  const experiments = createExperiments(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const visitors: string[] = [];
  const experimentIds: string[] = [];

  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function signUp(name: string, role: "admin" | "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const signedUp = await response.json();
    users.push(signedUp.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    return { id: signedUp.user.id as string, cookie };
  }
  async function addPage(name: string, content = {}) {
    const id = `page-${name}-${suffix}`;
    await db.insert(schema.pages).values({
      id,
      slug: `${name}-${suffix}`,
      title: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
      content,
      published: { title: name, description: "", content },
      publishedAt: new Date(),
    });
    return { id, slug: `${name}-${suffix}`, path: `/${name}-${suffix}` };
  }
  let accounts = 0;
  /**
   * `count` visitors view the page today. The first `signedUp` sign up a
   * second after; the next `before` signed up a minute before they viewed
   * it. Returns the visitors' ids.
   */
  async function views(
    path: string,
    count: number,
    signedUp = 0,
    before = 0,
    ids: string[] = [],
  ) {
    const viewedAt = new Date(Date.now() - 60_000);
    const rows: (typeof schema.analyticsEvents.$inferInsert)[] = [];
    const seen: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const visitorId = ids[index] ?? crypto.randomUUID();
      if (!visitors.includes(visitorId)) visitors.push(visitorId);
      seen.push(visitorId);
      rows.push({
        id: crypto.randomUUID(),
        name: "page_viewed",
        source: "client",
        visitorId,
        sessionId: crypto.randomUUID(),
        path,
        occurredAt: viewedAt,
      });
      if (index < signedUp + before) {
        // The account's server event has no visitor; a later browser event
        // carries both, as a signed-in visitor's do.
        accounts += 1;
        const userId = `user-${accounts}-${suffix}`;
        users.push(userId);
        await db.insert(schema.user).values({
          id: userId,
          name: "Visitor",
          email: `${userId}@example.test`,
        });
        const createdAt = new Date(
          viewedAt.getTime() + (index < signedUp ? 1000 : -60_000),
        );
        rows.push(
          {
            id: crypto.randomUUID(),
            name: "account.created",
            source: "server",
            userId,
            occurredAt: createdAt,
          },
          {
            id: crypto.randomUUID(),
            name: "page_viewed",
            source: "client",
            visitorId,
            userId,
            path: "/app",
            occurredAt: new Date(createdAt.getTime() + 1000),
          },
        );
      }
    }
    await db.insert(schema.analyticsEvents).values(rows);
    return seen;
  }
  async function pageTest(pageId: string, name: string, userId: string) {
    const created = await experiments.create(
      userId,
      experimentCreateSchema.parse({
        name,
        kind: "page",
        pageId,
        goal: {
          type: "events",
          match: "any",
          events: [{ name: "account.created" }],
        },
      }),
    );
    experimentIds.push(created.id);
    return created;
  }

  // The site gets a second language for the test, and its own back after.
  const [settings] = await db
    .select({ languages: schema.siteSettings.languages })
    .from(schema.siteSettings)
    .where(eq(schema.siteSettings.id, "site"));
  if (settings)
    await db
      .update(schema.siteSettings)
      .set({ languages: ["fr"] })
      .where(eq(schema.siteSettings.id, "site"));
  else
    await db
      .insert(schema.siteSettings)
      .values({ id: "site", languages: ["fr"] });

  try {
    const admin = await signUp("admin", "admin");
    const member = await signUp("member", "user");

    // A page with traffic and sign-ups and no test: 140 visitors at its own
    // address, 6 of whom signed up after viewing it and 3 before, which
    // doesn't count. 10 more at its French address, and 5 of the first
    // ones there too, counted once.
    const pricing = await addPage("pricing");
    const first = await views(pricing.path, 140, 6, 3);
    await views(`/fr/${pricing.slug}`, 10);
    await views(`/fr/${pricing.slug}`, 5, 0, 0, first.slice(10, 15));
    // A page with a running test: being tested already.
    const busy = await addPage("busy");
    await views(busy.path, 140);
    const running = await pageTest(busy.id, `Busy ${suffix}`, admin.id);
    await experiments.act(running.id, { action: "start" });
    // A page whose finished test picked Variant B, never applied. B was
    // copied from the page and changed its headline.
    const original = starterPageContent("A headline");
    const sharper = starterPageContent("A sharper headline");
    const shipped = await addPage("shipped", original);
    await views(shipped.path, 120);
    const done = await pageTest(shipped.id, `Shipped ${suffix}`, admin.id);
    const variantB = done.variants.find((variant) => variant.key === "b");
    assert.ok(variantB);
    await db
      .update(schema.experimentVariants)
      .set({ content: sharper, base: original })
      .where(eq(schema.experimentVariants.id, variantB.id));
    await experiments.act(done.id, { action: "start" });
    await experiments.act(done.id, {
      action: "complete",
      winnerVariantId: variantB.id,
    });

    // Admins only.
    assert.equal(
      (await call("GET", "/api/admin/experiments/opportunities")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/experiments/opportunities", member.cookie))
        .status,
      403,
    );
    const denied = await call(
      "POST",
      "/api/agent/tools/get_growth_opportunities",
      member.cookie,
      { input: {} },
    );
    assert.equal(denied.status, 403);

    const reply = await call(
      "GET",
      "/api/admin/experiments/opportunities",
      admin.cookie,
    );
    assert.equal(reply.status, 200, await reply.clone().text());
    const listed = (await reply.json()) as GrowthOpportunities;
    assert.equal(listed.days, 30);
    assert.equal(listed.minVisitors, 100);

    const untested = listed.opportunities.find(
      (item) => item.page.id === pricing.id,
    );
    assert.ok(untested, "the page with traffic and no test is listed");
    assert.equal(untested.id, `untested_page:${pricing.id}`);
    assert.equal(untested.kind, "untested_page");
    assert.equal(untested.page.path, pricing.path);
    assert.equal(untested.visitors, 150);
    assert.equal(untested.conversions, 6);
    assert.equal(untested.rate, 0.04);
    assert.match(
      untested.reason,
      /150 people viewed Pricing .* never been tested\./,
    );
    assert.match(
      untested.prompt,
      new RegExp(`get_page_text \\(path ${pricing.path}\\)`),
    );

    assert.equal(
      listed.opportunities.some((item) => item.page.id === busy.id),
      false,
      "a page with a running test is left out",
    );

    const ship = listed.opportunities.find(
      (item) => item.id === `ship_winner:${done.id}`,
    );
    assert.ok(ship, "the unapplied winner is listed");
    assert.equal(ship.test?.variant?.id, variantB.id);
    assert.equal(ship.visitors, 120);
    assert.match(ship.reason, /picked Variant B as the winner/);
    // Shipping a winner outranks testing a page with a little more traffic.
    assert.ok(
      listed.opportunities.indexOf(ship) <
        listed.opportunities.indexOf(untested),
    );

    // The agent tool calls the same service and returns the same list.
    const tool = await call(
      "POST",
      "/api/agent/tools/get_growth_opportunities",
      admin.cookie,
      { input: {} },
    );
    assert.equal(tool.status, 200, await tool.clone().text());
    const called = (await tool.json()) as {
      ok: boolean;
      result: GrowthOpportunities;
    };
    assert.equal(called.ok, true);
    assert.deepEqual(called.result, listed);

    // Once the winner is on the published page, there's nothing to ship,
    // even after the page is edited somewhere the winner didn't change.
    // The route keeps its list for five minutes, so a fresh service reads
    // it again.
    const intro = sharper.intro as NonNullable<typeof sharper.intro>;
    await db
      .update(schema.pages)
      .set({
        published: {
          title: "shipped",
          description: "",
          content: {
            ...sharper,
            intro: { ...intro, props: { ...intro.props, text: "Edited" } },
          },
        },
      })
      .where(eq(schema.pages.id, shipped.id));
    const cached = (await (
      await call("GET", "/api/admin/experiments/opportunities", admin.cookie)
    ).json()) as GrowthOpportunities;
    assert.deepEqual(cached, listed);
    const after = await createOpportunities(db).list();
    assert.equal(
      after.opportunities.some((item) => item.page.id === shipped.id),
      false,
    );
  } finally {
    if (settings)
      await db
        .update(schema.siteSettings)
        .set({ languages: settings.languages })
        .where(eq(schema.siteSettings.id, "site"));
    else
      await db
        .delete(schema.siteSettings)
        .where(eq(schema.siteSettings.id, "site"));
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
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    await db.delete(schema.pages).where(like(schema.pages.slug, `%${suffix}%`));
    await pool.end();
  }
});
