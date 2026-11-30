import assert from "node:assert/strict";
import test from "node:test";
import { siteFileLimits } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Response headers and fixed-path files (PRD 80, part E), against a database.
test("admins add response headers and files at fixed addresses, and the site serves them", {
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
  const before = await db.select().from(schema.siteSettings);
  const filesBefore = await db.select().from(schema.siteFiles);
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
  const visit = (path: string, headers: Record<string, string> = {}) =>
    call("GET", path, undefined, undefined, { ...render, ...headers });

  try {
    // Other tests' files would count toward the limit.
    await db.delete(schema.siteFiles);
    const admin = await signup("files-admin");
    const member = await signup("files-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const section = `/sec-${suffix}`;

    // Only admins, and only headers the site doesn't set itself.
    assert.equal(
      (
        await call("PUT", "/api/admin/site/headers", member.cookie, {
          headers: [],
        })
      ).status,
      403,
    );
    for (const [header, why] of [
      [{ path: "/*", name: "Set-Cookie", value: "a=b" }, "sets Set-Cookie"],
      [{ path: "/*", name: "Cache-Control", value: "no-store" }, "itself"],
      [
        { path: "/*", name: "X-Bad", value: "one\r\nSet-Cookie: a=b" },
        "one line",
      ],
      [{ path: "/*", name: "Bad Name", value: "x" }, "letters, digits"],
      [{ path: "/admin/*", name: "X-Test", value: "x" }, "belongs to the app"],
      [{ path: "/api/*", name: "X-Test", value: "x" }, "belongs to the app"],
      [{ path: "/blog/*/x", name: "X-Test", value: "x" }, "can only end"],
    ] as const) {
      const refused = await call(
        "PUT",
        "/api/admin/site/headers",
        admin.cookie,
        { headers: [header] },
      );
      assert.equal(refused.status, 400, `${header.name}: ${header.value}`);
      assert.match((await refused.json()).error.message, new RegExp(why));
    }
    assert.equal(
      (
        await call("PUT", "/api/admin/site/headers", admin.cookie, {
          headers: [
            { path: "/*", name: "X-Test", value: "a" },
            { path: "/", name: "X-Other", value: "b" },
            { path: "/*/", name: "x-test", value: "c" },
          ],
        })
      ).status,
      400,
      "the same header twice for one address",
    );

    const saved = await ok(
      await call("PUT", "/api/admin/site/headers", admin.cookie, {
        headers: [
          { path: "/*", name: "X-Site", value: "everywhere" },
          {
            path: "/*",
            name: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { path: `${section}/*`, name: "X-Site", value: "section" },
          { path: ` ${section}/exact/ `, name: "X-Site", value: "exact" },
          {
            path: "/*",
            name: "Content-Security-Policy",
            value: "frame-ancestors 'self'",
          },
        ],
      }),
    );
    assert.equal(saved.headers.length, 5);
    assert.equal(saved.headers[3].path, `${section}/exact`, "kept clean");
    assert.deepEqual(
      (await ok(await call("GET", "/api/admin/site/headers", admin.cookie)))
        .headers,
      saved.headers,
    );

    // The site's own files carry them, replacing a default.
    const robots = await call("GET", "/robots.txt");
    assert.equal(robots.status, 200);
    assert.equal(robots.headers.get("X-Site"), "everywhere");
    assert.equal(
      robots.headers.get("Referrer-Policy"),
      "strict-origin-when-cross-origin",
    );
    // Defaults a rule doesn't name stay.
    assert.equal(robots.headers.get("X-Frame-Options"), "SAMEORIGIN");
    // The most specific rule wins, on redirects too.
    await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: `${section}/*`,
        to: "/pricing",
      }),
      201,
    );
    const inSection = await visit(`${section}/anything`);
    assert.equal(inSection.status, 301);
    assert.equal(inSection.headers.get("X-Site"), "section");
    assert.equal(
      (await visit(`${section}/exact/`)).headers.get("X-Site"),
      "exact",
    );
    // The API and the app's own screens are left alone.
    const api = await call("GET", "/api/site/consent");
    assert.equal(api.headers.get("X-Site"), null);
    assert.equal(api.headers.get("Referrer-Policy"), "no-referrer");

    // Files: only admins, never over the site's own, only where they're read.
    const security = "Contact: mailto:security@example.com\n";
    assert.equal(
      (
        await call("PUT", "/api/admin/site/files", member.cookie, {
          path: "/.well-known/security.txt",
          content: security,
        })
      ).status,
      403,
    );
    for (const [path, content] of [
      ["/robots.txt", "User-agent: *"],
      ["/sitemap.xml", "<urlset/>"],
      [`/files-${suffix}/ads.txt`, "x"],
      [`/ads-${suffix}`, "x"],
      [`/ads-${suffix}.php`, "x"],
      ["/.well-known/../ads.txt", "x"],
      [`/app-${suffix}.json`, "{not json"],
      [`/ads-${suffix}.txt`, ""],
      [`/big-${suffix}.txt`, "x".repeat(siteFileLimits.content + 1)],
    ] as const)
      assert.equal(
        (
          await call("PUT", "/api/admin/site/files", admin.cookie, {
            path,
            content,
          })
        ).status,
        400,
        path,
      );

    const file = await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        path: ".well-known/security.txt",
        content: security,
      }),
    );
    assert.equal(file.path, "/.well-known/security.txt");
    assert.equal(file.contentType, "text/plain; charset=utf-8");
    assert.equal(file.size, security.length);
    const served = await visit("/.well-known/security.txt");
    assert.equal(served.status, 200);
    assert.equal(await served.text(), security);
    assert.equal(
      served.headers.get("Content-Type"),
      "text/plain; charset=utf-8",
    );
    assert.equal(served.headers.get("X-Render"), "on");
    assert.equal(served.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(served.headers.get("X-Site"), "everywhere");
    assert.match(
      served.headers.get("Content-Security-Policy") ?? "",
      /sandbox/,
    );
    const etag = served.headers.get("ETag");
    assert.ok(etag);
    assert.equal(
      (await visit("/.well-known/security.txt", { "If-None-Match": etag }))
        .status,
      304,
    );

    // A file wins over a redirect from the same address.
    const ads = `/ads-${suffix}.txt`;
    await ok(
      await call("POST", "/api/admin/site/redirect-rules", admin.cookie, {
        from: ads,
        to: "/pricing",
      }),
      201,
    );
    assert.equal((await visit(ads)).status, 301);
    await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        path: ads,
        content: "google.com, pub-1, DIRECT\n",
      }),
    );
    const adsServed = await visit(ads);
    assert.equal(adsServed.status, 200);
    assert.equal(await adsServed.text(), "google.com, pub-1, DIRECT\n");

    // JSON without an extension (app links) is sent as JSON.
    const appLinks = `/.well-known/apple-app-site-association-${suffix}`;
    await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        path: appLinks,
        content: '{"applinks":{"details":[]}}',
      }),
    );
    assert.equal(
      (await visit(appLinks)).headers.get("Content-Type"),
      "application/json; charset=utf-8",
    );

    // An HTML file is read, never run: sandboxed, with the rule's policy too.
    const verify = `/google${suffix}.html`;
    await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        path: verify,
        content: `google-site-verification: google${suffix}.html`,
      }),
    );
    const html = await visit(verify);
    assert.equal(html.headers.get("Content-Type"), "text/html; charset=utf-8");
    assert.match(html.headers.get("Content-Security-Policy") ?? "", /sandbox/);
    assert.match(
      html.headers.get("Content-Security-Policy") ?? "",
      /frame-ancestors/,
    );

    // Moving a file frees its old address; it can't land on another file.
    const moved = `/ads-moved-${suffix}.txt`;
    assert.equal(
      (
        await call("PUT", "/api/admin/site/files", admin.cookie, {
          path: verify,
          content: "x",
          previousPath: ads,
        })
      ).status,
      409,
    );
    await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        path: moved,
        content: "google.com, pub-2, DIRECT\n",
        previousPath: ads,
      }),
    );
    assert.equal((await visit(ads)).status, 301, "the redirect shows again");
    assert.equal(
      await (await visit(moved)).text(),
      "google.com, pub-2, DIRECT\n",
    );
    const one = await ok(
      await call(
        "GET",
        `/api/admin/site/files/one?path=${encodeURIComponent(moved)}`,
        admin.cookie,
      ),
    );
    assert.equal(one.content, "google.com, pub-2, DIRECT\n");
    const listed = await ok(
      await call("GET", "/api/admin/site/files", admin.cookie),
    );
    assert.deepEqual(
      listed.files.map((entry: { path: string }) => entry.path).sort(),
      [appLinks, "/.well-known/security.txt", moved, verify].sort(),
    );

    // Deleting one: the address answers 404 again.
    await ok(
      await call(
        "DELETE",
        `/api/admin/site/files?path=${encodeURIComponent(moved)}`,
        admin.cookie,
      ),
      204,
    );
    const gone = await visit(moved);
    assert.equal(gone.status, 404);
    assert.equal(gone.headers.get("X-Render"), "on");

    // Up to the limit, then refused until one goes.
    await db.insert(schema.siteFiles).values(
      Array.from(
        { length: siteFileLimits.files - listed.files.length + 1 },
        (_, index) => ({
          path: `/fill-${index}-${suffix}.txt`,
          content: "x",
        }),
      ),
    );
    const full = await call("PUT", "/api/admin/site/files", admin.cookie, {
      path: `/one-more-${suffix}.txt`,
      content: "x",
    });
    assert.equal(full.status, 409);
    // Editing a file that's there still works; adding over it doesn't.
    const edit = {
      path: "/.well-known/security.txt",
      content: `${security}Expires: 2027-12-31T23:59:59Z\n`,
    };
    assert.equal(
      (await call("PUT", "/api/admin/site/files", admin.cookie, edit)).status,
      409,
    );
    await ok(
      await call("PUT", "/api/admin/site/files", admin.cookie, {
        ...edit,
        previousPath: edit.path,
      }),
    );

    // Recorded in the audit log.
    const entries = await db
      .select({
        action: schema.auditLog.action,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "site.headers_updated",
            "site.file_saved",
            "site.file_deleted",
          ]),
        ),
      );
    const actions = new Set(entries.map((entry) => entry.action));
    assert.deepEqual([...actions].sort(), [
      "site.file_deleted",
      "site.file_saved",
      "site.headers_updated",
    ]);
    // A delete says which file went.
    assert.ok(
      entries.some(
        (entry) =>
          entry.action === "site.file_deleted" &&
          typeof (entry.details as { path?: unknown }).path === "string",
      ),
    );
  } finally {
    await db.delete(schema.siteFiles);
    if (filesBefore.length)
      await db.insert(schema.siteFiles).values(filesBefore);
    await db
      .delete(schema.siteRedirects)
      .where(like(schema.siteRedirects.fromPath, `%${suffix}%`));
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
