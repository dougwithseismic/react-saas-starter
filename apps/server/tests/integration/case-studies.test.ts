import assert from "node:assert/strict";
import test from "node:test";
import {
  type PageContent,
  starterPageContent,
  storiesAwaitingApproval,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("a case study stays unpublished until its client approves it", {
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
    const admin = await signup("story-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const slug = `customers/acme-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Acme",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);

    // A page with a story the client hasn't approved can't go public.
    const content = starterPageContent("Acme");
    const story = (approved?: boolean) => ({
      type: { resolvedName: "CustomerStory" },
      props: {
        client: "Acme",
        ...(approved === undefined ? {} : { approved }),
      },
      nodes: [],
      parent: "ROOT",
    });
    const root = content.ROOT as PageContent[string];
    const withStory = (approved?: boolean) =>
      ({
        ...content,
        ROOT: { ...root, nodes: [...root.nodes, "story"] },
        story: story(approved),
      }) as PageContent;
    assert.equal(storiesAwaitingApproval(withStory()), 1);
    assert.equal(storiesAwaitingApproval(withStory(true)), 0);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: withStory(),
      }),
    );
    const refused = await call(
      "POST",
      `/api/admin/pages/${page.id}/publish`,
      admin.cookie,
    );
    assert.equal(refused.status, 409);
    assert.match(
      (await refused.json()).error.message,
      /approved by its client/,
    );
    assert.equal(
      (await call("GET", `/api/pages?path=/${slug}`)).status,
      404,
      "nothing went public",
    );

    // Turned on: it publishes.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: withStory(true),
      }),
    );
    const published = await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    assert.equal(published.status, "published");
    assert.equal(
      (await ok(await call("GET", `/api/pages?path=/${slug}`))).page.title,
      "Acme",
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
