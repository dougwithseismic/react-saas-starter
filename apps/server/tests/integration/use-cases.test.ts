/*
 * Use-case and integration pages (PRD 55): installing the site template
 * publishes the two index pages and eight pages, each one public at its
 * address with a demo section and docs links, and listed in the sitemap.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { templateAnswers } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { sampleStoreCleanup } from "./sample-store.js";

const solutionSlugs = [
  "use-cases",
  "use-cases/pricing-page-tests",
  "use-cases/affiliate-launch",
  "use-cases/agent-run-growth",
  "use-cases/self-serve-onboarding",
  "integrations",
  "integrations/stripe",
  "integrations/slack",
  "integrations/mcp-clients",
  "integrations/railway",
];

type Node = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
};

test("the site template publishes use-case and integration pages", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageSlugs: string[] = [];
  // The template adds the sample store to an empty one (PRD 98).
  const removeSamples = await sampleStoreCleanup(db);
  const seed = templateAnswers;
  const before = {
    answers: [] as string[],
    authors: [] as string[],
    topics: [] as string[],
  };

  async function call(method: string, path: string, cookie?: string) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
    });
  }
  async function ok(response: Response) {
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  const slugsIn = async (
    table: typeof schema.answers | typeof schema.authors | typeof schema.topics,
    slugs: string[],
  ) =>
    (
      await db
        .select({ slug: table.slug })
        .from(table)
        .where(inArray(table.slug, slugs))
    ).map((row) => row.slug);

  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `solutions-admin-${suffix}@example.com`,
        name: "Solutions admin",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const admin = (await response.json()).user.id as string;
    users.push(admin);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin));

    before.answers = await slugsIn(
      schema.answers,
      seed.answers.map((a) => a.slug),
    );
    before.authors = await slugsIn(
      schema.authors,
      seed.authors.map((a) => a.slug),
    );
    before.topics = await slugsIn(
      schema.topics,
      seed.topics.map((t) => t.slug),
    );
    const installed = await ok(
      await call("POST", "/api/admin/pages/template", cookie),
    );
    pageSlugs.push(...installed.created);
    for (const slug of solutionSlugs)
      assert.ok(installed.created.includes(slug), `${slug} was installed`);

    // Each page is public, with its demo steps and links to the docs.
    for (const slug of solutionSlugs.filter((slug) => slug.includes("/"))) {
      const body = await ok(await call("GET", `/api/pages?path=/${slug}`));
      const nodes = Object.values(body.page.content) as Node[];
      const blocks = nodes.map((node) => node.type.resolvedName);
      for (const block of [
        "SolutionHero",
        "DemoSteps",
        "FaqList",
        "SolutionCards",
      ])
        assert.ok(blocks.includes(block), `${slug} has ${block}`);
      const demo = nodes.find((node) => node.type.resolvedName === "DemoSteps");
      assert.ok(demo);
      const docs = demo.props.docs as { href: string }[];
      assert.ok(
        docs.length > 0 && docs.every((doc) => doc.href.startsWith("/docs/")),
      );
      assert.equal(
        (demo.props.cta as { href: string }).href,
        "/sign-in?demo=1",
      );
      assert.ok((demo.props.steps as unknown[]).length >= 3);
    }
    for (const slug of ["use-cases", "integrations"])
      await ok(await call("GET", `/api/pages?path=/${slug}`));

    // Crawlers find every one in the sitemap.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    for (const slug of solutionSlugs)
      assert.ok(
        sitemap.includes(`<loc>http://localhost:4300/${slug}</loc>`),
        `${slug} is in the sitemap`,
      );
  } finally {
    if (pageSlugs.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, pageSlugs));
    const added = (all: string[], had: string[]) =>
      all.filter((slug) => !had.includes(slug));
    const answers = added(
      seed.answers.map((a) => a.slug),
      before.answers,
    );
    const authors = added(
      seed.authors.map((a) => a.slug),
      before.authors,
    );
    const topics = added(
      seed.topics.map((t) => t.slug),
      before.topics,
    );
    if (answers.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.slug, answers));
    if (authors.length)
      await db
        .delete(schema.authors)
        .where(inArray(schema.authors.slug, authors));
    if (topics.length)
      await db.delete(schema.topics).where(inArray(schema.topics.slug, topics));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await removeSamples();
    await pool.end();
  }
});
