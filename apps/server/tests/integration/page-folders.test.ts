import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Page folders, many pages at once and duplicates (PRD 80, part G).
test("pages move between folders, change in bulk and duplicate", {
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
        email: `folders-admin-${suffix}@example.com`,
        name: "Folders admin",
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

    const create = async (slug: string, title = slug) => {
      const page = await ok(
        await call("POST", "/api/admin/pages", cookie, { title, slug }),
        201,
      );
      pageIds.push(page.id);
      return page as { id: string; slug: string };
    };
    const publish = (id: string) =>
      call("POST", `/api/admin/pages/${id}/publish`, cookie);
    const slugs = async () => {
      const rows = await db
        .select({ id: schema.pages.id, slug: schema.pages.slug })
        .from(schema.pages)
        .where(inArray(schema.pages.id, pageIds));
      return new Map(rows.map((row) => [row.id, row.slug]));
    };
    const redirectsTo = async (id: string) =>
      (
        await db
          .select({ from: schema.pageRedirects.fromPath })
          .from(schema.pageRedirects)
          .where(eq(schema.pageRedirects.pageId, id))
      )
        .map((row) => row.from)
        .sort();

    const folder = `fold-${suffix}`;
    const a = await create(`${folder}/a`, "Launch");
    const b = await create(`${folder}/b`, "Roadmap");
    const top = await create(`top-${suffix}`);
    await ok(await publish(a.id));
    await ok(await publish(top.id));

    // Into another folder: the published page's old address redirects to
    // it; the draft had no visitors to keep.
    const moved = await ok(
      await call("POST", "/api/admin/pages/move", cookie, {
        moves: [
          { id: a.id, slug: `news-${suffix}/a` },
          { id: b.id, slug: `news-${suffix}/b` },
        ],
      }),
    );
    assert.deepEqual(
      moved.pages.map((page: { slug: string }) => page.slug).sort(),
      [`news-${suffix}/a`, `news-${suffix}/b`],
    );
    assert.deepEqual(await redirectsTo(a.id), [`/${folder}/a`]);
    assert.deepEqual(await redirectsTo(b.id), []);

    // Two pages can trade addresses in one move.
    await ok(
      await call("POST", "/api/admin/pages/move", cookie, {
        moves: [
          { id: a.id, slug: `news-${suffix}/b` },
          { id: b.id, slug: `news-${suffix}/a` },
        ],
      }),
    );
    let now = await slugs();
    assert.equal(now.get(a.id), `news-${suffix}/b`);
    assert.equal(now.get(b.id), `news-${suffix}/a`);
    // a's old address is b's page now, so only the first one redirects.
    assert.deepEqual(await redirectsTo(a.id), [`/${folder}/a`]);

    // All or none: one address taken by another page moves nothing.
    const refused = await call("POST", "/api/admin/pages/move", cookie, {
      moves: [
        { id: a.id, slug: `later-${suffix}/a` },
        { id: b.id, slug: `top-${suffix}` },
      ],
    });
    assert.equal(refused.status, 409);
    now = await slugs();
    assert.equal(now.get(a.id), `news-${suffix}/b`);
    // The same address twice, a page twice, or a bad address are refused.
    for (const moves of [
      [
        { id: a.id, slug: `x-${suffix}` },
        { id: b.id, slug: `x-${suffix}` },
      ],
      [
        { id: a.id, slug: `x-${suffix}` },
        { id: a.id, slug: `y-${suffix}` },
      ],
      [{ id: a.id, slug: "Not An Address" }],
      [{ id: a.id, slug: "a/b/c/d/e" }],
    ]) {
      const response = await call("POST", "/api/admin/pages/move", cookie, {
        moves,
      });
      assert.ok([400, 409].includes(response.status), String(response.status));
    }
    assert.equal(
      (
        await call("POST", "/api/admin/pages/move", cookie, {
          moves: [{ id: "no-such-page", slug: `z-${suffix}` }],
        })
      ).status,
      404,
    );
    // The footer's address stays the footer's.
    const footer = await call("POST", "/api/admin/pages/move", cookie, {
      moves: [{ id: a.id, slug: "site-footer" }],
    });
    assert.equal(footer.status, 400);
    assert.match(
      (await footer.json()).error.message,
      /kept for the header, footer, not-found page and overlays/,
    );

    // Bulk: each page on its own.
    const extra = await create(`extra-${suffix}`);
    const published = await ok(
      await call("POST", "/api/admin/pages/bulk", cookie, {
        ids: [b.id, extra.id],
        action: "publish",
      }),
    );
    assert.deepEqual(published, { done: [b.id, extra.id], failed: [] });
    const [bRow] = await db
      .select({ publishedAt: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.id, b.id));
    assert.ok(bRow?.publishedAt);
    const unpublished = await ok(
      await call("POST", "/api/admin/pages/bulk", cookie, {
        ids: [b.id],
        action: "unpublish",
      }),
    );
    assert.deepEqual(unpublished.done, [b.id]);
    const deleted = await ok(
      await call("POST", "/api/admin/pages/bulk", cookie, {
        ids: [extra.id, "no-such-page"],
        action: "delete",
      }),
    );
    assert.deepEqual(deleted.done, [extra.id]);
    assert.equal(deleted.failed.length, 1);
    assert.equal(deleted.failed[0].id, "no-such-page");
    assert.equal((await slugs()).has(extra.id), false);
    assert.equal(
      (
        await call("POST", "/api/admin/pages/bulk", cookie, {
          ids: [],
          action: "publish",
        })
      ).status,
      400,
    );

    // Duplicate: a new draft beside it, the words copied.
    await ok(
      await call("PATCH", `/api/admin/pages/${a.id}`, cookie, {
        description: "The launch notes.",
        noindex: true,
      }),
    );
    const copy = await ok(
      await call("POST", `/api/admin/pages/${a.id}/duplicate`, cookie),
      201,
    );
    pageIds.push(copy.id);
    assert.equal(copy.slug, `news-${suffix}/b-copy`);
    assert.equal(copy.title, "Launch (copy)");
    assert.equal(copy.status, "draft");
    assert.equal(copy.description, "The launch notes.");
    assert.equal(copy.noindex, true);
    const original = await ok(
      await call("GET", `/api/admin/pages/${a.id}`, cookie),
    );
    assert.deepEqual(copy.content, original.content);
    // Copies of copies take the next free number.
    const second = await ok(
      await call("POST", `/api/admin/pages/${a.id}/duplicate`, cookie),
      201,
    );
    pageIds.push(second.id);
    assert.equal(second.slug, `news-${suffix}/b-copy-2`);
    const third = await ok(
      await call("POST", `/api/admin/pages/${copy.id}/duplicate`, cookie),
      201,
    );
    pageIds.push(third.id);
    assert.equal(third.slug, `news-${suffix}/b-copy-3`);

    // Only admins.
    assert.equal(
      (
        await call("POST", "/api/admin/pages/bulk", undefined, {
          ids: [a.id],
          action: "delete",
        })
      ).status,
      401,
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
