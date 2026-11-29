import assert from "node:assert/strict";
import test from "node:test";
import {
  experimentCreateSchema,
  type PagePersonalise,
  type PageRuleList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

const phone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const desktop =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";

// Personalisation (PRD 49): a finished page test's variant is shown to one
// audience; everyone else, bots and admins get the page as published.
test("a variant is shown to one audience without a test", {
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
  const slug = `rules-${suffix}`;
  const pageId = `page-${suffix}`;
  const users: string[] = [];
  const visitors: string[] = [];
  const experimentIds: string[] = [];

  async function account(name: string) {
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
  const call = (
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; agent?: string } = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": options.agent ?? desktop,
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  /** What a visitor with this cookie and browser is shown. */
  const personalise = async (
    agent: string,
    visitor?: string,
    referrer?: string | null,
    cookie?: string,
  ) => {
    const response = await call("POST", "/api/site/personalise", {
      agent,
      cookie: cookie ?? (visitor ? `exp_vid=${visitor}` : undefined),
      body: { slug, referrer },
    });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as PagePersonalise;
  };
  const headline = (result: PagePersonalise) =>
    (result.content?.hero?.props as { text?: string } | undefined)?.text ??
    null;

  try {
    const admin = await account("rules-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const tree = (title: string) => ({
      ROOT: {
        type: { resolvedName: "Page" as const },
        isCanvas: true,
        props: {},
        nodes: ["hero"],
      },
      hero: {
        type: { resolvedName: "Heading" as const },
        props: { text: title, level: 1 },
        nodes: [],
        parent: "ROOT",
      },
    });
    const base = tree("Everyone");
    await db.insert(schema.pages).values({
      id: pageId,
      slug,
      title: "Rules",
      content: base,
      published: { title: "Rules", description: "", content: base },
      publishedAt: new Date(),
    });
    const created = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Phones headline",
        kind: "page",
        pageId,
        goal: { type: "signup" },
      }),
    );
    experimentIds.push(created.id);
    const control = created.variants.find((variant) => variant.key === "a");
    const variant = created.variants.find((variant) => variant.key !== "a");
    assert.ok(control && variant);
    await experiments.setVariantContent(created.id, variant.id, tree("Phones"));
    const rule = { experimentId: created.id, variantId: variant.id };

    // Only admins, and only from a finished test.
    assert.equal(
      (await call("GET", `/api/admin/page-rules?pageId=${pageId}`)).status,
      401,
    );
    const member = await account("rules-member");
    assert.equal(
      (
        await call("POST", "/api/admin/page-rules", {
          cookie: member.cookie,
          body: { ...rule, segment: "device", value: "phone" },
        })
      ).status,
      403,
    );
    const early = await call("POST", "/api/admin/page-rules", {
      cookie: admin.cookie,
      body: { ...rule, segment: "device", value: "phone" },
    });
    assert.equal(early.status, 409, await early.clone().text());
    await experiments.act(created.id, { action: "start" });
    await experiments.act(created.id, {
      action: "complete",
      winnerVariantId: null,
    });
    assert.equal(
      (
        await call("POST", "/api/admin/page-rules", {
          cookie: admin.cookie,
          body: { ...rule, segment: "device", value: "unknown" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/page-rules", {
          cookie: admin.cookie,
          body: {
            ...rule,
            variantId: control.id,
            segment: "device",
            value: "phone",
          },
        })
      ).status,
      400,
    );

    // No rule yet: everyone gets the page, and the site says so.
    assert.equal((await personalise(phone)).content, null);
    const before = await (await call("GET", `/api/pages?path=/${slug}`)).json();
    assert.notEqual(before.personalised, true);

    const made = await call("POST", "/api/admin/page-rules", {
      cookie: admin.cookie,
      body: { ...rule, segment: "device", value: "phone" },
    });
    assert.equal(made.status, 200, await made.clone().text());
    const list = (await made.json()) as PageRuleList;
    assert.equal(list.rules.length, 1);
    assert.equal(list.rules[0]?.label, variant.name);
    assert.equal(list.rules[0]?.experimentName, "Phones headline");
    const after = await (await call("GET", `/api/pages?path=/${slug}`)).json();
    assert.equal(after.personalised, true);

    // Phones get the variant on first load; desktops and bots don't.
    const phoneVisitor = crypto.randomUUID();
    visitors.push(phoneVisitor);
    assert.equal(headline(await personalise(phone, phoneVisitor)), "Phones");
    assert.equal(
      (await personalise(desktop, crypto.randomUUID())).content,
      null,
    );
    assert.equal(
      (await personalise("Googlebot/2.1 (+http://www.google.com/bot.html)"))
        .content,
      null,
    );
    // Admins see the page as published, to edit it.
    assert.equal(
      (await personalise(phone, undefined, null, admin.cookie)).content,
      null,
    );

    // Source: a first touch wins over the browser's referrer; a first
    // visit with none uses the referrer it sent.
    const searchRule = await call("POST", "/api/admin/page-rules", {
      cookie: admin.cookie,
      body: { ...rule, segment: "source", value: "search" },
    });
    assert.equal(searchRule.status, 200);
    const fromSearch = crypto.randomUUID();
    visitors.push(fromSearch);
    assert.equal(
      headline(await personalise(desktop, fromSearch, "www.google.com")),
      "Phones",
    );
    const returning = crypto.randomUUID();
    visitors.push(returning);
    await db.insert(schema.firstTouches).values({
      visitorId: returning,
      landingPath: "/",
      referrer: "t.co",
      firstSeenAt: new Date(),
    });
    assert.equal(
      (await personalise(desktop, returning, "www.google.com")).content,
      null,
    );

    // The same audience again replaces the rule rather than adding one.
    await call("POST", "/api/admin/page-rules", {
      cookie: admin.cookie,
      body: { ...rule, segment: "device", value: "phone" },
    });
    const byPage = (await (
      await call("GET", `/api/admin/page-rules?pageId=${pageId}`, {
        cookie: admin.cookie,
      })
    ).json()) as PageRuleList;
    assert.deepEqual(
      byPage.rules.map((entry) => `${entry.segment}:${entry.value}`).sort(),
      ["device:phone", "source:search"],
    );

    // Removing a rule gives the audience the page back on its next load.
    for (const entry of byPage.rules) {
      const removed = await call(
        "DELETE",
        `/api/admin/page-rules/${entry.id}`,
        { cookie: admin.cookie },
      );
      assert.equal(removed.status, 204);
    }
    assert.equal((await personalise(phone, phoneVisitor)).content, null);
    assert.equal(
      (
        await call("DELETE", `/api/admin/page-rules/${byPage.rules[0]?.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      404,
    );

    const audit = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    const actions = audit.map((row) => row.action);
    assert.ok(actions.includes("page_rule.created"));
    assert.ok(actions.includes("page_rule.removed"));
  } finally {
    if (visitors.length)
      await db
        .delete(schema.firstTouches)
        .where(inArray(schema.firstTouches.visitorId, visitors));
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
