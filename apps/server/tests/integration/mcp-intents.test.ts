import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import type {
  McpIntentList,
  McpMissingList,
  McpSessionDetail,
  McpSessionList,
  McpToolDetail,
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
import { callerKeyOf } from "../../src/modules/mcp-analytics/client.js";
import { forgetMcpCaller } from "../../src/modules/mcp-analytics/forget.js";
import { createMcpAnalytics } from "../../src/modules/mcp-analytics/index.js";
import type { PostHogClient } from "../../src/modules/mcp-analytics/posthog.js";

// PRD 113, part B: every tool offers a `context` argument the tool never
// sees, kept as the call's intent (cleaned, and only while the setting's
// on) and shown on the call, its session, the tool's drawer and Intents;
// request_capability (get_more_tools under PostHog) stores what an agent
// didn't find in a group of requests worded alike, answers with the closest
// tools, takes a rating, and is limited per caller; Missing lists the groups
// and the names agents called that no tool has, which an admin marks;
// get_mcp_usage says the same; a deleted account's requests and intents go.

const echo = "app_mcp_intent_echo";
const secret = "test-secret-with-at-least-thirty-two-characters";

test("intents, request_capability and Missing", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const started = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  // What the echo tool was handed, to show `context` never reaches it.
  const handed: Record<string, unknown>[] = [];
  const definition = defineApp({
    tools: [
      defineTool({
        name: echo,
        title: "Echo",
        description: "Says back what it's given.",
        audience: "public",
        input: z.object({ text: z.string().max(200) }).strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: (input) => {
          handed.push({ ...input });
          return { text: input.text };
        },
      }),
    ],
  });
  const sent: PostHogEvent[] = [];
  const posthog: PostHogClient = {
    capture({ event, distinctId, properties }) {
      sent.push({ event, distinctId, properties });
    },
  };
  const mcpAnalytics = createMcpAnalytics(db, {
    posthog,
    secret,
    settingsTtlMs: 0,
  });
  const auth = createAuth(db, env, {
    capture() {},
    identify() {},
    async shutdown() {},
  });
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
    createAppEvents(db, { app: definition }),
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
    const id = (await response.json()).user.id as string;
    users.push(id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role !== "user") {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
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
  type Rpc = {
    result?: {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      tools?: {
        name: string;
        inputSchema: { properties?: Record<string, { maxLength?: number }> };
      }[];
    };
  };
  let rpcId = 0;
  async function mcp(
    method: string,
    params: Record<string, unknown> = {},
    options: { cookie?: string; conversation?: string } = {},
  ) {
    const response = await request("POST", "/api/mcp", {
      headers: {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(method === "tools/call" ? { "mcp-name": String(params.name) } : {}),
        "user-agent": "claude-code/2.1.4 (cli)",
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: {
        jsonrpc: "2.0",
        id: ++rpcId,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": {
              name: "claude-code",
              version: "2.1.4",
            },
            "com.anthropic/session": options.conversation ?? `intent-${suffix}`,
          },
        },
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as Rpc;
  }
  const call = (
    name: string,
    args: Record<string, unknown>,
    options?: { cookie?: string; conversation?: string },
  ) => mcp("tools/call", { name, arguments: args }, options);
  const echoCalls = () =>
    db
      .select()
      .from(schema.agentToolCalls)
      .where(
        and(
          eq(schema.agentToolCalls.tool, echo),
          gte(schema.agentToolCalls.createdAt, started),
        ),
      )
      .orderBy(schema.agentToolCalls.createdAt);
  async function adminGet<T>(path: string, cookie: string) {
    const response = await request("GET", path, { headers: { cookie } });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as T;
  }

  try {
    await db
      .delete(schema.mcpAnalyticsSettings)
      .where(eq(schema.mcpAnalyticsSettings.id, "mcp"));
    const member = await account("mcp-intents-member");
    const admin = await account("mcp-intents-admin", "admin");
    const base = "/api/admin/mcp-analytics";

    // The new routes: 401 signed out, 403 for a member.
    const routes: [string, string, unknown?][] = [
      ["GET", `${base}/intents?range=7d`],
      ["GET", `${base}/missing?range=7d`],
      ["PATCH", `${base}/missing/r:nothing`, { status: "planned" }],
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

    // tools/list: every tool offers `context`, at most 300 characters, and
    // with PostHog sending, request_capability is get_more_tools.
    let listed = (await mcp("tools/list")).result?.tools ?? [];
    assert.ok(listed.length > 1);
    for (const tool of listed)
      assert.equal(
        tool.inputSchema.properties?.context?.maxLength,
        300,
        `${tool.name} offers context`,
      );
    const names = listed.map((tool) => tool.name);
    assert.ok(names.includes("get_more_tools"));
    assert.ok(!names.includes("request_capability"));

    // A call with context: the tool runs unchanged, never sees it, and the
    // call keeps it as its intent, cleaned of an email; the key names don't
    // list it.
    let reply = await call(echo, {
      text: "one",
      context:
        "Comparing  pricing plans for a small marketing team, reply to ada@example.com",
    });
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    await call(echo, {
      text: "two",
      context: "Comparing the pricing plans for a small team in marketing",
    });
    // Not a string: dropped, and the call still runs.
    reply = await call(echo, { text: "three", context: 5 });
    assert.equal(reply.result?.isError, false);
    assert.deepEqual(handed, [
      { text: "one" },
      { text: "two" },
      { text: "three" },
    ]);
    let rows = await echoCalls();
    assert.equal(rows.length, 3);
    assert.match(
      rows[0]?.intent ?? "",
      /^Comparing pricing plans for a small marketing team/,
    );
    assert.ok(!rows[0]?.intent?.includes("ada@example.com"));
    assert.equal(rows[0]?.intentSource, "context_parameter");
    assert.deepEqual(rows[0]?.argKeys, ["text"]);
    assert.equal(rows[2]?.intent, null);
    assert.equal(rows[2]?.intentSource, null);
    // PostHog has it too, by its names.
    await mcpAnalytics.posthog.flush();
    const echoEvent = sent.find(
      (event) =>
        event.event === "$mcp_tool_call" &&
        event.properties?.$mcp_tool_name === echo,
    );
    assert.equal(echoEvent?.properties?.$mcp_intent, rows[0]?.intent);
    assert.equal(
      echoEvent?.properties?.$mcp_intent_source,
      "context_parameter",
    );

    // The intent on the session, its calls, the tool's drawer and Intents,
    // the two wordings counted together.
    const sessions = await adminGet<McpSessionList>(
      `${base}/sessions?range=24h`,
      admin.cookie,
    );
    const session = sessions.sessions.find(
      (each) => each.key === rows[0]?.sessionKey,
    );
    assert.equal(session?.intent, rows[0]?.intent);
    const detail = await adminGet<McpSessionDetail>(
      `${base}/sessions/${encodeURIComponent(rows[0]?.sessionKey ?? "")}`,
      admin.cookie,
    );
    assert.deepEqual(
      detail.calls.map((each) => each.intent),
      rows.map((row) => row.intent),
    );
    const drawer = await adminGet<McpToolDetail>(
      `${base}/tools/${echo}?range=24h`,
      admin.cookie,
    );
    assert.equal(drawer.intents.length, 1);
    assert.equal(drawer.intents[0]?.calls, 2);
    assert.equal(drawer.intents[0]?.wordings.length, 1);
    const intents = await adminGet<McpIntentList>(
      `${base}/intents?range=24h`,
      admin.cookie,
    );
    assert.ok(intents.withIntent >= 2);
    const cluster = intents.clusters.find((each) =>
      each.tools.some((tool) => tool.tool === echo),
    );
    assert.equal(cluster?.calls, 2);
    assert.equal(cluster?.sessions, 1);
    assert.deepEqual(cluster?.sessionKeys, [rows[0]?.sessionKey]);

    // The setting off: no `context` offered, one sent is still taken off,
    // and nothing is kept. Audited.
    let response = await request("PATCH", `${base}/settings`, {
      headers: { cookie: admin.cookie },
      body: { contextParameter: false },
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).contextParameter, false);
    listed = (await mcp("tools/list")).result?.tools ?? [];
    assert.ok(listed.every((tool) => !tool.inputSchema.properties?.context));
    reply = await call(echo, { text: "four", context: "Still sent" });
    assert.equal(reply.result?.isError, false);
    assert.deepEqual(handed.at(-1), { text: "four" });
    rows = await echoCalls();
    assert.equal(rows.at(-1)?.intent, null);
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "mcp_analytics.settings_updated"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.ok(audited);
    await request("PATCH", `${base}/settings`, {
      headers: { cookie: admin.cookie },
      body: { contextParameter: true },
    });

    // request_capability, by its PostHog name, from a visitor: stored,
    // answered with the closest tools (never itself), and sent to PostHog.
    const goal = `Adding a landing page for the spring sale ${suffix}`;
    reply = await call("get_more_tools", {
      goal,
      wanted: `A tool to create a new page from a title and path ${suffix}`,
    });
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    const answer = reply.result?.structuredContent as {
      received: boolean;
      closestTools: { name: string }[];
    };
    assert.equal(answer.received, true);
    assert.ok(answer.closestTools.length > 0);
    assert.ok(answer.closestTools.length <= 5);
    assert.ok(
      answer.closestTools.every(
        (tool) => !["get_more_tools", "request_capability"].includes(tool.name),
      ),
    );
    // Worded alike: the same group. Something else: its own.
    await call("request_capability", {
      goal: "Making a page for the webinar",
      wanted: `Create a new page from its title and a path ${suffix}`,
    });
    await call("request_capability", {
      wanted: `Schedule a refund for an order ${suffix}`,
    });
    // A rating alone, from a signed-in member.
    reply = await call(
      "request_capability",
      { rating: 4, feedback: "The page tools are clear." },
      { cookie: member.cookie },
    );
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    // Asking nothing is refused by the schema, and so is text that cleans
    // to nothing.
    reply = await call("request_capability", {});
    assert.equal(reply.result?.isError, true);
    reply = await call("request_capability", { goal: "\u0001\u0002" });
    assert.equal(reply.result?.isError, true);
    assert.match(JSON.stringify(reply), /Say what you were trying to do/);
    const stored = await db
      .select()
      .from(schema.agentCapabilityRequests)
      .where(gte(schema.agentCapabilityRequests.createdAt, started))
      .orderBy(schema.agentCapabilityRequests.createdAt);
    assert.equal(stored.length, 4);
    assert.equal(stored[0]?.groupKey, stored[1]?.groupKey);
    assert.notEqual(stored[2]?.groupKey, stored[0]?.groupKey);
    assert.equal(stored[3]?.groupKey, "feedback");
    assert.equal(stored[3]?.callerKey, `u:${member.id}`);
    assert.deepEqual(
      stored[0]?.suggested,
      answer.closestTools.map((tool) => tool.name),
    );
    await mcpAnalytics.posthog.flush();
    const missingEvent = sent.find(
      (event) =>
        event.event === "$mcp_missing_capability" &&
        event.properties?.goal === goal,
    );
    assert.ok(missingEvent);
    assert.equal(missingEvent.properties?.$process_person_profile, false);
    assert.ok(
      sent.some(
        (event) =>
          event.event === "$mcp_feedback" && event.properties?.rating === 4,
      ),
    );
    assert.ok(
      sent.some(
        (event) =>
          event.event === "$mcp_tool_call" &&
          event.properties?.$mcp_tool_name === "get_more_tools",
      ),
    );

    // A name no tool has joins Missing.
    const madeUp = `create_page_${suffix}`;
    reply = await call(madeUp, { title: "Spring" });
    assert.equal(reply.result?.isError ?? true, true);

    let missing = await adminGet<McpMissingList>(
      `${base}/missing?range=24h`,
      admin.cookie,
    );
    const pageGroup = missing.groups.find(
      (group) => group.key === stored[0]?.groupKey,
    );
    assert.equal(pageGroup?.kind, "request");
    assert.equal(pageGroup?.count, 2);
    assert.equal(pageGroup?.callers, 1);
    assert.equal(pageGroup?.status, "open");
    assert.equal(pageGroup?.examples.length, 2);
    const unknown = missing.groups.find(
      (group) => group.key === `tool:${madeUp}`,
    );
    assert.equal(unknown?.kind, "unknown_tool");
    assert.equal(unknown?.label, madeUp);
    assert.equal(unknown?.count, 1);
    assert.ok(missing.groups.every((group) => group.key !== "feedback"));
    assert.ok(missing.feedback.ratings >= 1);
    assert.ok(
      missing.feedback.notes.some(
        (note) => note.note === "The page tools are clear.",
      ),
    );

    // An admin marks them: built names a tool that exists; open takes the
    // mark away; a group nobody asked for is 404. Audited.
    const mark = (key: string, body: unknown) =>
      request("PATCH", `${base}/missing/${encodeURIComponent(key)}`, {
        headers: { cookie: admin.cookie },
        body,
      });
    assert.equal(
      (
        await mark(`tool:${madeUp}`, {
          status: "built",
          builtTool: "no_such_tool",
        })
      ).status,
      400,
    );
    assert.equal(
      (await mark(`tool:${madeUp}`, { status: "planned", builtTool: echo }))
        .status,
      400,
    );
    assert.equal((await mark("r:nothing", { status: "planned" })).status, 404);
    response = await mark(`tool:${madeUp}`, {
      status: "built",
      builtTool: echo,
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).builtTool, echo);
    response = await mark(stored[2]?.groupKey ?? "", { status: "wont_do" });
    assert.equal(response.status, 200);
    missing = await adminGet<McpMissingList>(
      `${base}/missing?range=24h`,
      admin.cookie,
    );
    assert.equal(
      missing.groups.find((group) => group.key === `tool:${madeUp}`)?.status,
      "built",
    );
    assert.equal(
      missing.groups.find((group) => group.key === stored[2]?.groupKey)?.status,
      "wont_do",
    );
    response = await mark(`tool:${madeUp}`, { status: "open" });
    assert.equal((await response.json()).status, "open");
    const marks = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "mcp_analytics.capability_updated"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(marks.length, 3);
    assert.deepEqual(
      marks.find(
        (entry) => (entry.details as { status?: string })?.status === "built",
      )?.details,
      {
        key: `tool:${madeUp}`,
        status: "built",
        builtTool: echo,
      },
    );

    // get_mcp_usage says the same, the callers' words marked as theirs.
    reply = await call(
      "get_mcp_usage",
      { range: "24h" },
      { cookie: admin.cookie },
    );
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    const usage = reply.result?.structuredContent as {
      intents: { clusters: { intent: unknown; calls: number }[] };
      missing: {
        groups: { wanted: unknown; requests: number; kind: string }[];
      };
    };
    assert.ok(
      usage.intents.clusters.some(
        (each) =>
          JSON.stringify(each.intent) ===
          JSON.stringify({ callerSupplied: cluster?.label }),
      ),
    );
    assert.ok(
      usage.missing.groups.some(
        (group) =>
          group.kind === "request" &&
          group.requests === 2 &&
          typeof group.wanted === "object",
      ),
    );

    // Twenty an hour from one caller.
    const visitorKey = callerKeyOf(null, ip, secret);
    await db.insert(schema.agentCapabilityRequests).values(
      Array.from({ length: 17 }, (_, n) => ({
        id: `intent-test-${suffix}-${n}`,
        groupKey: "feedback",
        rating: 3,
        suggested: [],
        callerKey: visitorKey,
        createdAt: new Date(),
      })),
    );
    reply = await call("request_capability", { rating: 2 });
    assert.equal(reply.result?.isError, true);
    assert.match(JSON.stringify(reply), /20 requests an hour/);

    // A deleted account: its requests go, its calls' intents too.
    await call(
      echo,
      { text: "five", context: "Renewing a plan" },
      { cookie: member.cookie },
    );
    await forgetMcpCaller(db, member.id);
    const left = await db
      .select()
      .from(schema.agentCapabilityRequests)
      .where(eq(schema.agentCapabilityRequests.callerKey, `u:${member.id}`));
    assert.equal(left.length, 0);
    rows = await echoCalls();
    assert.equal(rows.at(-1)?.intent, null);

    // The upkeep: requests past 90 days go, and their group's mark.
    const old = new Date(Date.now() - 91 * 86_400_000);
    await db.insert(schema.agentCapabilityRequests).values({
      id: `intent-test-old-${suffix}`,
      groupKey: `r:intent-test-old-${suffix}`,
      wanted: "Something long ago",
      suggested: [],
      createdAt: old,
    });
    await db.insert(schema.agentCapabilityGroups).values({
      key: `r:intent-test-old-${suffix}`,
      status: "planned",
    });
    await mcpAnalytics.prune();
    assert.equal(
      (
        await db
          .select()
          .from(schema.agentCapabilityRequests)
          .where(
            eq(schema.agentCapabilityRequests.id, `intent-test-old-${suffix}`),
          )
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.agentCapabilityGroups)
          .where(
            eq(schema.agentCapabilityGroups.key, `r:intent-test-old-${suffix}`),
          )
      ).length,
      0,
    );

    // A real request never joins the sample activity's group, which the
    // demo login reads whole.
    const sampleKey = `r:sample_mcp_test_${suffix}`;
    const sampleWanted = `Export every order as a spreadsheet ${suffix}`;
    await db.insert(schema.agentCapabilityRequests).values({
      id: `sample_mcp_test_${suffix}`,
      groupKey: sampleKey,
      wanted: sampleWanted,
      suggested: [],
      createdAt: new Date(),
    });
    reply = await call(
      "request_capability",
      { wanted: sampleWanted },
      { cookie: member.cookie },
    );
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    const [real] = await db
      .select()
      .from(schema.agentCapabilityRequests)
      .where(eq(schema.agentCapabilityRequests.callerKey, `u:${member.id}`));
    assert.ok(real?.groupKey.startsWith("r:"));
    assert.notEqual(real?.groupKey, sampleKey);
  } finally {
    await db
      .delete(schema.mcpAnalyticsSettings)
      .where(eq(schema.mcpAnalyticsSettings.id, "mcp"));
    await db
      .delete(schema.agentToolCalls)
      .where(gte(schema.agentToolCalls.createdAt, started));
    await db
      .delete(schema.agentCapabilityRequests)
      .where(gte(schema.agentCapabilityRequests.createdAt, started));
    await db
      .delete(schema.agentCapabilityRequests)
      .where(like(schema.agentCapabilityRequests.id, "intent-test-%"));
    await db
      .delete(schema.agentCapabilityGroups)
      .where(gte(schema.agentCapabilityGroups.updatedAt, started));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
