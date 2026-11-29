import assert from "node:assert/strict";
import test from "node:test";
import {
  type ExperimentSegmentResults,
  experimentCreateSchema,
  type PagePersonalise,
  type SetupChecklist,
  type SiteCountry,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

const desktop =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";

// Country targeting (PRD 61): the header named in Site settings is read on
// the server; assignments record the country, results break down by it, and
// a finished test's variant can be shown to a country. Without the header
// (or with it off) the country is unknown and nothing else changes.
test("country from a trusted header targets results, rules and bandits", {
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
  const slug = `countries-${suffix}`;
  const pageId = `page-${suffix}`;
  const users: string[] = [];
  const experimentIds: string[] = [];
  const [saved] = await db
    .select({
      id: schema.siteSettings.id,
      header: schema.siteSettings.countryHeader,
    })
    .from(schema.siteSettings)
    .where(eq(schema.siteSettings.id, "site"));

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
    options: {
      cookie?: string;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": desktop,
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...options.headers,
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  const visitors: string[] = [];
  /** A new visitor assigned to a test, with these request headers. */
  const assign = async (id: string, headers: Record<string, string> = {}) => {
    const visitor = crypto.randomUUID();
    visitors.push(visitor);
    const response = await call("POST", "/api/experiments/assign", {
      cookie: `exp_vid=${visitor}`,
      headers,
      body: { experimentIds: [id] },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const [row] = await db
      .select()
      .from(schema.experimentAssignments)
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, id),
          eq(schema.experimentAssignments.visitorId, visitor),
        ),
      );
    assert.ok(row, "the visitor is assigned");
    return row;
  };

  try {
    const admin = await account("countries-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const member = await account("countries-member");
    const setHeader = (header: string, headers?: Record<string, string>) =>
      call("PUT", "/api/admin/site/country", {
        cookie: admin.cookie,
        body: { header },
        headers,
      });
    const setup = async () => {
      const response = await call("GET", "/api/admin/setup", {
        cookie: admin.cookie,
      });
      assert.equal(response.status, 200);
      const list = (await response.json()) as SetupChecklist;
      return list.items.find((item) => item.id === "country");
    };

    // The setting is the admin's: signed out is 401, a member 403.
    assert.equal((await call("GET", "/api/admin/site/country")).status, 401);
    assert.equal(
      (
        await call("PUT", "/api/admin/site/country", {
          cookie: member.cookie,
          body: { header: "cf-ipcountry" },
        })
      ).status,
      403,
    );
    assert.equal((await setHeader("cf ipcountry")).status, 400);

    // Off: Setup offers it, with how to turn it on per host.
    const off = await setHeader("");
    assert.equal(off.status, 200, await off.clone().text());
    const offItem = await setup();
    assert.equal(offItem?.status, "optional");
    assert.equal(offItem?.group, "Site");
    assert.match(offItem?.step ?? "", /cf-ipcountry/);
    assert.match(offItem?.step ?? "", /x-vercel-ip-country/);
    assert.match(offItem?.step ?? "", /Railway/);
    assert.equal(offItem?.handbook?.slug, "experiments");

    // A base page and a finished-able page test.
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
      title: "Pricing",
      content: base,
      published: { title: "Pricing", description: "", content: base },
      publishedAt: new Date(),
    });
    const created = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Euro prices",
        kind: "page",
        pageId,
        goal: { type: "signup" },
      }),
    );
    experimentIds.push(created.id);
    const variant = created.variants.find((entry) => entry.key !== "a");
    assert.ok(variant);
    await experiments.setVariantContent(created.id, variant.id, tree("Euros"));
    await experiments.act(created.id, { action: "start" });

    // Header off: a visitor bringing one is still unknown, and assigned
    // exactly as before (variant, device and source recorded).
    const ignored = await assign(created.id, { "cf-ipcountry": "DE" });
    assert.equal(ignored.country, null);
    assert.equal(ignored.device, "desktop");
    assert.equal(ignored.source, "direct");

    // On. The card checks the admin's own request.
    const on = await setHeader("CF-IPCountry", { "cf-ipcountry": "de" });
    assert.equal(on.status, 200, await on.clone().text());
    const country = (await on.json()) as SiteCountry;
    assert.equal(country.header, "cf-ipcountry");
    assert.deepEqual(country.yours, {
      country: "DE",
      present: ["cf-ipcountry"],
    });
    const read = (await (
      await call("GET", "/api/admin/site/country", {
        cookie: admin.cookie,
        headers: { "x-vercel-ip-country": "US" },
      })
    ).json()) as SiteCountry;
    assert.equal(read.yours.country, null, "no cf-ipcountry on this request");
    assert.deepEqual(read.yours.present, ["x-vercel-ip-country"]);
    const onItem = await setup();
    assert.equal(onItem?.status, "done");
    assert.equal(onItem?.detail, "Reading cf-ipcountry");
    assert.equal(onItem?.step, null);

    // Header present: assignments record the country.
    for (let i = 0; i < 6; i++)
      assert.equal(
        (await assign(created.id, { "cf-ipcountry": "DE" })).country,
        "DE",
      );
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await assign(created.id, { "cf-ipcountry": "fr" })).country,
        "FR",
      );
    // Missing, a placeholder or Tor: unknown, still assigned.
    assert.equal((await assign(created.id)).country, null);
    assert.equal(
      (await assign(created.id, { "cf-ipcountry": "XX" })).country,
      null,
    );
    assert.equal(
      (await assign(created.id, { "cf-ipcountry": "T1" })).country,
      null,
    );
    // Another proxy's header isn't trusted.
    assert.equal(
      (await assign(created.id, { "x-vercel-ip-country": "US" })).country,
      null,
    );

    // Results break down by it, largest first, unknown last.
    const segments = await call(
      "GET",
      `/api/admin/experiments/${created.id}/segments?segment=country`,
      { cookie: admin.cookie },
    );
    assert.equal(segments.status, 200, await segments.clone().text());
    const byCountry = (await segments.json()) as ExperimentSegmentResults;
    assert.equal(byCountry.segment, "country");
    assert.deepEqual(
      byCountry.groups.map((group) => [group.value, group.visitors]),
      [
        ["DE", 6],
        ["FR", 3],
        ["unknown", 5],
      ],
    );
    assert.ok(byCountry.groups.every((group) => !group.readable));

    // Show the variant to Germany once the test is finished: Germans get it
    // with no test running; France, no header and bots don't.
    await experiments.act(created.id, {
      action: "complete",
      winnerVariantId: null,
    });
    const rule = {
      experimentId: created.id,
      variantId: variant.id,
      segment: "country",
    };
    assert.equal(
      (
        await call("POST", "/api/admin/page-rules", {
          cookie: admin.cookie,
          body: { ...rule, value: "XX" },
        })
      ).status,
      400,
    );
    const made = await call("POST", "/api/admin/page-rules", {
      cookie: admin.cookie,
      body: { ...rule, value: "DE" },
    });
    assert.equal(made.status, 200, await made.clone().text());
    const personalise = async (headers: Record<string, string> = {}) => {
      const response = await call("POST", "/api/site/personalise", {
        cookie: `exp_vid=${crypto.randomUUID()}`,
        headers,
        body: { slug },
      });
      assert.equal(response.status, 200, await response.clone().text());
      const result = (await response.json()) as PagePersonalise;
      return (
        (result.content?.hero?.props as { text?: string } | undefined)?.text ??
        null
      );
    };
    assert.equal(await personalise({ "cf-ipcountry": "DE" }), "Euros");
    assert.equal(await personalise({ "cf-ipcountry": "de" }), "Euros");
    assert.equal(await personalise({ "cf-ipcountry": "FR" }), null);
    assert.equal(await personalise(), null);
    assert.equal(
      await personalise({
        "cf-ipcountry": "DE",
        "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)",
      }),
      null,
    );
    // Turned off, nobody matches a country rule.
    assert.equal((await setHeader("")).status, 200);
    assert.equal(await personalise({ "cf-ipcountry": "DE" }), null);

    // A bandit can learn per country; its visitors record theirs.
    assert.equal((await setHeader("x-vercel-ip-country")).status, 200);
    const bandit = await call("POST", "/api/admin/experiments", {
      cookie: admin.cookie,
      body: {
        name: "Prices per market",
        kind: "page",
        pageId,
        goal: { type: "signup" },
        allocation: "bandit",
        context: "country",
      },
    });
    assert.equal(bandit.status, 201, await bandit.clone().text());
    const banditTest = (await bandit.json()) as { id: string; context: string };
    experimentIds.push(banditTest.id);
    assert.equal(banditTest.context, "country");
    await experiments.act(banditTest.id, { action: "start" });
    const learner = await assign(banditTest.id, {
      "x-vercel-ip-country": "JP",
    });
    assert.equal(learner.country, "JP");
    const leaders = await experiments.segments(banditTest.id, "country");
    assert.deepEqual(
      leaders.groups.map((group) => group.value),
      ["JP"],
    );

    const audit = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    assert.ok(audit.some((row) => row.action === "site.country_updated"));
  } finally {
    if (saved)
      await db
        .update(schema.siteSettings)
        .set({ countryHeader: saved.header })
        .where(eq(schema.siteSettings.id, "site"));
    else
      await db
        .delete(schema.siteSettings)
        .where(eq(schema.siteSettings.id, "site"));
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
