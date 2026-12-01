import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Site search (PRD 80, part F), against a database.
test("site search finds published pages, and leaves out the ones it should", {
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
  const pageIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }

  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `search-admin-${suffix}@example.com`,
        name: "Search admin",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { user } = await response.json();
    users.push(user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, user.id));

    // A word only this page has, in its content.
    const word = `zq${suffix}`;
    const slug = `search-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Shipping guide",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    assert.equal(page.inSiteSearch, true, "searched by default");
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        description: "How orders reach you",
        content: {
          ROOT: {
            type: { resolvedName: "Page" },
            isCanvas: true,
            props: {},
            nodes: ["text"],
          },
          text: {
            type: { resolvedName: "Heading" },
            props: { text: `Every parcel carries a ${word} label.`, level: 2 },
            nodes: [],
            parent: "ROOT",
          },
        },
      }),
    );
    const find = async (query: string) => {
      const answer = await call(
        "GET",
        `/api/site/search?q=${encodeURIComponent(query)}`,
      );
      const body = await ok(answer);
      return {
        cache: answer.headers.get("cache-control"),
        paths: body.results.map((result: { path: string }) => result.path),
        results: body.results,
      };
    };
    assert.deepEqual((await find(word)).paths, [], "drafts aren't found");

    const publish = async () =>
      ok(await call("POST", `/api/admin/pages/${page.id}/publish`, cookie));
    await publish();
    const found = await find(word);
    assert.deepEqual(found.paths, [`/${slug}`]);
    assert.equal(found.cache, "no-store");
    const [hit] = found.results;
    assert.equal(hit.kind, "pages");
    assert.equal(
      hit.title.map((segment: { text: string }) => segment.text).join(""),
      "Shipping guide",
    );
    assert.deepEqual(
      hit.snippet
        .filter((segment: { match?: true }) => segment.match)
        .map((segment: { text: string }) => segment.text),
      [word],
    );
    // Every word must match.
    assert.deepEqual((await find(`${word} giraffe`)).paths, []);
    assert.deepEqual((await find(`shipping ${word}`)).paths, [`/${slug}`]);

    // Left out of site search: still found until published.
    const off = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        inSiteSearch: false,
      }),
    );
    assert.equal(off.inSiteSearch, false);
    assert.deepEqual((await find(word)).paths, [`/${slug}`]);
    await publish();
    assert.deepEqual((await find(word)).paths, []);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        inSiteSearch: true,
      }),
    );
    await publish();
    assert.deepEqual((await find(word)).paths, [`/${slug}`]);

    // A password keeps it out at once, with no publish.
    await ok(
      await call("PUT", `/api/admin/pages/${page.id}/password`, cookie, {
        password: `open-sesame-${suffix}`,
      }),
    );
    assert.deepEqual((await find(word)).paths, []);
    assert.deepEqual((await find("shipping guide")).paths, []);

    // Empty and odd queries.
    assert.deepEqual((await find("")).paths, []);
    assert.deepEqual((await find("  !? ")).paths, []);
    assert.equal(
      (await call("GET", `/api/site/search?q=${"a".repeat(101)}`)).status,
      400,
    );
    assert.equal(
      (await call("GET", "/api/site/search?q=x&limit=0")).status,
      400,
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
