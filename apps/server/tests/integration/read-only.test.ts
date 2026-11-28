import assert from "node:assert/strict";
import test from "node:test";
import { readOnlyMessage } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("viewers see the admin panel but can't change anything", {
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
  async function status(response: Response, expected: number) {
    assert.equal(response.status, expected, await response.clone().text());
    return response.status === 204 ? null : response.json();
  }

  try {
    const admin = await signup("admin");
    const viewer = await signup("viewer");
    const member = await signup("member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));

    // An admin can make someone a viewer.
    const promoted = await status(
      await call("PATCH", `/api/admin/users/${viewer.id}`, admin.cookie, {
        role: "viewer",
      }),
      200,
    );
    assert.equal(promoted.role, "viewer");

    // The sign-in page's demo login: only when configured, and only for a
    // viewer, so pointing it at an admin shows nothing.
    const demoPassword = "demo-password-for-tests";
    const demoFor = async (email?: string) => {
      const demoApp = createApp(db, auth, {
        ...env,
        DEMO_EMAIL: email,
        DEMO_PASSWORD: email ? demoPassword : undefined,
      });
      const response = await demoApp.request("/api/demo-account");
      return (await status(response, 200)).account;
    };
    assert.equal(await demoFor(), null);
    assert.deepEqual(await demoFor(`VIEWER-${suffix}@example.com`), {
      email: `VIEWER-${suffix}@example.com`,
      password: demoPassword,
    });
    assert.equal(await demoFor(`admin-${suffix}@example.com`), null);

    // Viewers read every admin report.
    for (const path of [
      "/api/admin/overview",
      "/api/admin/users",
      `/api/admin/users/${member.id}`,
      "/api/admin/organisations",
      "/api/admin/subscriptions",
      "/api/admin/pages",
      "/api/admin/experiments",
      "/api/admin/affiliates",
      "/api/admin/agent-tools",
      "/api/admin/handbook",
    ])
      await status(await call("GET", path, viewer.cookie), 200);

    // They can't change admin data...
    const refused = await status(
      await call("PATCH", `/api/admin/users/${member.id}`, viewer.cookie, {
        role: "admin",
      }),
      403,
    );
    assert.equal(refused.error.message, readOnlyMessage);
    await status(
      await call("POST", "/api/admin/pages", viewer.cookie, {
        slug: `viewer-${suffix}`,
        title: "Viewer page",
      }),
      403,
    );
    const [memberRow] = await db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.id, member.id));
    assert.equal(memberRow?.role, "user");

    // ...or their own account, through Better Auth's routes.
    const rename = await status(
      await call("POST", "/api/auth/update-user", viewer.cookie, {
        name: "Renamed",
      }),
      403,
    );
    assert.equal(rename.code, "READ_ONLY");
    assert.equal(rename.message, readOnlyMessage);
    for (const [path, body] of [
      ["/api/auth/change-password", { currentPassword: "x", newPassword: "y" }],
      ["/api/auth/delete-user", {}],
      ["/api/auth/organization/create", { name: "Org", slug: `o-${suffix}` }],
    ] as const)
      await status(await call("POST", path, viewer.cookie, body), 403);
    const [viewerRow] = await db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, viewer.id));
    assert.equal(viewerRow?.name, "viewer");

    // Agent tools list the admin read tools, and no tool that writes.
    const { tools } = await status(
      await call("GET", "/api/agent/tools", viewer.cookie),
      200,
    );
    const names = tools.map((tool: { name: string }) => tool.name);
    assert.ok(names.includes("get_admin_overview"));
    assert.ok(
      tools.every(
        (tool: { annotations: { readOnlyHint: boolean } }) =>
          tool.annotations.readOnlyHint,
      ),
    );

    // Members and admins are unaffected, and a viewer can still sign out.
    await status(
      await call("POST", "/api/auth/update-user", member.cookie, {
        name: "Member renamed",
      }),
      200,
    );
    await status(await call("POST", "/api/auth/sign-out", viewer.cookie), 200);
  } finally {
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
