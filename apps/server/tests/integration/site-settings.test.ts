import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("admins set the site's settings and renamed pages keep their old addresses", {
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
  const before = await db.select().from(schema.siteSettings);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }

  try {
    const admin = await signup("site-admin");
    const member = await signup("site-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    for (const path of [
      "/api/admin/site/settings",
      "/api/admin/site/redirects",
    ]) {
      assert.equal((await call("GET", path)).status, 401, path);
      assert.equal((await call("GET", path, member.cookie)).status, 403, path);
    }

    // Settings: saved, then on public pages and robots.txt at once.
    const slug = `about-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "About",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/site/settings", admin.cookie, {
          name: "Acme",
          summary: "",
          shareImage: "http://insecure.example.com/a.png",
          robots: "",
          googleVerification: "",
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", "/api/admin/site/settings", admin.cookie, {
        name: "Acme",
        summary: "Tools for teams.",
        shareImage: "/share.png",
        robots: `User-agent: Bot${suffix}\nDisallow: /`,
        googleVerification:
          '<meta name="google-site-verification" content="tok-123" />',
      }),
    );
    assert.equal(saved.googleVerification, "tok-123");
    assert.ok(saved.updatedAt);
    assert.ok(saved.defaults.name);
    const site = await ok(await call("GET", `/api/pages?path=/${slug}`));
    // Where the support bubble shows (PRD 140) rides along: its own test.
    const { support, ...head } = site.site;
    assert.deepEqual(head, {
      name: "Acme",
      shareImage: "/share.png",
      googleVerification: "tok-123",
    });
    assert.equal(typeof support.siteChat, "boolean");
    const robots = await (await call("GET", "/robots.txt")).text();
    assert.match(robots, new RegExp(`^User-agent: Bot${suffix}$`, "m"));
    assert.match(
      await (await call("GET", "/llms.txt")).text(),
      /^# Acme\n\n> Tools for teams\./,
    );

    // Renaming a published page twice: both old addresses reach it.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        slug: `${slug}-us`,
      }),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        slug: `${slug}-team`,
      }),
    );
    const listed = await ok(
      await call("GET", "/api/admin/site/redirects", admin.cookie),
    );
    const mine = listed.filter((item: { to: string }) =>
      item.to.startsWith(`/${slug}`),
    );
    assert.deepEqual(
      mine
        .map((item: { from: string; to: string }) => [item.from, item.to])
        .sort(),
      [
        [`/${slug}`, `/${slug}-team`],
        [`/${slug}-us`, `/${slug}-team`],
      ],
    );
    const render = { "X-Render-Request": "1" };
    const moved = await call(
      "GET",
      `/${slug}?ref=mail`,
      undefined,
      undefined,
      render,
    );
    assert.equal(moved.status, 301);
    assert.equal(moved.headers.get("Location"), `/${slug}-team?ref=mail`);
    // The app asks the same question for links followed in the browser.
    assert.deepEqual(
      await ok(
        await call(
          "GET",
          `/api/pages/moved?path=${encodeURIComponent(`/${slug}/`)}`,
        ),
      ),
      { to: `/${slug}-team` },
    );
    assert.deepEqual(
      await ok(await call("GET", "/api/pages/moved?path=%2Fnowhere-at-all")),
      { to: null },
    );

    // A new page at an old address takes it over.
    const taker = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "About us",
        slug: `${slug}-us`,
      }),
      201,
    );
    pageIds.push(taker.id);
    const after = await ok(
      await call("GET", "/api/admin/site/redirects", admin.cookie),
    );
    assert.ok(
      !after.some((item: { from: string }) => item.from === `/${slug}-us`),
    );

    // Removing a redirect; a draft's rename records none.
    await ok(
      await call(
        "DELETE",
        `/api/admin/site/redirects?from=${encodeURIComponent(`/${slug}`)}`,
        admin.cookie,
      ),
      204,
    );
    assert.equal(
      (await call("GET", `/${slug}`, undefined, undefined, render)).status,
      200,
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${taker.id}`, admin.cookie, {
        slug: `${slug}-draft`,
      }),
    );
    const last = await ok(
      await call("GET", "/api/admin/site/redirects", admin.cookie),
    );
    assert.ok(
      !last.some((item: { to: string }) => item.to === `/${slug}-draft`),
    );
  } finally {
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
