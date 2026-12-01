import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Password-protected pages (PRD 80, part C), against a database.
test("a protected page holds its content back until the password is given", {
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
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        ...(cookie ? { cookie } : {}),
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
    const admin = await signup("gate-admin");
    const member = await signup("gate-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const slug = `private-${suffix}`;
    const secret = `Secret words ${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Board pack",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    assert.equal(page.passwordProtected, false);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        description: "Numbers for the board",
        content: {
          ROOT: {
            type: { resolvedName: "Page" },
            isCanvas: true,
            props: {},
            nodes: ["hero"],
          },
          hero: {
            type: { resolvedName: "Heading" },
            props: { text: secret, level: 1 },
            nodes: [],
            parent: "ROOT",
          },
        },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const path = `/api/pages?path=${encodeURIComponent(`/${slug}`)}`;
    // An audience's copy of the page, for desktop visitors.
    await db.insert(schema.pageRules).values({
      id: crypto.randomUUID(),
      pageId: page.id,
      segment: "device",
      value: "desktop",
      label: "Desktop",
      content: {
        ROOT: {
          type: { resolvedName: "Page" },
          isCanvas: true,
          props: {},
          nodes: ["hero"],
        },
        hero: {
          type: { resolvedName: "Heading" },
          props: { text: `Audience ${secret}`, level: 1 },
          nodes: [],
          parent: "ROOT",
        },
      },
    });
    const personalise = async (cookie?: string) =>
      (await ok(await call("POST", "/api/site/personalise", cookie, { slug })))
        .content;
    assert.match(JSON.stringify(await personalise()), /Audience/);
    const etag = async (at: string) =>
      (await call("GET", `/og${at}.png`)).headers.get("etag");
    const siteCard = await etag(`/missing-${suffix}`);
    assert.notEqual(await etag(`/${slug}`), siteCard);
    const open = await call("GET", path);
    const openBody = await ok(open);
    assert.match(JSON.stringify(openBody.page), new RegExp(secret));
    assert.equal(openBody.locked, undefined);
    assert.ok((await text("/sitemap.xml")).includes(`/${slug}<`));

    // Only admins set it, the password is checked, and it isn't audited.
    const password = `open-sesame-${suffix}`;
    const setPassword = (cookie: string, value: string | null) =>
      call("PUT", `/api/admin/pages/${page.id}/password`, cookie, {
        password: value,
      });
    assert.equal((await setPassword(member.cookie, password)).status, 403);
    assert.equal((await setPassword(admin.cookie, "abc")).status, 400);
    const unpublishedEdits = (
      await ok(await call("GET", `/api/admin/pages/${page.id}`, admin.cookie))
    ).updatedAt;
    const set = await ok(await setPassword(admin.cookie, password));
    assert.equal(set.passwordProtected, true);
    assert.equal(set.updatedAt, unpublishedEdits, "not an edit to publish");
    assert.equal(set.hasUnpublishedChanges, false);
    const [row] = await db
      .select({ hash: schema.pages.passwordHash })
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.ok(row?.hash && !row.hash.includes(password), "stored hashed");
    const listed = await ok(
      await call("GET", "/api/admin/pages", admin.cookie),
    );
    assert.equal(
      listed.pages.find((entry: { id: string }) => entry.id === page.id)
        ?.passwordProtected,
      true,
    );
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "page.password_changed"),
        ),
      );
    assert.ok(audit, "audited");
    assert.ok(
      !JSON.stringify(audit).includes(password),
      "without the password",
    );

    // A visitor gets the site around a lock, not the page, kept by no one.
    const locked = await call("GET", path);
    const lockedBody = await ok(locked);
    assert.equal(lockedBody.locked, true);
    assert.equal(lockedBody.page.title, "Private page");
    assert.equal(lockedBody.page.noindex, true);
    assert.deepEqual(lockedBody.page.content.ROOT.nodes, []);
    assert.equal(lockedBody.experiments.length, 0);
    const lockedText = JSON.stringify(lockedBody);
    assert.ok(!lockedText.includes(secret), "no content");
    assert.ok(!lockedText.includes("Numbers for the board"), "no description");
    assert.ok(!lockedText.includes(page.id), "no page id");
    assert.equal(locked.headers.get("cache-control"), "private, no-store");
    // Its share card is the site's, and its audiences get nothing.
    assert.equal(await etag(`/${slug}`), siteCard);
    assert.equal(await personalise(), null);
    // Out of the sitemap and the assistant files while it asks.
    assert.ok(!(await text("/sitemap.xml")).includes(`/${slug}<`));
    assert.ok(!(await text("/llms.txt")).includes(`/${slug})`));
    assert.ok(!(await text("/llms-full.txt")).includes(secret));

    // The wrong password, then the right one, which sets a cookie.
    const unlock = (value: string, at = `/${slug}`) =>
      call("POST", "/api/pages/unlock", undefined, {
        path: at,
        password: value,
      });
    const wrong = await unlock("not-it");
    assert.equal(wrong.status, 400);
    assert.match((await wrong.json()).error.message, /isn't right/);
    assert.equal(wrong.headers.get("set-cookie"), null);
    assert.equal((await unlock(password, "/no-such-page")).status, 400);
    const right = await unlock(password);
    assert.equal(right.status, 204, await right.clone().text());
    const setCookie = right.headers.get("set-cookie") ?? "";
    assert.match(setCookie, new RegExp(`^page_pass_${page.id}=`));
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Max-Age=604800/);
    const pass = setCookie.split(";")[0] as string;

    // With the cookie, the page; with a forged one, still the lock.
    const passed = await call("GET", path, pass);
    const passedBody = await ok(passed);
    assert.equal(passedBody.locked, undefined);
    assert.match(JSON.stringify(passedBody.page), new RegExp(secret));
    assert.equal(passed.headers.get("cache-control"), "private, no-store");
    assert.match(JSON.stringify(await personalise(pass)), /Audience/);
    const forged = `${pass.split("=")[0]}=9999999999.forged`;
    assert.equal((await ok(await call("GET", path, forged))).locked, true);

    // Anyone who can open the admin panel reads it without the password.
    const asAdmin = await ok(await call("GET", path, admin.cookie));
    assert.equal(asAdmin.locked, undefined);
    assert.equal(
      (await ok(await call("GET", path, member.cookie))).locked,
      true,
    );

    // A new password signs every visitor out.
    await ok(await setPassword(admin.cookie, `${password}-2`));
    assert.equal((await ok(await call("GET", path, pass))).locked, true);
    assert.equal((await unlock(password)).status, 400);

    // The not-found page can't ask: every missing address would.
    const [notFound] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, "not-found"));
    let notFoundId = notFound?.id;
    if (!notFoundId) {
      notFoundId = crypto.randomUUID();
      await db.insert(schema.pages).values({
        id: notFoundId,
        slug: "not-found",
        title: "Not found",
        content: {},
      });
      pageIds.push(notFoundId);
    }
    const refused = await call(
      "PUT",
      `/api/admin/pages/${notFoundId}/password`,
      admin.cookie,
      { password },
    );
    assert.equal(refused.status, 400);

    // Taken off, the page is open and listed again.
    const removed = await ok(await setPassword(admin.cookie, null));
    assert.equal(removed.passwordProtected, false);
    const reopened = await call("GET", path);
    assert.equal((await ok(reopened)).locked, undefined);
    assert.notEqual(reopened.headers.get("cache-control"), "private, no-store");
    assert.ok((await text("/sitemap.xml")).includes(`/${slug}<`));
    assert.equal((await unlock(password)).status, 400, "nothing to unlock");
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
