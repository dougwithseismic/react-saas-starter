import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// /login and /signup move on to sign-in and sign-up, unless a page published
// there before they were reserved still holds the address (`reservedPaths`).
test("a page published at /signup keeps its address; /login still moves on", {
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
  const visit = (app: ReturnType<typeof createApp>, path: string) =>
    app.request(path, {
      redirect: "manual",
      headers: { "X-Render-Request": "1" },
    });
  const pageId = `page-signup-${crypto.randomUUID()}`;
  const tree = {
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: [],
    },
  };
  try {
    // No page there: the guessed address moves on, with the query kept.
    const before = createApp(db, createAuth(db, env, analytics), env);
    const moved = await visit(before, "/signup?ref=x");
    assert.equal(moved.status, 301);
    assert.equal(moved.headers.get("Location"), "/sign-up?ref=x");

    // A draft made there first doesn't hold it: visitors can't see it.
    await db.insert(schema.pages).values({
      id: pageId,
      slug: "signup",
      title: "Our old sign-up page",
      content: tree,
    });
    const drafted = createApp(db, createAuth(db, env, analytics), env);
    assert.equal((await visit(drafted, "/signup")).status, 301);

    // Published, it keeps answering there, ahead of the alias.
    await db
      .update(schema.pages)
      .set({
        published: {
          title: "Our old sign-up page",
          description: "",
          content: tree,
        },
        publishedAt: new Date(),
      })
      .where(eq(schema.pages.id, pageId));
    const kept = createApp(db, createAuth(db, env, analytics), env);
    const signup = await visit(kept, "/signup");
    assert.notEqual(signup.status, 301);
    assert.equal(signup.headers.get("Location"), null);
    // /login holds no page, so it still moves on.
    const login = await visit(kept, "/login?redirect=%2Fdashboard");
    assert.equal(login.status, 301);
    assert.equal(
      login.headers.get("Location"),
      "/sign-in?redirect=%2Fdashboard",
    );
  } finally {
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await pool.end();
  }
});
