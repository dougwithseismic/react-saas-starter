import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Custom code and redirects (PRD 80), against a database.
test("admins add site code and redirects, and live pages follow them", {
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
  const render = { "X-Render-Request": "1" };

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
  const visit = (path: string) =>
    call("GET", path, undefined, undefined, render);

  try {
    const admin = await signup("code-admin");
    const member = await signup("code-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Only admins change code or redirects.
    assert.equal(
      (
        await call("PUT", "/api/admin/site/code", member.cookie, {
          headCode: "<script></script>",
          bodyEndCode: "",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/site/redirect-rules", member.cookie, {
          from: "/x",
          to: "/y",
        })
      ).status,
      403,
    );

    // Site code, kept out of the audit log.
    const siteHead = `<script>window.siteCode="${suffix}"</script>`;
    const siteBodyEnd = '<div id="chat-widget"></div>';
    const saved = await ok(
      await call("PUT", "/api/admin/site/code", admin.cookie, {
        headCode: siteHead,
        bodyEndCode: siteBodyEnd,
      }),
    );
    assert.equal(saved.headCode, siteHead);
    assert.equal(
      (await ok(await call("GET", "/api/admin/site/code", admin.cookie)))
        .bodyEndCode,
      siteBodyEnd,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/site/code", admin.cookie, {
          headCode: "x".repeat(20_001),
          bodyEndCode: "",
        })
      ).status,
      400,
    );
    const [audited] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "site.code_updated"),
        ),
      );
    assert.deepEqual(audited?.details, {
      headCode: "(changed)",
      bodyEndCode: "(changed)",
    });

    // A page's own head code goes live when it's published.
    const slug = `code-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Code",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    const pageHead = '<meta name="page-code" content="one">';
    const edited = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        headCode: pageHead,
      }),
    );
    assert.equal(edited.headCode, pageHead);
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const live = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(`/${slug}`)}`),
    );
    assert.deepEqual(live.code, { siteHead, siteBodyEnd, pageHead });
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        headCode: "<meta name=draft>",
      }),
    );
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/pages?path=${encodeURIComponent(`/${slug}`)}`,
          ),
        )
      ).code.pageHead,
      pageHead,
      "a draft's code waits for publishing",
    );

    // An exact redirect and a prefix that carries the rest of the path.
    const prefix = await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: `/blog-${suffix}/*`,
        to: `/articles-${suffix}/*`,
      }),
      201,
    );
    assert.equal(prefix.status, 301);
    const promo = await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: `promo-${suffix}/`,
        to: "https://example.com/sale?from=site",
        status: 302,
      }),
      201,
    );
    assert.equal(promo.from, `/promo-${suffix}`);

    const deep = await visit(`/blog-${suffix}/hello?utm_source=mail`);
    assert.equal(deep.status, 301);
    assert.equal(
      deep.headers.get("Location"),
      `/articles-${suffix}/hello?utm_source=mail`,
    );
    assert.equal(deep.headers.get("Cache-Control"), "public, max-age=3600");
    const top = await visit(`/blog-${suffix}/`);
    assert.equal(top.headers.get("Location"), `/articles-${suffix}`);
    // An old site's file address can redirect too.
    await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: `/about-${suffix}.html`,
        to: `/${slug}`,
      }),
      201,
    );
    assert.equal(
      (await visit(`/about-${suffix}.html`)).headers.get("Location"),
      `/${slug}`,
    );
    const temporary = await visit(`/promo-${suffix}?ref=x`);
    assert.equal(temporary.status, 302);
    assert.equal(
      temporary.headers.get("Location"),
      "https://example.com/sale?from=site&ref=x",
    );
    assert.equal(temporary.headers.get("Cache-Control"), "no-cache, max-age=0");
    // The app follows the same redirect for links inside it.
    assert.deepEqual(
      await ok(
        await call(
          "GET",
          `/api/pages/moved?path=${encodeURIComponent(`/blog-${suffix}/a/b`)}`,
        ),
      ),
      { to: `/articles-${suffix}/a/b` },
    );

    // A published page is never redirected away, even under a prefix.
    await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: `/${slug}/*`,
        to: "/elsewhere",
      }),
      201,
    );
    assert.equal((await visit(`/${slug}`)).status, 200);
    assert.equal(
      (await visit(`/${slug}/old`)).headers.get("Location"),
      "/elsewhere",
    );

    // What can't redirect.
    for (const [body, status] of [
      [{ from: "/admin/*", to: "/x" }, 400],
      [{ from: "/api/thing", to: "/x" }, 400],
      [{ from: "/", to: "/x" }, 400],
      [{ from: "/*", to: "/x" }, 400],
      [{ from: `/a-${suffix}`, to: "/b/*" }, 400],
      [{ from: `/a-${suffix}`, to: "http://example.com" }, 400],
      [{ from: `/a-${suffix}`, to: `/a-${suffix}` }, 400],
      [{ from: `/blog-${suffix}/*`, to: "/again" }, 409],
      [{ from: `/${slug}`, to: "/x" }, 409],
    ] as const) {
      const response = await call(
        "POST",
        "/api/admin/site/redirect-rules",
        admin.cookie,
        body,
      );
      assert.equal(response.status, status, JSON.stringify(body));
    }

    // Hits are counted, and saved by the time the list is read.
    const listed = await ok(
      await call("GET", "/api/admin/site/redirect-rules", admin.cookie),
    );
    const counted = listed.redirects.find(
      (item: { id: string }) => item.id === prefix.id,
    );
    assert.equal(counted.hits, 3);
    assert.ok(counted.lastHitAt);

    // Changing a redirect keeps its hits; deleting it stops it.
    const changed = await ok(
      await call(
        "PUT",
        `/api/admin/site/redirect-rules/${prefix.id}`,
        admin.cookie,
        { from: `/blog-${suffix}/*`, to: "/articles", status: 302 },
      ),
    );
    assert.equal(changed.hits, 3);
    assert.equal(
      (await visit(`/blog-${suffix}/x`)).headers.get("Location"),
      "/articles",
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/site/redirect-rules/${prefix.id}`,
        admin.cookie,
      ),
      204,
    );
    assert.equal((await visit(`/blog-${suffix}/x`)).status, 200);

    // A CSV: good lines go in, the rest come back with why.
    const csv = [
      "from,to,status",
      `/old-a-${suffix},/new-a`,
      "/admin/users,/somewhere",
      `"/old-b-${suffix}","https://example.com/b,c",302`,
      `/old-a-${suffix},/newer-a`,
      `/${slug},/taken`,
      `/old-c-${suffix},/new-c,307`,
      "",
    ].join("\n");
    const imported = await ok(
      await call(
        "POST",
        "/api/admin/site/redirect-rules/import",
        admin.cookie,
        { csv },
      ),
    );
    assert.equal(imported.added, 2);
    assert.equal(imported.updated, 0);
    assert.deepEqual(
      imported.refused.map((line: { line: number }) => line.line),
      [3, 6, 7],
    );
    assert.equal(
      (await visit(`/old-a-${suffix}`)).headers.get("Location"),
      "/newer-a",
    );
    assert.equal(
      (await visit(`/old-b-${suffix}`)).headers.get("Location"),
      "https://example.com/b,c",
    );
    const again = await ok(
      await call(
        "POST",
        "/api/admin/site/redirect-rules/import",
        admin.cookie,
        { csv: `/old-b-${suffix},/b-here` },
      ),
    );
    assert.deepEqual(again, { added: 0, updated: 1, refused: [] });

    // Several at once.
    const mine = (
      await ok(
        await call("GET", "/api/admin/site/redirect-rules", admin.cookie),
      )
    ).redirects.filter((item: { from: string }) => item.from.includes(suffix));
    assert.equal(
      (
        await ok(
          await call(
            "POST",
            "/api/admin/site/redirect-rules/delete",
            admin.cookie,
            { ids: mine.map((item: { id: string }) => item.id) },
          ),
        )
      ).deleted,
      mine.length,
    );
  } finally {
    await db
      .delete(schema.siteRedirects)
      .where(like(schema.siteRedirects.fromPath, `%${suffix}%`));
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
