import assert from "node:assert/strict";
import test from "node:test";
import type { AuditEntry } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { CookieJar, softwarePasskey } from "../fixtures/passkey.js";

test("admin changes need a passkey, impersonation is bounded, and every change is audited", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const settings = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  };
  const env = readEnvironment(settings);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const password = "correct-horse-battery-staple";
  const agent = "admin-security-test";

  async function call(
    method: string,
    path: string,
    jar?: CookieJar,
    body?: unknown,
    on = app,
  ) {
    const response = await on.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": agent,
        ...(jar ? { cookie: jar.header() } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    jar?.take(response);
    return response;
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  // Better Auth answers `code` at the top level; the app's routes nest it.
  async function refused(response: Response, code: string) {
    assert.equal(response.status, 403, await response.clone().text());
    const body = await response.json();
    assert.equal(body.code ?? body.error?.code, code);
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: { email: `${name}-${suffix}@example.com`, name, password },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    return {
      jar: new CookieJar(response),
      id: result.user.id as string,
      email: result.user.email as string,
    };
  }
  async function signin(email: string) {
    const response = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    return { response, jar: new CookieJar(response) };
  }
  async function promote(id: string, role: "admin" | "viewer" | "user") {
    await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
  }
  async function audit(query: Record<string, string>, jar: CookieJar) {
    const search = new URLSearchParams({ pageSize: "50", ...query });
    return (await ok(await call("GET", `/api/admin/audit?${search}`, jar)))
      .entries as AuditEntry[];
  }
  async function sessionOf(jar: CookieJar) {
    return (await call("GET", "/api/auth/get-session", jar)).json();
  }

  try {
    const admin = await signup("sec-admin");
    const other = await signup("sec-other-admin");
    const viewer = await signup("sec-viewer");
    const member = await signup("sec-member");
    const target = await signup("sec-target");
    await promote(admin.id, "admin");
    await promote(other.id, "admin");
    await promote(viewer.id, "viewer");
    const key = softwarePasskey({ origin: env.APP_ORIGIN, rpId: "localhost" });

    // With no passkey, an admin is told to add one, on both kinds of route.
    await refused(
      await call("PATCH", `/api/admin/users/${member.id}`, admin.jar, {
        role: "viewer",
      }),
      "PASSKEY_SETUP_REQUIRED",
    );
    await refused(
      await call("POST", "/api/auth/admin/ban-user", admin.jar, {
        userId: target.id,
      }),
      "PASSKEY_SETUP_REQUIRED",
    );
    // Reads, and stopping an impersonation, never ask.
    await ok(await call("GET", "/api/admin/users", admin.jar));

    // The first passkey registers on the password session.
    const registration = await ok(
      await call(
        "GET",
        "/api/auth/passkey/generate-register-options",
        admin.jar,
      ),
    );
    await ok(
      await call("POST", "/api/auth/passkey/verify-registration", admin.jar, {
        response: key.register(registration),
        name: "Test key",
      }),
    );
    const [added] = await audit(
      { targetId: admin.id, action: "user.passkey_added" },
      admin.jar,
    );
    assert.equal(added?.actorId, admin.id);
    assert.deepEqual(added?.details, { name: "Test key" });

    // Now the passkey is there, the password session isn't enough, and a
    // stolen session can't add a second passkey either.
    await refused(
      await call("PATCH", `/api/admin/users/${member.id}`, admin.jar, {
        role: "viewer",
      }),
      "PASSKEY_REQUIRED",
    );
    const second = softwarePasskey({
      origin: env.APP_ORIGIN,
      rpId: "localhost",
    });
    const secondOptions = await ok(
      await call(
        "GET",
        "/api/auth/passkey/generate-register-options",
        admin.jar,
      ),
    );
    await refused(
      await call("POST", "/api/auth/passkey/verify-registration", admin.jar, {
        response: second.register(secondOptions),
      }),
      "PASSKEY_REQUIRED",
    );

    // Signing in with the passkey opens a session that counts.
    const challenge = await ok(
      await call(
        "GET",
        "/api/auth/passkey/generate-authenticate-options",
        admin.jar,
      ),
    );
    const signedIn = await ok(
      await call("POST", "/api/auth/passkey/verify-authentication", admin.jar, {
        response: key.authenticate(challenge),
      }),
    );
    const [verified] = await db
      .select({ at: schema.session.passkeyVerifiedAt })
      .from(schema.session)
      .where(eq(schema.session.id, signedIn.session.id));
    assert.ok(verified?.at, "the passkey session is marked");
    const current = await sessionOf(admin.jar);
    assert.equal(current.session.id, signedIn.session.id);

    // An admin change goes through and is recorded, with before and after.
    await ok(
      await call("PATCH", `/api/admin/users/${member.id}`, admin.jar, {
        role: "viewer",
      }),
    );
    const [roleChange] = await audit(
      { targetId: member.id, action: "user.role_changed" },
      admin.jar,
    );
    assert.equal(roleChange?.actorId, admin.id);
    assert.equal(roleChange?.actorEmail, admin.email);
    assert.equal(roleChange?.targetLabel, member.email);
    assert.deepEqual(roleChange?.details, { from: "user", to: "viewer" });
    assert.equal(roleChange?.userAgent, agent);
    await promote(member.id, "user");

    // Impersonating: start with a reason, act, stop.
    const adminJar = admin.jar.clone();
    const acting = admin.jar;
    await ok(
      await call("POST", "/api/auth/admin/impersonate-user", acting, {
        userId: target.id,
        reason: "Checking the billing bug they reported",
      }),
    );
    const impersonation = await sessionOf(acting);
    assert.equal(impersonation.user.id, target.id);
    assert.equal(impersonation.session.impersonatedBy, admin.id);
    const [started] = await audit(
      { targetId: target.id, action: "user.impersonation_started" },
      adminJar,
    );
    assert.equal(started?.actorId, admin.id);
    assert.equal(
      started?.details.reason,
      "Checking the billing bug they reported",
    );

    // How the person signs in, and money, are off limits.
    await refused(
      await call("POST", "/api/auth/change-password", acting, {
        currentPassword: password,
        newPassword: "another-horse-battery-staple",
      }),
      "IMPERSONATING",
    );
    await refused(
      await call("POST", "/api/auth/delete-user", acting, {}),
      "IMPERSONATING",
    );
    // Anything else is recorded in the admin's name.
    await ok(
      await call("POST", "/api/auth/update-user", acting, { name: "Renamed" }),
    );
    const [write] = await audit(
      { targetId: target.id, action: "impersonation.write" },
      adminJar,
    );
    assert.equal(write?.actorId, admin.id);
    assert.equal(write?.impersonatedUserId, target.id);
    assert.equal(write?.details.path, "/api/auth/update-user");
    assert.equal(write?.details.name, "Renamed");
    // The impersonated person isn't an admin, so the panel stays shut.
    assert.equal((await call("GET", "/api/admin/users", acting)).status, 403);

    await ok(await call("POST", "/api/auth/admin/stop-impersonating", acting));
    assert.equal((await sessionOf(acting)).user.id, admin.id);
    const [stopped] = await audit(
      { targetId: target.id, action: "user.impersonation_stopped" },
      acting,
    );
    assert.equal(stopped?.actorId, admin.id);
    assert.ok(stopped?.details.startedAt);

    // Other admins can't be impersonated, and a refusal isn't recorded.
    assert.equal(
      (
        await call("POST", "/api/auth/admin/impersonate-user", acting, {
          userId: other.id,
        })
      ).status,
      403,
    );
    assert.equal((await audit({ targetId: other.id }, acting)).length, 0);

    // Banning ends the person's sessions and stops them signing in.
    const targetSignedIn = await signin(target.email);
    assert.equal(targetSignedIn.response.status, 200);
    await ok(
      await call("POST", "/api/auth/admin/ban-user", acting, {
        userId: target.id,
        banReason: "Chargeback fraud",
        banExpiresIn: 3600,
      }),
    );
    assert.equal(await sessionOf(targetSignedIn.jar), null);
    const bannedSignIn = await signin(target.email);
    assert.equal(bannedSignIn.response.status, 403);
    const banned = await ok(
      await call("GET", `/api/admin/users/${target.id}`, acting),
    );
    assert.equal(banned.banned, true);
    assert.equal(banned.banReason, "Chargeback fraud");
    const [ban] = await audit(
      { targetId: target.id, action: "user.banned" },
      acting,
    );
    assert.equal(ban?.details.banReason, "Chargeback fraud");
    assert.equal(ban?.details.banExpiresIn, 3600);
    assert.deepEqual(ban && "userId" in ban.details, false);

    await ok(
      await call("POST", "/api/auth/admin/unban-user", acting, {
        userId: target.id,
      }),
    );
    assert.equal(
      (await audit({ targetId: target.id, action: "user.unbanned" }, acting))
        .length,
      1,
    );

    // One session can be ended from the inspector, without its token.
    const laptop = await signin(target.email);
    assert.equal(laptop.response.status, 200);
    const detail = await ok(
      await call("GET", `/api/admin/users/${target.id}`, acting),
    );
    assert.equal(detail.sessions.length, 1);
    assert.equal("token" in detail.sessions[0], false);
    assert.equal(detail.sessions[0].userAgent, null); // signed in server-side, so none
    const sessionId = detail.sessions[0].id as string;
    const after = await ok(
      await call(
        "DELETE",
        `/api/admin/users/${target.id}/sessions/${sessionId}`,
        acting,
      ),
    );
    assert.equal(after.sessions.length, 0);
    assert.equal(await sessionOf(laptop.jar), null);
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/users/${target.id}/sessions/${sessionId}`,
          acting,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await audit(
          { targetId: target.id, action: "user.session_revoked" },
          acting,
        )
      ).length,
      1,
    );
    await signin(target.email);
    await ok(
      await call("POST", "/api/auth/admin/revoke-user-sessions", acting, {
        userId: target.id,
      }),
    );
    assert.equal(
      (
        await audit(
          { targetId: target.id, action: "user.sessions_revoked" },
          acting,
        )
      ).length,
      1,
    );

    // The log: admins and viewers read it, viewers without browsers.
    assert.equal((await call("GET", "/api/admin/audit")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/audit", member.jar)).status,
      403,
    );
    // A viewer reads the newest entries, but can't filter by a real
    // person's id: that would say who has been acted on (PRD 114).
    const asViewer = await audit({ pageSize: "100" }, viewer.jar);
    assert.ok(
      asViewer.filter((entry) => entry.targetId === target.id).length >= 6,
    );
    assert.ok(asViewer.every((entry) => entry.userAgent === null));
    assert.deepEqual(await audit({ targetId: target.id }, viewer.jar), []);
    assert.ok((await audit({ targetId: target.id }, acting)).length >= 6);
    const searched = await audit({ q: `sec-member-${suffix}` }, acting);
    assert.deepEqual(
      searched.map((entry) => entry.action),
      ["user.role_changed"],
    );
    // Viewers can't stop an impersonation they aren't in, or write anything.
    assert.equal(
      (await call("POST", "/api/auth/admin/stop-impersonating", viewer.jar))
        .status,
      400,
    );

    // The log is append-only, even for the database's own user. Drizzle
    // wraps the database's error, so the trigger's message is the cause.
    const appendOnly = (error: unknown) =>
      /append-only/.test(String((error as { cause?: unknown }).cause));
    await assert.rejects(
      db.execute(
        sql`update audit_log set action = 'tampered' where id = ${roleChange?.id}`,
      ),
      appendOnly,
    );
    await assert.rejects(
      db.execute(sql`delete from audit_log where id = ${roleChange?.id}`),
      appendOnly,
    );

    // ADMIN_PASSKEY_STEP_UP=off: a password session is enough again.
    const relaxed = readEnvironment({
      ...settings,
      ADMIN_PASSKEY_STEP_UP: "off",
    });
    const relaxedApp = createApp(
      db,
      createAuth(db, relaxed, analytics),
      relaxed,
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/users/${member.id}`,
        other.jar,
        { role: "viewer" },
        relaxedApp,
      ),
    );
    await refused(
      await call("PATCH", `/api/admin/users/${member.id}`, other.jar, {
        role: "user",
      }),
      "PASSKEY_SETUP_REQUIRED",
    );
  } finally {
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
