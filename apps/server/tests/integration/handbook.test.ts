import assert from "node:assert/strict";
import test from "node:test";
import { handbookListSchema, handbookPageSchema } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Reads the real `docs/handbook`, so a page that stops parsing fails here.
test("admins read the handbook; everyone else is refused", {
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
  const call = (path: string, cookie?: string) =>
    app.request(path, {
      headers: { origin: env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
    });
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

  try {
    const admin = await signup("handbook-admin");
    const member = await signup("handbook-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));

    for (const path of [
      "/api/admin/handbook",
      "/api/admin/handbook.md",
      "/api/admin/handbook/search?q=billing",
      "/api/admin/handbook/start-here",
      "/api/admin/handbook/reference",
    ]) {
      assert.equal((await call(path)).status, 401, path);
      assert.equal((await call(path, member.cookie)).status, 403, path);
    }

    const list = handbookListSchema.parse(
      await (await call("/api/admin/handbook", admin.cookie)).json(),
    );
    const slugs = list.pages.map((page) => page.slug);
    assert.equal(slugs[0], "start-here");
    for (const slug of ["billing", "experiments", "testing", "reference"])
      assert.ok(slugs.includes(slug), `the handbook has ${slug}`);
    assert.deepEqual(
      list.pages.map((page) => page.order),
      [...list.pages.map((page) => page.order)].sort((a, b) => a - b),
    );
    for (const page of list.pages) {
      assert.ok(page.summary, `${page.slug} has a summary`);
      assert.equal(page.generated, page.source === null);
    }

    const billing = handbookPageSchema.parse(
      await (await call("/api/admin/handbook/billing", admin.cookie)).json(),
    );
    assert.equal(billing.source, "docs/handbook/20-billing.md");
    assert.ok(!billing.markdown.startsWith("---"), "frontmatter is removed");
    assert.ok(billing.headings.some((heading) => heading.id === "rules"));

    // The reference is built from the code: this module's own routes and
    // a required variable show up, and no variable's value does.
    const reference = handbookPageSchema.parse(
      await (await call("/api/admin/handbook/reference", admin.cookie)).json(),
    );
    assert.ok(reference.generated);
    assert.match(reference.markdown, /`\/api\/admin\/handbook\/\{slug\}`/);
    assert.match(reference.markdown, /`BETTER_AUTH_SECRET` \| required/);
    assert.ok(!reference.markdown.includes(env.BETTER_AUTH_SECRET));
    assert.match(reference.markdown, /`SplitTest`/);

    const search = await (
      await call("/api/admin/handbook/search?q=webhook", admin.cookie)
    ).json();
    assert.ok(search.results.length > 0);
    assert.ok(
      search.results.some(
        (result: { slug: string }) => result.slug === "billing",
      ),
    );
    assert.equal(
      (await call("/api/admin/handbook/search?q=a", admin.cookie)).status,
      400,
    );

    const all = await call("/api/admin/handbook.md", admin.cookie);
    assert.equal(all.status, 200);
    assert.match(all.headers.get("content-type") ?? "", /text\/markdown/);
    const text = await all.text();
    for (const slug of slugs)
      assert.ok(text.includes(`<!-- handbook: ${slug} -->`));

    assert.equal(
      (await call("/api/admin/handbook/no-such-page", admin.cookie)).status,
      404,
    );
    assert.equal(
      (await call("/api/admin/handbook/Not_A_Slug", admin.cookie)).status,
      400,
    );
  } finally {
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
