import assert from "node:assert/strict";
import test from "node:test";
import { formTemplate, readOnlyMessage } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createForms } from "../../src/modules/forms/service.js";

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
  const formIds: string[] = [];
  const readers = { viewer: crypto.randomUUID(), member: crypto.randomUUID() };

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
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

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

    // Feature pages' Try it signs any visitor into the demo login (PRD
    // 106), and everyone signed in to it sees its sessions: they keep no
    // IP or device. Anyone else's keep theirs. Sessions from before that,
    // and browsers whose free reads were counted against the demo then,
    // are cleared at its next sign-in.
    const before = { ipAddress: "198.51.100.7", userAgent: "Old browser" };
    await db
      .update(schema.session)
      .set(before)
      .where(inArray(schema.session.userId, [viewer.id, member.id]));
    await db.insert(schema.paywallReaders).values([
      { id: readers.viewer, userId: viewer.id },
      { id: readers.member, userId: member.id },
    ]);
    await db.insert(schema.paywallReads).values(
      [viewer.id, member.id].map((id) => ({
        subject: `u:${id}`,
        month: "2026-12",
        target: `page_${suffix}`,
      })),
    );
    const demoAuth = createAuth(
      db,
      { ...env, DEMO_EMAIL: `VIEWER-${suffix}@example.com` },
      analytics,
    );
    for (const [name, kept] of [
      ["viewer", false],
      ["member", true],
    ] as const) {
      const response = await demoAuth.api.signInEmail({
        body: {
          email: `${name}-${suffix}@example.com`,
          password: "correct-horse-battery-staple",
        },
        headers: new Headers({
          [CLIENT_IP_HEADER]: "203.0.113.9",
          "user-agent": "Mozilla/5.0 (read-only test)",
        }),
        asResponse: true,
      });
      assert.equal(response.status, 200, await response.clone().text());
      const { token } = await response.json();
      const [row] = await db
        .select({
          ip: schema.session.ipAddress,
          agent: schema.session.userAgent,
        })
        .from(schema.session)
        .where(eq(schema.session.token, token));
      assert.ok(row, name);
      assert.equal(row.ip ?? null, kept ? "203.0.113.9" : null, name);
      assert.equal(
        row.agent ?? null,
        kept ? "Mozilla/5.0 (read-only test)" : null,
        name,
      );
    }
    const sessionsOf = (userId: string) =>
      db
        .select({
          ip: schema.session.ipAddress,
          agent: schema.session.userAgent,
        })
        .from(schema.session)
        .where(eq(schema.session.userId, userId));
    assert.deepEqual(
      new Set((await sessionsOf(viewer.id)).map((row) => row.ip ?? row.agent)),
      new Set([null]),
    );
    assert.ok(
      (await sessionsOf(member.id)).some(
        (row) => row.ip === before.ipAddress && row.agent === before.userAgent,
      ),
    );
    const linkedTo = async (id: string) =>
      (
        await db
          .select({ userId: schema.paywallReaders.userId })
          .from(schema.paywallReaders)
          .where(eq(schema.paywallReaders.id, id))
      )[0]?.userId;
    assert.equal(await linkedTo(readers.viewer), null);
    assert.equal(await linkedTo(readers.member), member.id);
    const readsOf = async (id: string) =>
      db.$count(
        schema.paywallReads,
        eq(schema.paywallReads.subject, `u:${id}`),
      );
    assert.equal(await readsOf(viewer.id), 0);
    assert.equal(await readsOf(member.id), 1);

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
      "/api/admin/automations",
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
    // Nor can they add a way in that would lock other visitors of a shared
    // demo login out: two-factor, a passkey, a linked account, onboarding.
    for (const [path, body] of [
      [
        "/api/auth/two-factor/enable",
        { password: "correct-horse-battery-staple" },
      ],
      [
        "/api/auth/two-factor/disable",
        { password: "correct-horse-battery-staple" },
      ],
      ["/api/auth/two-factor/generate-backup-codes", { password: "x" }],
      ["/api/auth/passkey/verify-registration", { response: {} }],
      ["/api/auth/passkey/delete-passkey", { id: "x" }],
      ["/api/auth/link-social", { provider: "google" }],
      ["/api/auth/unlink-account", { providerId: "credential" }],
      ["/api/auth/update-user", { onboardedAt: new Date().toISOString() }],
    ] as const) {
      const refused = await status(
        await call("POST", path, viewer.cookie, body),
        403,
      );
      assert.equal(refused.code, "READ_ONLY", path);
    }
    const [viewerRow] = await db
      .select({
        name: schema.user.name,
        twoFactorEnabled: schema.user.twoFactorEnabled,
        onboardedAt: schema.user.onboardedAt,
      })
      .from(schema.user)
      .where(eq(schema.user.id, viewer.id));
    assert.equal(viewerRow?.name, "viewer");
    assert.equal(viewerRow?.twoFactorEnabled, false);
    assert.equal(viewerRow?.onboardedAt, null);
    for (const table of [schema.twoFactor, schema.passkey])
      assert.deepEqual(
        await db.select().from(table).where(eq(table.userId, viewer.id)),
        [],
      );

    // Signing in by any method and switching accounts still reach Better
    // Auth, which answers for itself (here: nothing to verify).
    for (const [path, body] of [
      ["/api/auth/two-factor/verify-totp", { code: "000000" }],
      ["/api/auth/two-factor/verify-backup-code", { code: "x" }],
      ["/api/auth/passkey/verify-authentication", { response: {} }],
      ["/api/auth/sign-in/magic-link", { email: `m-${suffix}@example.com` }],
      ["/api/auth/multi-session/set-active", { sessionToken: "missing" }],
      ["/api/auth/multi-session/revoke", { sessionToken: "missing" }],
    ] as const) {
      const response = await call("POST", path, viewer.cookie, body);
      const answer = await response.json().catch(() => ({}));
      assert.notEqual(answer?.code, "READ_ONLY", path);
    }

    // A coded page's lock check only reads (PRD 94): a viewer asks it like
    // any visitor, and gets their own answer.
    const lock = await status(
      await call("POST", "/api/site/lock-check", viewer.cookie, {
        rule: { signedIn: true },
      }),
      200,
    );
    assert.equal(lock.open, true);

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

    // Back on the public site after Try it (PRD 106), a viewer is a
    // visitor like any other: they send a form, fill a basket and give an
    // email for a read, as someone signed out, so nothing lands on the
    // shared account. What only an account does stays refused.
    const forms = createForms(db);
    const base = formTemplate("feedback").definition();
    const form = await forms.create({ name: `Viewer ${suffix}` }, null, base);
    formIds.push(form.id);
    await forms.publish(form.id);
    const sent = await status(
      await call("POST", `/api/forms/${form.slug}/submissions`, viewer.cookie, {
        answers: { score: 9, love: "The demo" },
        page: "/features/forms",
        elapsedMs: 6000,
        nickname: "",
      }),
      200,
    );
    assert.equal(sent.ok, true);
    const [answer] = await db
      .select()
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.formId, form.id));
    assert.ok(answer);
    assert.equal(answer.status, "new");
    assert.equal(answer.userId, null, "kept as a signed-out visitor's");
    assert.equal(
      (answer.context as { userEmail: string | null }).userEmail,
      null,
    );
    for (const [path, body] of [
      ["/api/store/cart/items", { variantId: "missing", quantity: 1 }],
      ["/api/site/paywall-email", { email: "x", path: "/" }],
      ["/api/audience/subscribe", { email: "x" }],
    ] as const) {
      const response = await call("POST", path, viewer.cookie, body);
      const answer = await response.json().catch(() => ({}));
      assert.notEqual(response.status, 403, path);
      assert.notEqual(answer?.error?.message, readOnlyMessage, path);
    }
    for (const [path, body] of [
      ["/api/courses/zero-to-one-growth/join", {}],
      ["/api/community/visit", {}],
      ["/api/members/home/email/unsubscribe", {}],
      ["/api/site/paywall-checkout", { path: "/", plan: "pro" }],
    ] as const) {
      const refused = await status(
        await call("POST", path, viewer.cookie, body),
        403,
      );
      assert.equal(refused.error.message, readOnlyMessage, path);
    }

    // Members and admins are unaffected, and a viewer can still sign out.
    await status(
      await call("POST", "/api/auth/update-user", member.cookie, {
        name: "Member renamed",
      }),
      200,
    );
    await status(await call("POST", "/api/auth/sign-out", viewer.cookie), 200);
  } finally {
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    await db
      .delete(schema.paywallReads)
      .where(eq(schema.paywallReads.target, `page_${suffix}`));
    await db
      .delete(schema.paywallReaders)
      .where(inArray(schema.paywallReaders.id, Object.values(readers)));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
