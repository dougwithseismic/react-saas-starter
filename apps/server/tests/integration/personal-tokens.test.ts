import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { CookieJar } from "../fixtures/passkey.js";

type Rpc = {
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
};

test("personal access tokens run MCP tools as their user, and only there", {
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
  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;

  async function account(name: string) {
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
  function request(
    method: string,
    path: string,
    options: { headers?: Record<string, string>; body?: unknown } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        [CLIENT_IP_HEADER]: ip,
        ...options.headers,
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  let rpcId = 0;
  function mcp(method: string, params: unknown, token: string) {
    return request("POST", "/api/mcp", {
      headers: {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
        authorization: `Bearer ${token}`,
      },
      body: { jsonrpc: "2.0", id: ++rpcId, method, params },
    });
  }
  async function makeToken(cookie: string, body: Record<string, unknown>) {
    const response = await request("POST", "/api/auth/api-key/create", {
      headers: { cookie, origin: env.APP_ORIGIN },
      body,
    });
    return response;
  }
  const audited = (actorId: string, action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, actorId),
          eq(schema.auditLog.action, action),
        ),
      );

  try {
    const member = await account("tokens-user");
    const made = await makeToken(member.cookie, { name: "Claude Code" });
    assert.equal(made.status, 200, await made.clone().text());
    const created = (await made.json()) as { id: string; key: string };
    assert.match(created.key, /^sst_/);

    // Making one is recorded for anyone, with its name and id but never the
    // token itself.
    const [madeRow] = await audited(member.id, "user.token_created");
    assert.ok(madeRow);
    assert.equal(madeRow.details.name, "Claude Code");
    assert.equal(madeRow.details.tokenId, created.id);
    assert.ok(!JSON.stringify(madeRow.details).includes(created.key));

    // Tools run as the token's user, including ones that ask Better Auth.
    let response = await mcp("tools/list", {}, created.key);
    assert.equal(response.status, 200, await response.clone().text());
    const tools = ((await response.json()) as Rpc).result?.tools as {
      name: string;
    }[];
    assert.ok(tools.some((tool) => tool.name === "get_my_account"));
    assert.ok(!tools.some((tool) => tool.name === "get_admin_overview"));
    response = await mcp(
      "tools/call",
      { name: "get_my_account", arguments: {} },
      created.key,
    );
    const own = (await response.json()) as Rpc;
    assert.equal(own.result?.isError, false, JSON.stringify(own));
    assert.equal(
      (own.result as { structuredContent: { user: { id: string } } })
        .structuredContent.user.id,
      member.id,
    );
    const [used] = await db
      .select()
      .from(schema.apikey)
      .where(eq(schema.apikey.id, created.id));
    assert.ok(used?.lastRequest, "last used time is kept");

    // Anywhere but MCP the token is nobody.
    for (const header of <Record<string, string>[]>[
      { authorization: `Bearer ${created.key}` },
      { "x-api-key": created.key },
    ]) {
      response = await request("GET", "/api/auth/get-session", {
        headers: header,
      });
      assert.equal(await response.text(), "null");
      response = await request("GET", "/api/agent/tools", { headers: header });
      const listed = (await response.json()) as { tools: { name: string }[] };
      assert.ok(!listed.tools.some((tool) => tool.name === "get_my_account"));
    }

    // Wrong tokens, and bearer values that aren't tokens, get a 401.
    for (const bad of [`${created.key}x`, "sst_nope", "not-a-token"]) {
      response = await mcp("tools/list", {}, bad);
      assert.equal(response.status, 401, bad);
      assert.match(
        response.headers.get("www-authenticate") ?? "",
        /invalid_token/,
      );
    }

    // A banned user's tokens stop working, and work again when lifted.
    await db
      .update(schema.user)
      .set({ banned: true })
      .where(eq(schema.user.id, member.id));
    assert.equal((await mcp("tools/list", {}, created.key)).status, 401);
    await db
      .update(schema.user)
      .set({ banned: false })
      .where(eq(schema.user.id, member.id));
    assert.equal((await mcp("tools/list", {}, created.key)).status, 200);

    // Expired tokens get a 401.
    const later = await makeToken(member.cookie, {
      name: "Cursor",
      expiresIn: 60 * 60 * 24,
    });
    assert.equal(later.status, 200, await later.clone().text());
    const expiring = (await later.json()) as { id: string; key: string };
    assert.equal((await mcp("tools/list", {}, expiring.key)).status, 200);
    await db
      .update(schema.apikey)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.apikey.id, expiring.id));
    assert.equal((await mcp("tools/list", {}, expiring.key)).status, 401);

    // Revoked tokens get a 401, and revoking is recorded.
    response = await request("POST", "/api/auth/api-key/delete", {
      headers: { cookie: member.cookie, origin: env.APP_ORIGIN },
      body: { keyId: created.id },
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await mcp("tools/list", {}, created.key)).status, 401);
    const [revokedRow] = await audited(member.id, "user.token_revoked");
    assert.equal(revokedRow?.details.tokenId, created.id);

    // An admin impersonating someone can't leave a token behind.
    const admin = await account("tokens-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    response = await request("POST", "/api/auth/admin/impersonate-user", {
      headers: { cookie: admin.cookie, origin: env.APP_ORIGIN },
      body: { userId: member.id },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const acting = new CookieJar(response).header();
    assert.ok(acting, response.headers.getSetCookie().join(" | "));
    response = await makeToken(acting, { name: "Left behind" });
    assert.equal(response.status, 403, await response.clone().text());
    assert.equal(response.status, 403);
    const left = await db
      .select()
      .from(schema.apikey)
      .where(eq(schema.apikey.name, "Left behind"));
    assert.equal(left.filter((row) => row.referenceId === member.id).length, 0);
  } finally {
    if (users.length) {
      await db
        .delete(schema.apikey)
        .where(inArray(schema.apikey.referenceId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
