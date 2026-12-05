import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, gte, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { pruneAgentTools } from "../../src/modules/agent-tools/prune.js";
import { defineTool } from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type Listed = { tools: { name: string; description: string }[] };
type Called = {
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
};

test("agent tools list, call, authorise, log and expose MCP", {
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
  const started = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const touched = [
    "get_pricing",
    "decide_affiliate_application",
    "get_affiliate_terms",
  ];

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
    options: {
      cookie?: string;
      body?: unknown;
      raw?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        [CLIENT_IP_HEADER]: ip,
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...options.headers,
      },
      ...(options.raw !== undefined
        ? { body: options.raw }
        : options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
    });
  }
  async function list(cookie?: string) {
    const response = await request("GET", "/api/agent/tools", { cookie });
    assert.equal(response.status, 200);
    return ((await response.json()) as Listed).tools;
  }
  async function call(name: string, input: unknown, cookie?: string) {
    const response = await request("POST", `/api/agent/tools/${name}`, {
      cookie,
      body: { input },
    });
    return { status: response.status, body: (await response.json()) as Called };
  }
  let rpcId = 0;
  async function mcp(method: string, params: unknown, cookie?: string) {
    const response = await request("POST", "/api/mcp", {
      cookie,
      headers: {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
      body: { jsonrpc: "2.0", id: ++rpcId, method, params },
    });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as {
      result?: Record<string, unknown>;
      error?: { code: number; message: string };
    };
  }

  try {
    const member = await account("agents-user");
    const admin = await account("agents-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Listings follow the caller's audience; writers are off by default.
    const anonymous = (await list()).map((tool) => tool.name);
    assert.ok(anonymous.includes("get_pricing"));
    assert.ok(!anonymous.includes("get_my_account"));
    assert.ok(!anonymous.includes("get_admin_overview"));
    const signedIn = (await list(member.cookie)).map((tool) => tool.name);
    assert.ok(signedIn.includes("get_my_account"));
    assert.ok(!signedIn.includes("get_admin_overview"));
    const asAdmin = (await list(admin.cookie)).map((tool) => tool.name);
    assert.ok(asAdmin.includes("get_admin_overview"));
    assert.ok(asAdmin.includes("get_my_account"));
    assert.ok(!asAdmin.includes("decide_affiliate_application"));
    assert.ok(!asAdmin.includes("set_experiment_status"));

    // Calls check audience, enablement and input on the server.
    let result = await call("get_pricing", {});
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.ok(Array.isArray(result.body.result?.plans));
    // Billing is off here, so no plan is sold yearly, labels or not.
    assert.deepEqual(result.body.result?.soldYearly, []);
    result = await call("get_my_account", {});
    assert.equal(result.status, 401);
    assert.equal(result.body.error?.code, "UNAUTHORIZED");
    result = await call("get_admin_overview", {});
    assert.equal(result.status, 401);
    result = await call("get_admin_overview", {}, member.cookie);
    assert.equal(result.status, 403);
    assert.equal(result.body.error?.code, "FORBIDDEN");
    result = await call("decide_affiliate_application", {}, admin.cookie);
    assert.equal(result.status, 404);
    assert.equal(result.body.error?.code, "NOT_FOUND");
    result = await call("no_such_tool", {}, admin.cookie);
    assert.equal(result.status, 404);
    result = await call("Not-A-Tool", {}, admin.cookie);
    assert.equal(result.status, 404);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error?.code, "NOT_FOUND");
    result = await call("get_pricing", { extra: true });
    assert.equal(result.status, 400);
    assert.equal(result.body.error?.code, "INVALID_INPUT");
    const marker = `marker-${suffix}`;
    result = await call(
      "get_experiment_results",
      { experimentId: marker },
      admin.cookie,
    );
    assert.equal(result.status, 404);
    assert.equal(result.body.error?.code, "NOT_FOUND");
    result = await call("get_my_account", {}, member.cookie);
    assert.equal(result.status, 200);
    assert.equal(
      (result.body.result as { user: { id: string } }).user.id,
      member.id,
      "a user's tool answers for that user",
    );
    result = await call("get_my_subscription", {}, member.cookie);
    assert.equal(result.status, 200);
    assert.equal(result.body.result?.organization, null);
    result = await call("get_admin_overview", {}, admin.cookie);
    assert.equal(result.status, 200);
    assert.equal(typeof result.body.result?.users, "number");
    const cross = await request("POST", "/api/agent/tools/get_pricing", {
      headers: { origin: "http://evil.test" },
      body: { input: {} },
    });
    assert.equal(cross.status, 403);

    // Admin routes: 401 signed out, 403 for a non-admin.
    for (const path of [
      "/api/admin/agent-tools",
      "/api/admin/agent-tools/calls",
      "/api/admin/agent-tools/stats",
    ]) {
      assert.equal((await request("GET", path)).status, 401, path);
      assert.equal(
        (await request("GET", path, { cookie: member.cookie })).status,
        403,
        path,
      );
    }
    assert.equal(
      (
        await request("PATCH", "/api/admin/agent-tools/get_pricing", {
          cookie: member.cookie,
          body: { enabled: false },
        })
      ).status,
      403,
    );

    // Enabling a writer lists it for admins only; it then checks its input
    // and calls the affiliates service.
    let response = await request(
      "PATCH",
      "/api/admin/agent-tools/decide_affiliate_application",
      { cookie: admin.cookie, body: { enabled: true } },
    );
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(
      ((await response.json()) as { enabled: boolean }).enabled,
      true,
    );
    assert.ok(
      (await list(admin.cookie)).some(
        (tool) => tool.name === "decide_affiliate_application",
      ),
    );
    assert.ok(
      !(await list(member.cookie)).some(
        (tool) => tool.name === "decide_affiliate_application",
      ),
    );
    result = await call(
      "decide_affiliate_application",
      { affiliateId: "missing", decision: "maybe" },
      admin.cookie,
    );
    assert.equal(result.status, 400);
    result = await call(
      "decide_affiliate_application",
      { affiliateId: "missing", decision: "approve" },
      admin.cookie,
    );
    assert.equal(result.status, 404);

    // A description override and a disabled tool show on every path.
    response = await request(
      "PATCH",
      "/api/admin/agent-tools/get_affiliate_terms",
      { cookie: admin.cookie, body: { description: "Overridden terms" } },
    );
    assert.equal(response.status, 200);
    assert.equal(
      (await list()).find((tool) => tool.name === "get_affiliate_terms")
        ?.description,
      "Overridden terms",
    );
    const mcpTools = (await mcp("tools/list", {})).result?.tools as {
      name: string;
      description: string;
    }[];
    assert.equal(
      mcpTools.find((tool) => tool.name === "get_affiliate_terms")?.description,
      "Overridden terms",
    );
    response = await request("PATCH", "/api/admin/agent-tools/get_pricing", {
      cookie: admin.cookie,
      body: { enabled: false },
    });
    assert.equal(response.status, 200);
    assert.ok(!(await list()).some((tool) => tool.name === "get_pricing"));
    assert.ok(
      !(
        (await mcp("tools/list", {})).result as { tools: { name: string }[] }
      ).tools.some((tool) => tool.name === "get_pricing"),
    );
    assert.equal((await call("get_pricing", {})).status, 404);
    assert.equal(
      (await mcp("tools/call", { name: "get_pricing", arguments: {} })).error
        ?.code,
      -32602,
    );
    response = await request(
      "PATCH",
      "/api/admin/agent-tools/get_affiliate_terms",
      { cookie: admin.cookie, body: { description: null } },
    );
    assert.equal(
      (await list())
        .find((tool) => tool.name === "get_affiliate_terms")
        ?.description.startsWith("Returns the affiliate program's terms"),
      true,
    );
    assert.equal(
      (
        await request("PATCH", "/api/admin/agent-tools/no_such_tool", {
          cookie: admin.cookie,
          body: { enabled: true },
        })
      ).status,
      404,
    );

    // MCP: the handshake, then tools scoped to the session.
    const init = await mcp("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    assert.equal(init.result?.protocolVersion, "2025-11-25");
    const memberTools = (await mcp("tools/list", {}, member.cookie)).result
      ?.tools as { name: string }[];
    assert.ok(memberTools.some((tool) => tool.name === "get_my_account"));
    assert.ok(!memberTools.some((tool) => tool.name === "get_admin_overview"));
    const own = await mcp(
      "tools/call",
      { name: "get_my_account", arguments: {} },
      member.cookie,
    );
    assert.equal(own.result?.isError, false);
    assert.equal(
      (own.result as { structuredContent: { user: { id: string } } })
        .structuredContent.user.id,
      member.id,
    );
    const refused = await mcp("tools/call", {
      name: "get_admin_overview",
      arguments: {},
    });
    assert.equal(refused.result?.isError, true);
    assert.deepEqual(
      (refused.result as { structuredContent: { error: { code: string } } })
        .structuredContent.error.code,
      "UNAUTHORIZED",
    );
    const notification = await request("POST", "/api/mcp", {
      body: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    assert.equal(notification.status, 202);
    assert.equal((await request("GET", "/api/mcp")).status, 405);
    assert.equal(
      (await request("POST", "/api/mcp", { raw: "{oops" })).status,
      400,
    );
    assert.equal(
      (
        await request("POST", "/api/mcp", {
          headers: { origin: "http://evil.test" },
          body: { jsonrpc: "2.0", id: 1, method: "ping" },
        })
      ).status,
      403,
    );

    // Every call is logged with its input's key names only (PRD 113: the
    // input itself only with full capture on, which is off by default).
    const rows = await db
      .select()
      .from(schema.agentToolCalls)
      .where(gte(schema.agentToolCalls.createdAt, started));
    assert.ok(rows.length >= 15);
    for (const row of rows) {
      assert.ok(!JSON.stringify(row).includes(marker), "no input is stored");
      assert.equal(row.arguments, null);
      assert.equal(row.response, null);
    }
    assert.ok(
      rows.some((row) => row.argKeys?.includes("experimentId")),
      "key names are kept",
    );
    const lookup = rows.find(
      (row) => row.tool === "get_experiment_results" && row.userId === admin.id,
    );
    assert.equal(lookup?.ok, false);
    assert.equal(lookup?.errorCode, "NOT_FOUND");
    assert.equal(lookup?.audience, "admin");
    assert.ok(rows.some((row) => row.source === "mcp" && row.ok));
    // A name no tool has is logged too, as an unknown tool.
    assert.equal(
      rows.find((row) => row.tool === "no_such_tool")?.errorType,
      "unknown_tool",
    );

    response = await request("GET", "/api/admin/agent-tools", {
      cookie: admin.cookie,
    });
    const adminList = (await response.json()) as {
      tools: { name: string; calls: number; errors: number; writes: boolean }[];
      days: number;
      mcpPath: string;
      mcpUrl: string | null;
    };
    assert.equal(adminList.days, 30);
    assert.equal(adminList.mcpPath, "/api/mcp");
    assert.equal(adminList.mcpUrl, null);
    const results = adminList.tools.find(
      (tool) => tool.name === "get_experiment_results",
    );
    assert.ok((results?.calls ?? 0) >= 1);
    assert.ok((results?.errors ?? 0) >= 1);
    assert.equal(
      adminList.tools.find((tool) => tool.name === "set_experiment_status")
        ?.writes,
      true,
    );
    response = await request(
      "GET",
      "/api/admin/agent-tools/calls?tool=get_my_account&limit=5",
      { cookie: admin.cookie },
    );
    const log = (await response.json()) as {
      calls: { tool: string; user: { id: string } | null }[];
    };
    assert.ok(log.calls.length >= 1 && log.calls.length <= 5);
    assert.ok(log.calls.every((entry) => entry.tool === "get_my_account"));
    assert.ok(log.calls.some((entry) => entry.user?.id === member.id));
    response = await request("GET", "/api/admin/agent-tools/stats", {
      cookie: admin.cookie,
    });
    const stats = (await response.json()) as {
      days: string[];
      totals: { calls: number; mcp: number };
    };
    assert.equal(stats.days.length, 30);
    assert.ok(stats.totals.calls >= rows.length);
    assert.ok(stats.totals.mcp >= 1);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, touched));
    await db
      .delete(schema.agentToolCalls)
      .where(gte(schema.agentToolCalls.createdAt, started));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("tool calls are rate-limited per user and address, and old calls pruned", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const name = `rate_probe_${randomInt(1e6, 9e6)}`;
  const agentTools = createAgentTools(db, {} as AgentToolServices, {
    userLimit: { limit: 2, windowMs: 60_000 },
    ipLimit: { limit: 3, windowMs: 60_000 },
    tools: [
      defineTool({
        name,
        title: "Probe",
        description: "Echoes",
        audience: "public",
        input: z.object({ secret: z.string() }).strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        handler: async () => ({ fine: true }),
      }),
    ],
  });
  const old = crypto.randomUUID();
  try {
    await db.insert(schema.agentToolCalls).values({
      id: old,
      tool: name,
      audience: "public",
      source: "api",
      ok: true,
      durationMs: 1,
      createdAt: new Date(Date.now() - 31 * 86_400_000),
    });
    const caller = (ip: string) => ({
      session: null,
      headers: new Headers(),
      ip,
    });
    const outcomes = [];
    for (let index = 0; index < 4; index++)
      outcomes.push(
        await agentTools.call(caller("10.9.9.9"), name, { secret: "s" }, "api"),
      );
    assert.deepEqual(
      outcomes.map((outcome) => outcome.ok),
      [true, true, true, false],
    );
    const limited = outcomes[3];
    assert.ok(limited && !limited.ok && limited.code === "RATE_LIMITED");
    assert.ok(limited.retryAfter && limited.retryAfter > 0);
    assert.equal(
      (await agentTools.call(caller("10.9.9.10"), name, { secret: "s" }, "api"))
        .ok,
      true,
    );
    // A signed-in caller is also limited per user, across addresses.
    const session = {
      user: { id: "rate-user", role: "user" },
      session: {},
    } as never;
    const signed = (ip: string) => ({ session, headers: new Headers(), ip });
    assert.equal(
      (await agentTools.call(signed("10.8.0.1"), name, { secret: "s" }, "api"))
        .ok,
      true,
    );
    assert.equal(
      (await agentTools.call(signed("10.8.0.2"), name, { secret: "s" }, "api"))
        .ok,
      true,
    );
    const third = await agentTools.call(
      signed("10.8.0.3"),
      name,
      { secret: "s" },
      "api",
    );
    assert.equal(!third.ok && third.code, "RATE_LIMITED");
    // MCP handshakes share the limit with calls.
    const shaker = caller("10.7.7.7");
    assert.deepEqual(
      [1, 2, 3].map(() => agentTools.throttle(shaker)),
      [null, null, null],
    );
    assert.ok((agentTools.throttle(shaker) ?? 0) > 0);
    const after = await agentTools.call(shaker, name, { secret: "s" }, "api");
    assert.equal(!after.ok && after.code, "RATE_LIMITED");
    // An IPv6 caller is counted by its /64, so stepping through the
    // addresses in it doesn't reset the count.
    const block = `2001:db8:${randomInt(1, 0xffff).toString(16)}:7`;
    assert.deepEqual(
      [1, 2, 3].map((n) => agentTools.throttle(caller(`${block}::${n}`))),
      [null, null, null],
    );
    assert.ok((agentTools.throttle(caller(`${block}:0:0:0:ffff`)) ?? 0) > 0);
    assert.equal(agentTools.throttle(caller(`${block}1::1`)), null);
    // The server's hourly upkeep prunes; a call never does.
    assert.equal(
      await db.$count(schema.agentToolCalls, eq(schema.agentToolCalls.id, old)),
      1,
      "calls don't prune",
    );
    await pruneAgentTools(db, agentTools.analytics, new Date());
    const remaining = await db
      .select({ id: schema.agentToolCalls.id })
      .from(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.id, old));
    assert.equal(remaining.length, 0, "calls older than 30 days are pruned");

    // A service's server error reaches the agent without its message.
    const failing = createAgentTools(db, {} as AgentToolServices, {
      tools: [
        defineTool({
          name,
          title: "Probe",
          description: "Fails",
          audience: "public",
          input: z.object({}).strict(),
          annotations: { readOnlyHint: true, destructiveHint: false },
          handler: async () => {
            throw new HTTPException(502, { message: "internal detail" });
          },
        }),
      ],
    });
    const failed = await failing.call(caller("10.7.7.7"), name, {}, "api");
    assert.ok(!failed.ok);
    assert.equal(failed.code, "TOOL_ERROR");
    assert.equal(failed.status, 503);
    assert.ok(!failed.message.includes("internal detail"));
  } finally {
    await db
      .delete(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.tool, name));
    await db
      .delete(schema.mcpUsageDaily)
      .where(eq(schema.mcpUsageDaily.tool, name));
    await pool.end();
  }
});

test("a costly read can keep viewers out and have a limit of its own", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const name = `costly_probe_${randomInt(1e6, 9e6)}`;
  let clock = Date.now();
  const agentTools = createAgentTools(db, {} as AgentToolServices, {
    now: () => new Date(clock),
    tools: [
      defineTool({
        name,
        title: "Costly probe",
        description: "Costs money to read",
        audience: "admin",
        input: z.object({}).strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        viewers: false,
        limit: { limit: 2, windowMs: 3_600_000 },
        handler: async () => ({ fine: true }),
      }),
    ],
  });
  const as = (role: string) => ({
    session: { user: { id: `costly-${role}`, role }, session: {} } as never,
    headers: new Headers(),
    ip: "10.7.0.1",
  });
  try {
    const listed = async (role: string) =>
      (await agentTools.list(as(role))).some((tool) => tool.name === name);
    assert.equal(await listed("admin"), true);
    assert.equal(await listed("viewer"), false);
    const viewer = await agentTools.call(as("viewer"), name, {}, "api");
    assert.equal(!viewer.ok && viewer.status, 403);

    const call = () => agentTools.call(as("admin"), name, {}, "api");
    assert.equal((await call()).ok, true);
    assert.equal((await call()).ok, true);
    const over = await call();
    assert.ok(!over.ok && over.code === "RATE_LIMITED" && over.status === 429);
    assert.ok(over.retryAfter && over.retryAfter > 60);
    clock += 3_600_000;
    assert.equal((await call()).ok, true);
  } finally {
    await db
      .delete(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.tool, name));
    await pool.end();
  }
});

test("MCP and listing requests are limited per address, an IPv6 one by its /64", {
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
  const app = createApp(db, createAuth(db, env, analytics), env);
  const block = `2001:db8:${randomInt(1, 0xffff).toString(16)}:9`;
  // A notification: answered with nothing, so only the limit is at work.
  const notify = (ip: string) =>
    app.request("/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", [CLIENT_IP_HEADER]: ip },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
  try {
    for (let n = 1; n <= 240; n++) {
      const response = await notify(`${block}::${n.toString(16)}`);
      assert.equal(response.status, 202, String(n));
    }
    const over = await notify(`${block}:ffff:ffff:ffff:ffff`);
    assert.equal(over.status, 429);
    assert.ok(Number(over.headers.get("retry-after")) > 0);
    assert.equal((await notify(`${block}1::1`)).status, 202);
  } finally {
    await pool.end();
  }
});
