import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import type {
  McpSessionDetail,
  McpSessionList,
  McpToolDetail,
  McpUsage,
} from "@repo/contracts";
import { and, createDatabase, eq, gte, inArray, like, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  defineApp,
  defineTool,
  type PostHogEvent,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import {
  createMcpAnalytics,
  mcpAnalyticsFromEnv,
} from "../../src/modules/mcp-analytics/index.js";
import type { PostHogClient } from "../../src/modules/mcp-analytics/posthog.js";
import { dayOf } from "../../src/modules/mcp-analytics/rollups.js";

// PRD 113, part A: each MCP call is logged with its client, harness and
// agent session; unknown, forbidden and timed-out calls too; arguments are
// key names only unless full capture is on; daily rollups outlive the
// 30-day prune; Admin → Agents → Analytics and get_mcp_usage say the same;
// and PostHog gets $mcp_* events through the buyer's beforeSend without
// ever failing or slowing a call.

const names = {
  echo: "app_mcp_probe_echo",
  admin: "app_mcp_probe_admin",
  slow: "app_mcp_probe_slow",
};
const modern = "2026-07-28";

test("MCP analytics log, sessions, rollups, the Analytics routes and PostHog", {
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
  const started = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const probe = `probe-${suffix}`;
  const probeHarness = `Other (${probe})`;
  const users: string[] = [];
  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;

  // What the buyer's beforeSend does, per case.
  let scrubbing: "pass" | "change" | "drop" | "throw" | "slow" = "pass";
  let slowFinished = false;
  const definition = defineApp({
    tools: [
      defineTool({
        name: names.echo,
        title: "Echo",
        description: "Says back what it's given.",
        audience: "user",
        input: z
          .object({
            text: z.string().max(200),
            email: z.string().optional(),
            token: z.string().optional(),
          })
          .strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: ({ text, email }) => ({ text, email: email ?? null }),
      }),
      defineTool({
        name: names.admin,
        title: "Admin echo",
        description: "An admin tool with an argument.",
        audience: "admin",
        input: z.object({ note: z.string().max(200) }).strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: ({ note }) => ({ note }),
      }),
      defineTool({
        name: names.slow,
        title: "Slow write",
        description: "Writes after its time limit.",
        audience: "admin",
        input: z.object({}).strict(),
        annotations: { readOnlyHint: false, destructiveHint: false },
        timeoutMs: 1_000,
        async run() {
          await new Promise((resolve) => setTimeout(resolve, 1_300));
          return { done: true };
        },
      }),
    ],
    analytics: {
      async beforeSend(event) {
        switch (scrubbing) {
          case "change":
            return {
              ...event,
              properties: { ...event.properties, scrubbed: true },
            };
          case "drop":
            return null;
          case "throw":
            throw new Error("scrubber broke");
          case "slow":
            await new Promise((resolve) => setTimeout(resolve, 200));
            slowFinished = true;
            return event;
          default:
            return event;
        }
      },
    },
  });

  // PostHog, faked: what it was given, and whether it fails.
  const sent: PostHogEvent[] = [];
  let posthogFails = false;
  const posthog: PostHogClient = {
    capture({ event, distinctId, properties }) {
      if (posthogFails) throw new Error("PostHog is down");
      sent.push({ event, distinctId, properties });
    },
  };
  const warnings: string[] = [];
  const mcpAnalytics = createMcpAnalytics(db, {
    posthog,
    beforeSend: definition.analytics.beforeSend,
    secret: env.BETTER_AUTH_SECRET,
    settingsTtlMs: 0,
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(String(args[1]));
      },
    },
  });
  const appEvents = createAppEvents(db, { app: definition });
  const auth = createAuth(db, env, {
    capture() {},
    identify() {},
    async shutdown() {},
  });
  // createApp's optional services in order, ending with the buyer's app,
  // Meta's events, the feeds and MCP analytics.
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    appEvents,
    undefined,
    undefined,
    mcpAnalytics,
  );

  async function account(name: string, role = "user") {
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
    const id = result.user.id as string;
    users.push(id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role !== "user") {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
      // Admin changes need a passkey sign-in in the last 15 minutes.
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, id));
    }
    return { cookie, id };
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

  type Client = {
    // The current revision: client info in _meta on every request.
    modern?: { name: string; version: string; meta?: Record<string, string> };
    userAgent?: string;
    cookie?: string;
    headers?: Record<string, string>;
  };
  let rpcId = 0;
  async function mcp(
    client: Client,
    method: string,
    params: Record<string, unknown> = {},
  ) {
    const headers: Record<string, string> = {
      accept: "application/json, text/event-stream",
      ...(client.userAgent ? { "user-agent": client.userAgent } : {}),
      ...(client.cookie ? { cookie: client.cookie } : {}),
      ...client.headers,
    };
    let body = params;
    if (client.modern) {
      headers["mcp-protocol-version"] = modern;
      headers["mcp-method"] = method;
      if (method === "tools/call") headers["mcp-name"] = String(params.name);
      body = {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": modern,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": {
            name: client.modern.name,
            version: client.modern.version,
          },
          ...client.modern.meta,
        },
      };
    } else if (method !== "initialize")
      headers["mcp-protocol-version"] = "2025-11-25";
    const response = await request("POST", "/api/mcp", {
      headers,
      body: { jsonrpc: "2.0", id: ++rpcId, method, params: body },
    });
    return {
      status: response.status,
      body: (await response.json()) as {
        result?: { isError?: boolean; structuredContent?: unknown };
        error?: { code: number; message: string };
      },
    };
  }
  const callsOf = (tool: string) =>
    db
      .select()
      .from(schema.agentToolCalls)
      .where(
        and(
          eq(schema.agentToolCalls.tool, tool),
          gte(schema.agentToolCalls.createdAt, started),
        ),
      )
      .orderBy(schema.agentToolCalls.createdAt);
  const flush = () => mcpAnalytics.posthog.flush();

  try {
    // Defaults: key names only, PostHog on once its key is set.
    await db
      .delete(schema.mcpAnalyticsSettings)
      .where(eq(schema.mcpAnalyticsSettings.id, "mcp"));
    const member = await account("mcp-analytics-member");
    const admin = await account("mcp-analytics-admin", "admin");
    const setMode = async (name: string, mode: string) => {
      const response = await request(
        "PATCH",
        `/api/admin/agent-tools/${name}`,
        { headers: { cookie: admin.cookie }, body: { mode } },
      );
      assert.equal(response.status, 200, await response.clone().text());
    };

    // The Analytics routes: 401 signed out, 403 for a member.
    const routes: [string, string, unknown?][] = [
      ["GET", "/api/admin/mcp-analytics/usage?range=7d"],
      ["GET", `/api/admin/mcp-analytics/tools/${names.echo}?range=7d`],
      ["GET", "/api/admin/mcp-analytics/sessions?range=7d"],
      ["GET", "/api/admin/mcp-analytics/sessions/c:nothing"],
      ["GET", "/api/admin/mcp-analytics/settings"],
      [
        "PATCH",
        "/api/admin/mcp-analytics/settings",
        { captureArguments: true },
      ],
    ];
    for (const [method, path, body] of routes) {
      assert.equal((await request(method, path, { body })).status, 401, path);
      assert.equal(
        (
          await request(method, path, {
            body,
            headers: { cookie: member.cookie },
          })
        ).status,
        403,
        path,
      );
    }
    // A viewer reads every view (no session has that key), and can't
    // change the settings.
    const viewer = await account("mcp-analytics-viewer", "viewer");
    for (const [method, path, body] of routes) {
      const expected =
        method !== "GET" ? 403 : path.endsWith("c:nothing") ? 404 : 200;
      const response = await request(method, path, {
        body,
        headers: { cookie: viewer.cookie },
      });
      assert.equal(response.status, expected, `${method} ${path} as a viewer`);
    }
    const settings = await request("GET", "/api/admin/mcp-analytics/settings", {
      headers: { cookie: admin.cookie },
    });
    assert.deepEqual(await settings.json(), {
      captureArguments: false,
      sendToPostHog: true,
      posthogConfigured: true,
      updatedAt: null,
    });

    // Claude Code, on the current revision, names its conversation.
    const claude: Client = {
      modern: {
        name: "claude-code",
        version: "2.1.3",
        meta: { "com.anthropic/session": `conv-${suffix}` },
      },
      userAgent: "claude-code/2.1.3 (cli)",
      cookie: member.cookie,
      headers: { "x-anthropic-client": "claude-code" },
    };
    let reply = await mcp(claude, "server/discover");
    assert.equal(reply.status, 200);
    reply = await mcp(claude, "tools/list");
    assert.equal(reply.status, 200);
    for (const text of ["one", "two"]) {
      reply = await mcp(claude, "tools/call", {
        name: names.echo,
        arguments: { text, email: "ada@example.com" },
      });
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      assert.equal(reply.body.result?.isError, false);
    }
    // Cursor, on 2025-11-25: initialize names it, then its user agent does.
    const cursor: Client = {
      userAgent: "Cursor/2.3.1 (darwin arm64)",
      cookie: member.cookie,
    };
    reply = await mcp(cursor, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "cursor-vscode", version: "2.3.1" },
    });
    assert.equal(reply.status, 200);
    await mcp(cursor, "tools/list");
    for (const text of ["three", "four"])
      await mcp(cursor, "tools/call", {
        name: names.echo,
        arguments: { text },
      });
    // A client the table doesn't know.
    const other: Client = {
      modern: { name: probe, version: "0.1.0" },
      userAgent: "python-httpx/0.28.1",
      cookie: member.cookie,
    };
    await mcp(other, "server/discover");
    await mcp(other, "tools/list");
    await mcp(other, "tools/list");
    await mcp(other, "tools/call", {
      name: names.echo,
      arguments: { text: "five" },
    });
    // No client info at all, signed out.
    const nobody: Client = {};
    await mcp(nobody, "tools/list");
    await mcp(nobody, "tools/call", {
      name: names.echo,
      arguments: { text: "six" },
    });

    let rows = await callsOf(names.echo);
    const byHarness = (harness: string) =>
      rows.filter((row) => row.harness === harness);
    const claudeCalls = byHarness("Claude Code");
    assert.equal(claudeCalls.length, 2);
    for (const row of claudeCalls) {
      assert.equal(row.clientName, "claude-code");
      assert.equal(row.clientVersion, "2.1.3");
      assert.equal(row.protocolVersion, modern);
      assert.equal(row.source, "mcp");
      assert.equal(row.ok, true);
      assert.match(row.sessionKey ?? "", /^c:/);
      assert.equal(row.callerKey, `u:${member.id}`);
      // Key names only, by default.
      assert.deepEqual(row.argKeys, ["text", "email"]);
      assert.equal(row.arguments, null);
      assert.equal(row.response, null);
    }
    assert.equal(claudeCalls[0]?.sessionKey, claudeCalls[1]?.sessionKey);
    const cursorCalls = byHarness("Cursor");
    assert.equal(cursorCalls.length, 2);
    assert.equal(cursorCalls[0]?.clientName, "Cursor");
    assert.equal(cursorCalls[0]?.clientVersion, "2.3.1");
    assert.equal(cursorCalls[0]?.protocolVersion, "2025-11-25");
    // Calls under 30 minutes apart from one caller and harness: one session.
    assert.match(cursorCalls[0]?.sessionKey ?? "", /^d:/);
    assert.equal(cursorCalls[0]?.sessionKey, cursorCalls[1]?.sessionKey);
    assert.notEqual(cursorCalls[0]?.sessionKey, claudeCalls[0]?.sessionKey);
    const otherCalls = byHarness(probeHarness);
    assert.equal(otherCalls.length, 1);
    assert.equal(otherCalls[0]?.clientVersion, "0.1.0");
    // Signed out, unnamed: Unknown, and its key is a hash, not the address.
    const nobodyCalls = byHarness("Unknown");
    assert.equal(nobodyCalls.length, 1);
    assert.equal(nobodyCalls[0]?.ok, false);
    assert.equal(nobodyCalls[0]?.errorType, "forbidden");
    assert.match(nobodyCalls[0]?.callerKey ?? "", /^n:[a-f0-9]{24}$/);
    for (const row of rows)
      assert.ok(
        !JSON.stringify(row).includes(ip),
        "the address is never stored",
      );

    // tools/list, server/discover and initialize, counted per client a day.
    const lists = await db
      .select()
      .from(schema.mcpListCounts)
      .where(
        and(
          eq(schema.mcpListCounts.harness, probeHarness),
          eq(schema.mcpListCounts.day, dayOf(new Date())),
        ),
      );
    assert.deepEqual(
      Object.fromEntries(lists.map((row) => [row.method, row.count])),
      { "server/discover": 1, "tools/list": 2 },
    );
    const initialized = await db
      .select()
      .from(schema.mcpListCounts)
      .where(
        and(
          eq(schema.mcpListCounts.harness, "Cursor"),
          eq(schema.mcpListCounts.method, "initialize"),
          eq(schema.mcpListCounts.day, dayOf(new Date())),
        ),
      );
    assert.ok((initialized[0]?.count ?? 0) >= 1);

    // An unknown tool, a forbidden call and a buyer tool's timeout.
    const missing = `no_such_tool_${suffix}`;
    reply = await mcp(other, "tools/call", {
      name: missing,
      arguments: { a: 1 },
    });
    assert.equal(reply.body.error?.code, -32602);
    reply = await mcp(other, "tools/call", {
      name: names.admin,
      arguments: { note: "member" },
    });
    assert.equal(reply.body.result?.isError, true);
    await setMode(names.slow, "on");
    const asAdmin: Client = {
      modern: { name: probe, version: "0.1.0" },
      cookie: admin.cookie,
    };
    reply = await mcp(asAdmin, "tools/call", {
      name: names.slow,
      arguments: {},
    });
    assert.equal(reply.body.result?.isError, true);
    const [unknownCall] = await callsOf(missing);
    assert.equal(unknownCall?.errorType, "unknown_tool");
    assert.equal(unknownCall?.harness, probeHarness);
    assert.deepEqual(unknownCall?.argKeys, ["a"]);
    const [forbidden] = await callsOf(names.admin);
    assert.equal(forbidden?.errorType, "forbidden");
    assert.equal(forbidden?.errorCode, "FORBIDDEN");
    const [timedOut] = await callsOf(names.slow);
    assert.equal(timedOut?.errorType, "timeout");
    assert.equal(timedOut?.errorCode, "OUTCOME_UNKNOWN");
    assert.ok((timedOut?.durationMs ?? 0) >= 1_000, "its full duration");
    assert.match(timedOut?.errorMessage ?? "", /time limit/);

    // Full capture: redacted, at most 2 KB, never for admin tools. Audited.
    const changed = await request(
      "PATCH",
      "/api/admin/mcp-analytics/settings",
      {
        headers: { cookie: admin.cookie },
        body: { captureArguments: true },
      },
    );
    assert.equal(changed.status, 200, await changed.clone().text());
    assert.equal(
      ((await changed.json()) as { captureArguments: boolean })
        .captureArguments,
      true,
    );
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "mcp_analytics.settings_updated"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.ok(audited, "the settings change is audited");
    await mcp(claude, "tools/call", {
      name: names.echo,
      arguments: {
        text: "Ring +44 20 7946 0958 or write to grace@example.com",
        email: "ada@example.com",
        token: "sk_live_abcdefghijklmnop",
      },
    });
    await mcp(asAdmin, "tools/call", {
      name: names.admin,
      arguments: { note: "admin-only grace@example.com" },
    });
    rows = await callsOf(names.echo);
    const captured = rows.at(-1);
    assert.deepEqual(JSON.parse(captured?.arguments ?? "null"), {
      text: "Ring [phone] or write to [email]",
      email: "[email]",
      token: "[redacted]",
    });
    assert.deepEqual(JSON.parse(captured?.response ?? "null"), {
      text: "Ring [phone] or write to [email]",
      email: "[email]",
    });
    const adminCall = (await callsOf(names.admin)).at(-1);
    assert.equal(adminCall?.ok, true);
    assert.deepEqual(adminCall?.argKeys, ["note"]);
    assert.equal(adminCall?.arguments, null, "never for admin tools");
    assert.equal(adminCall?.response, null);
    await request("PATCH", "/api/admin/mcp-analytics/settings", {
      headers: { cookie: admin.cookie },
      body: { captureArguments: false },
    });

    // The Analytics tab's numbers, and get_mcp_usage's.
    const admins = { cookie: admin.cookie, "x-agent-client": "admin" };
    const query = `range=24h&harness=${encodeURIComponent(probeHarness)}`;
    const usageResponse = await request(
      "GET",
      `/api/admin/mcp-analytics/usage?${query}`,
      { headers: admins },
    );
    assert.equal(usageResponse.status, 200);
    const usage = (await usageResponse.json()) as McpUsage;
    assert.equal(usage.totals.calls, 5);
    assert.equal(usage.totals.errors, 3);
    assert.equal(usage.totals.callers, 2);
    assert.equal(usage.fromRollups, false);
    assert.deepEqual(
      usage.tools
        .map((tool) => [tool.tool, tool.known, tool.calls, tool.errors])
        .sort(),
      [
        [names.admin, true, 2, 1],
        [names.echo, true, 1, 0],
        [names.slow, true, 1, 1],
        [missing, false, 1, 1],
      ].sort(),
    );
    assert.equal(
      usage.tools.find((tool) => tool.tool === names.slow)?.lastError?.type,
      "timeout",
    );
    const [client] = usage.clients;
    assert.equal(client?.harness, probeHarness);
    assert.equal(client?.clientVersion, "0.1.0");
    assert.equal(client?.lists, 3);
    assert.equal(
      usage.series.reduce((sum, bucket) => sum + bucket.calls, 0),
      5,
    );
    assert.ok(usage.harnesses.includes("Claude Code"));
    assert.ok(usage.harnesses.includes(probeHarness));
    const viaTool = await request("POST", "/api/agent/tools/get_mcp_usage", {
      headers: admins,
      body: { input: { range: "24h", harness: probeHarness } },
    });
    assert.equal(viaTool.status, 200, await viaTool.clone().text());
    const toolUsage = ((await viaTool.json()) as { result: McpUsage }).result;
    // The same numbers; only "to" (now) moves on.
    assert.deepEqual({ ...toolUsage, to: null }, { ...usage, to: null });
    const memberTool = await request("POST", "/api/agent/tools/get_mcp_usage", {
      headers: { cookie: member.cookie },
      body: { input: {} },
    });
    assert.equal(memberTool.status, 403);

    // A tool's drawer, the sessions and one session.
    const drawer = (await (
      await request(
        "GET",
        `/api/admin/mcp-analytics/tools/${names.echo}?range=24h&harness=Claude%20Code`,
        { headers: admins },
      )
    ).json()) as McpToolDetail;
    assert.ok(drawer.calls >= 3);
    assert.deepEqual(
      drawer.parameters.map((parameter) => parameter.key).sort(),
      ["email", "text", "token"],
    );
    assert.equal(drawer.samples.length, 1, "only calls captured in full");
    const sessions = (await (
      await request(
        "GET",
        `/api/admin/mcp-analytics/sessions?range=24h&harness=Claude%20Code&tool=${names.echo}`,
        { headers: admins },
      )
    ).json()) as McpSessionList;
    const conversation = sessions.sessions.find(
      (session) => session.key === claudeCalls[0]?.sessionKey,
    );
    assert.equal(conversation?.calls, 3);
    assert.equal(conversation?.explicit, true);
    assert.equal(conversation?.user?.id, member.id);
    const detail = (await (
      await request(
        "GET",
        `/api/admin/mcp-analytics/sessions/${encodeURIComponent(conversation?.key ?? "")}`,
        { headers: admins },
      )
    ).json()) as McpSessionDetail;
    assert.equal(detail.calls.length, 3);
    assert.deepEqual(detail.calls[0]?.argKeys, ["text", "email"]);
    assert.equal(
      (
        await request("GET", "/api/admin/mcp-analytics/sessions/d:nothing", {
          headers: admins,
        })
      ).status,
      404,
    );
    // The call log says which harness and session each call was.
    const log = (await (
      await request("GET", "/api/admin/agent-tools/calls", { headers: admins })
    ).json()) as {
      calls: {
        tool: string;
        harness: string | null;
        sessionKey: string | null;
      }[];
    };
    const logged = log.calls.find((call) => call.tool === names.slow);
    assert.equal(logged?.harness, probeHarness);
    assert.ok(logged?.sessionKey);

    // PostHog got $mcp_* events after the log, in its own format.
    await flush();
    const toolCall = sent.find(
      (event) =>
        event.event === "$mcp_tool_call" &&
        event.properties.$session_id === claudeCalls[0]?.sessionKey,
    );
    assert.ok(toolCall, "a $mcp_tool_call for Claude Code");
    assert.equal(toolCall.distinctId, member.id);
    assert.equal(toolCall.properties.$mcp_tool_name, names.echo);
    assert.equal(toolCall.properties.$mcp_client_name, "claude-code");
    assert.equal(toolCall.properties.$mcp_client_version, "2.1.3");
    assert.equal(toolCall.properties.$mcp_vendor_client, "claude-code");
    assert.equal(toolCall.properties.$mcp_protocol_version, modern);
    assert.equal(toolCall.properties.$mcp_session_source, "client_metadata");
    assert.equal(toolCall.properties.$mcp_is_error, false);
    assert.equal(typeof toolCall.properties.$mcp_duration_ms, "number");
    assert.deepEqual(toolCall.properties.$mcp_input_keys, ["text", "email"]);
    assert.equal(toolCall.properties.$mcp_parameters, undefined);
    assert.equal(toolCall.properties.harness, "Claude Code");
    const anonymous = sent.find(
      (event) =>
        event.event === "$mcp_tool_call" &&
        event.properties.harness === "Unknown" &&
        event.properties.$mcp_tool_name === names.echo,
    );
    assert.match(anonymous?.distinctId ?? "", /^n:/);
    assert.equal(anonymous?.properties.$process_person_profile, false);
    assert.equal(anonymous?.properties.$mcp_error_type, "forbidden");
    assert.ok(
      sent.some(
        (event) =>
          event.event === "$mcp_unknown_tool" &&
          event.properties.$mcp_tool_name === missing,
      ),
    );
    assert.ok(
      sent.some(
        (event) =>
          event.event === "$mcp_initialize" &&
          event.properties.harness === "Cursor",
      ),
    );
    const listed = sent.find(
      (event) =>
        event.event === "$mcp_tools_list" &&
        event.properties.harness === probeHarness,
    );
    assert.equal(
      (
        listed?.properties.$mcp_listed_tool_names as string[] | undefined
      )?.includes(names.echo),
      true,
    );
    assert.ok(
      !JSON.stringify(sent).includes(`@example.com`),
      "no email ever leaves",
    );

    // beforeSend: a changed event goes as changed.
    const marker = (text: string) =>
      mcp(claude, "tools/call", { name: names.echo, arguments: { text } });
    scrubbing = "change";
    let before = sent.length;
    reply = await marker("changed");
    assert.equal(reply.body.result?.isError, false);
    await flush();
    assert.equal(sent.length, before + 1);
    assert.equal(sent.at(-1)?.event, "$mcp_tool_call");
    assert.equal(sent.at(-1)?.properties.scrubbed, true);
    // Null: dropped.
    scrubbing = "drop";
    before = sent.length;
    reply = await marker("dropped");
    assert.equal(reply.body.result?.isError, false);
    await flush();
    assert.equal(sent.length, before);
    // Throws: dropped, never the original; the call is unaffected.
    scrubbing = "throw";
    reply = await marker("thrown");
    assert.equal(reply.status, 200);
    assert.equal(reply.body.result?.isError, false);
    await flush();
    assert.equal(sent.length, before);
    assert.ok(warnings.some((warning) => warning.includes("threw")));
    // Slower than 50 ms: dropped, and the call didn't wait for it.
    scrubbing = "slow";
    slowFinished = false;
    reply = await marker("slow");
    assert.equal(reply.body.result?.isError, false);
    assert.equal(slowFinished, false, "the call answered before beforeSend");
    await flush();
    assert.equal(sent.length, before);
    assert.ok(
      warnings.some((warning) => warning.includes("longer than 50 ms")),
    );
    // Every one of those calls is still in the log.
    rows = await callsOf(names.echo);
    assert.equal(rows.filter((row) => row.harness === "Claude Code").length, 7);
    // PostHog failing doesn't fail a call either.
    scrubbing = "pass";
    posthogFails = true;
    reply = await marker("posthog down");
    assert.equal(reply.body.result?.isError, false);
    await flush();
    posthogFails = false;
    // Turned off in settings: nothing goes.
    await request("PATCH", "/api/admin/mcp-analytics/settings", {
      headers: { cookie: admin.cookie },
      body: { sendToPostHog: false },
    });
    before = sent.length;
    await marker("off");
    await flush();
    assert.equal(sent.length, before);

    // Without a PostHog key nothing leaves the server.
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      fetched += 1;
      return realFetch(...args);
    }) as typeof fetch;
    try {
      const keyless = mcpAnalyticsFromEnv(db, env);
      assert.equal(keyless.posthog.enabled, false);
      await db
        .delete(schema.mcpAnalyticsSettings)
        .where(eq(schema.mcpAnalyticsSettings.id, "mcp"));
      await keyless.record({
        tool: names.echo,
        caller: { session: null, headers: new Headers(), ip },
        source: "mcp",
        durationMs: 3,
        outcome: { ok: true, result: {} },
        input: {},
        toolAudience: "user",
      });
      await keyless.posthog.flush();
      assert.equal(fetched, 0);
    } finally {
      globalThis.fetch = realFetch;
    }

    // Rollups outlive the 30-day prune.
    const old = new Date(Date.now() - 40 * 86_400_000);
    const oldTool = `app_mcp_probe_old_${suffix}`;
    await db.insert(schema.agentToolCalls).values(
      [120, 80, 400].map((durationMs, index) => ({
        id: crypto.randomUUID(),
        tool: oldTool,
        audience: "user" as const,
        source: "mcp" as const,
        ok: index !== 2,
        durationMs,
        errorCode: index === 2 ? "TOOL_ERROR" : null,
        errorType: index === 2 ? "tool_error" : null,
        harness: probeHarness,
        clientVersion: "0.0.9",
        callerKey: `n:old-${suffix}`,
        sessionKey: `d:old-${suffix}`,
        createdAt: new Date(old.getTime() + index * 60_000),
      })),
    );
    await mcpAnalytics.prune(new Date(Date.now() - 30 * 86_400_000));
    assert.equal((await callsOf(oldTool)).length, 0);
    assert.equal(
      await db.$count(
        schema.agentToolCalls,
        eq(schema.agentToolCalls.tool, oldTool),
      ),
      0,
      "raw calls older than 30 days go",
    );
    const [rolled] = await db
      .select()
      .from(schema.mcpUsageDaily)
      .where(eq(schema.mcpUsageDaily.tool, oldTool));
    assert.equal(rolled?.day, dayOf(old));
    assert.equal(rolled?.calls, 3);
    assert.equal(rolled?.errors, 1);
    assert.equal(rolled?.p50Ms, 120);
    assert.equal(rolled?.harness, probeHarness);
    // Rolling up again changes nothing.
    await mcpAnalytics.prune(new Date(Date.now() - 30 * 86_400_000));
    assert.equal(
      await db.$count(
        schema.mcpUsageDaily,
        eq(schema.mcpUsageDaily.tool, oldTool),
      ),
      1,
    );
    const quarter = (await (
      await request(
        "GET",
        `/api/admin/mcp-analytics/usage?range=90d&harness=${encodeURIComponent(probeHarness)}`,
        { headers: admins },
      )
    ).json()) as McpUsage;
    assert.equal(quarter.fromRollups, true);
    const oldRow = quarter.tools.find((tool) => tool.tool === oldTool);
    assert.equal(oldRow?.calls, 3);
    assert.equal(oldRow?.errors, 1);
    assert.equal(oldRow?.known, false);
    // Today's calls come from the log, beside the rollups.
    assert.equal(quarter.totals.calls, usage.totals.calls + 3);
    assert.equal(quarter.totals.callers, usage.totals.callers + 1);
    assert.ok(quarter.totals.p50Ms !== null);
  } finally {
    await db
      .delete(schema.mcpAnalyticsSettings)
      .where(eq(schema.mcpAnalyticsSettings.id, "mcp"));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, Object.values(names)));
    await db
      .delete(schema.agentToolCalls)
      .where(gte(schema.agentToolCalls.createdAt, started));
    await db
      .delete(schema.agentToolCalls)
      .where(like(schema.agentToolCalls.tool, "app_mcp_probe_old_%"));
    await db
      .delete(schema.mcpUsageDaily)
      .where(like(schema.mcpUsageDaily.harness, "Other (probe-%"));
    await db
      .delete(schema.mcpCallersDaily)
      .where(like(schema.mcpCallersDaily.harness, "Other (probe-%"));
    await db
      .delete(schema.mcpListCounts)
      .where(like(schema.mcpListCounts.harness, "Other (probe-%"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
