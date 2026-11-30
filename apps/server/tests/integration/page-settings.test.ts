import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Page settings and site icons (PRD 80, part B), against a database.
test("a page's own share image and noindex go live with it, and the site keeps its icons", {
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
  const text = async (path: string) => (await call("GET", path)).text();

  try {
    const admin = await signup("icons-admin");
    const member = await signup("icons-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // The site's icons, saved with its other settings.
    const settings = {
      name: "",
      summary: "",
      shareImage: "",
      robots: "",
      googleVerification: "",
    };
    const icons = {
      favicon: "/media/icon/original.png",
      appIcon: "https://cdn.example.com/app.png",
    };
    assert.equal(
      (
        await call("PUT", "/api/admin/site/settings", member.cookie, {
          ...settings,
          ...icons,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/site/settings", admin.cookie, {
          ...settings,
          favicon: "http://insecure.example.com/icon.png",
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", "/api/admin/site/settings", admin.cookie, {
        ...settings,
        ...icons,
      }),
    );
    assert.equal(saved.favicon, icons.favicon);
    assert.equal(saved.appIcon, icons.appIcon);
    // Left out, they stay as they were (an older admin screen saving).
    const kept = await ok(
      await call("PUT", "/api/admin/site/settings", admin.cookie, {
        ...settings,
        name: "Renamed",
      }),
    );
    assert.equal(kept.favicon, icons.favicon);
    assert.equal(kept.appIcon, icons.appIcon);

    // A page's share image and noindex wait for it to be published.
    const slug = `settings-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Settings",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    assert.equal(page.shareImage, "");
    assert.equal(page.noindex, false);
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
          shareImage: "javascript:alert(1)",
        })
      ).status,
      400,
    );
    const image = "/media/share/original.png";
    const edited = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        shareImage: ` ${image} `,
        noindex: true,
      }),
    );
    assert.equal(edited.shareImage, image);
    assert.equal(edited.noindex, true);
    assert.equal(edited.hasUnpublishedChanges, true);
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const live = async () =>
      (
        await ok(
          await call(
            "GET",
            `/api/pages?path=${encodeURIComponent(`/${slug}`)}`,
          ),
        )
      ).page;
    const published = await live();
    assert.equal(published.shareImage, image);
    assert.equal(published.noindex, true);
    // Still a page, but not listed for search engines or assistants.
    const url = `/${slug}<`;
    assert.ok(!(await text("/sitemap.xml")).includes(url));
    assert.ok(!(await text("/llms.txt")).includes(`/${slug})`));

    // Back on, with no image of its own: listed again once published.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        shareImage: "",
        noindex: false,
      }),
    );
    assert.equal((await live()).noindex, true, "the draft waits");
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const listed = await live();
    assert.equal(listed.shareImage, undefined);
    assert.equal(listed.noindex, undefined);
    assert.ok((await text("/sitemap.xml")).includes(url));
    assert.ok((await text("/llms.txt")).includes(`/${slug})`));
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
