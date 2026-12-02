import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import type { DevelopersOverview } from "@repo/contracts";
import { and, createDatabase, eq, gte, inArray, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import {
  defineTool as defineStarterTool,
  noInput,
} from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  defineApp,
  defineTool,
  ToolError,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

// PRD 105, part C1: agent tools registered in apps/server/src/app/index.ts
// are listed and called over MCP (cookie, personal access token) and the
// tools API, with the built-ins' audience checks, settings, input
// validation, call log, audit and error shape.

type Rpc = {
  result?: {
    tools?: { name: string; annotations: { readOnlyHint: boolean } }[];
    isError?: boolean;
    structuredContent?: Record<string, unknown> & {
      error?: { code: string; message: string };
    };
    content?: { type: string; text: string }[];
  };
  error?: { code: number; message: string };
};

const names = {
  whoami: "app_probe_whoami",
  report: "app_probe_report",
  note: "app_probe_note",
  broken: "app_probe_broken",
};

test("tools in code are served over MCP with the built-ins' auth", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 60_000,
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
  const started = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const ip = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const notes: { text: string; by: string }[] = [];

  const definition = defineApp({
    tools: [
      defineTool({
        name: names.whoami,
        title: "Who am I",
        description: "The signed-in caller, as the tool sees them.",
        audience: "user",
        input: noInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: (_input, ctx) => ({
          id: ctx.user.id,
          role: ctx.user.role,
          organizationId: ctx.organizationId,
        }),
      }),
      defineTool({
        name: names.report,
        title: "Report",
        description: "Counts sign-ups since a day.",
        audience: "admin",
        input: z
          .object({ days: z.number().int().min(1).max(31).default(7) })
          .strict(),
        annotations: { readOnlyHint: true, destructiveHint: false },
        async run({ days }, ctx) {
          const since = new Date(Date.now() - days * 86_400_000);
          const total = await ctx.db.$count(
            schema.user,
            gte(schema.user.createdAt, since),
          );
          return { days, total };
        },
      }),
      defineTool({
        name: names.note,
        title: "Write a note",
        description: "Writes a note.",
        audience: "admin",
        input: z.object({ text: z.string().min(1).max(40) }).strict(),
        annotations: { readOnlyHint: false, destructiveHint: false },
        run({ text }, ctx) {
          if (text === "taken") throw new ToolError("CONFLICT", "Taken");
          notes.push({ text, by: ctx.user.id });
          return { saved: text };
        },
      }),
      defineTool({
        name: names.broken,
        title: "Broken",
        description: "Always throws.",
        audience: "admin",
        input: noInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
        run() {
          throw new Error(`database password is hunter2 (${suffix})`);
        },
      }),
    ],
  });
  const appEvents = createAppEvents(db, { app: definition });
  const auth = createAuth(db, env, analytics);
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
  );

  const cleanup = async () => {
    const tools = Object.values(names);
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, tools));
    await db
      .delete(schema.agentToolProposals)
      .where(inArray(schema.agentToolProposals.tool, tools));
  };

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
    // A personal access token, made while a member (viewers can't make one).
    const key = await token(cookie);
    if (role !== "user") {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
      // Admin changes need a passkey sign-in in the last 15 minutes.
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, id));
    }
    return { cookie, id, key };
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
  async function token(cookie: string) {
    const response = await request("POST", "/api/auth/api-key/create", {
      headers: { cookie, origin: env.APP_ORIGIN },
      body: { name: "Claude Code" },
    });
    assert.equal(response.status, 200, await response.clone().text());
    return ((await response.json()) as { key: string }).key;
  }
  let rpcId = 0;
  /** An MCP request, as a personal access token, a cookie or nobody. */
  async function mcp(
    method: string,
    params: unknown,
    who: { token?: string; cookie?: string } = {},
  ) {
    const response = await request("POST", "/api/mcp", {
      headers: {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
        ...(who.token ? { authorization: `Bearer ${who.token}` } : {}),
        ...(who.cookie ? { cookie: who.cookie } : {}),
      },
      body: { jsonrpc: "2.0", id: ++rpcId, method, params },
    });
    return {
      status: response.status,
      body: (await response.json()) as Rpc,
    };
  }
  const listed = async (who: { token?: string; cookie?: string }) => {
    const reply = await mcp("tools/list", {}, who);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return (reply.body.result?.tools ?? []).map((tool) => tool.name);
  };
  const callTool = async (
    name: string,
    input: unknown,
    who: { token?: string; cookie?: string } = {},
  ) => {
    const reply = await mcp("tools/call", { name, arguments: input }, who);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return reply.body;
  };
  const errorOf = (reply: Rpc) => {
    assert.equal(reply.result?.isError, true, JSON.stringify(reply));
    return reply.result?.structuredContent?.error;
  };

  try {
    await cleanup();
    const member = await account("app-tools-member");
    const viewer = await account("app-tools-viewer", "viewer");
    const admin = await account("app-tools-admin", "admin");
    const memberToken = member.key;
    const viewerToken = viewer.key;
    const adminToken = admin.key;

    // Listed by audience, beside the built-ins; the writer is off until an
    // admin turns it on, as the built-in writers are.
    const anonymous = await listed({});
    assert.ok(anonymous.includes("get_pricing"));
    assert.ok(!anonymous.some((name) => name.startsWith("app_probe_")));
    const asMember = await listed({ token: memberToken });
    assert.ok(asMember.includes("get_my_account"));
    assert.ok(asMember.includes(names.whoami));
    assert.ok(!asMember.includes(names.report));
    const asViewer = await listed({ token: viewerToken });
    assert.ok(asViewer.includes(names.report));
    const asAdmin = await listed({ token: adminToken });
    for (const name of [names.whoami, names.report, names.broken])
      assert.ok(asAdmin.includes(name), name);
    assert.ok(!asAdmin.includes(names.note));
    assert.ok(asAdmin.includes("get_admin_overview"));
    // WebMCP registers what the tools API lists, by the session's cookie.
    const browser = await request("GET", "/api/agent/tools", {
      headers: { cookie: admin.cookie },
    });
    const browserTools = (
      (await browser.json()) as { tools: { name: string }[] }
    ).tools.map((tool) => tool.name);
    assert.ok(browserTools.includes(names.report));

    // Called as the token's user.
    let reply = await callTool(names.whoami, {}, { token: memberToken });
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    assert.deepEqual(reply.result?.structuredContent, {
      id: member.id,
      role: "user",
      organizationId: null,
    });
    reply = await callTool(names.report, { days: 2 }, { token: adminToken });
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    assert.equal(reply.result?.structuredContent?.days, 2);
    assert.ok(Number(reply.result?.structuredContent?.total) >= 3);
    reply = await callTool(names.report, {}, { cookie: viewer.cookie });
    assert.equal(reply.result?.structuredContent?.days, 7, "the default");

    // Refused like the built-ins: 401 with no token, 403 for the wrong role.
    assert.equal(
      errorOf(await callTool(names.whoami, {}))?.code,
      "UNAUTHORIZED",
    );
    assert.equal(
      errorOf(await callTool(names.report, {}))?.code,
      "UNAUTHORIZED",
    );
    assert.deepEqual(
      errorOf(await callTool(names.report, {}, { token: memberToken })),
      { code: "FORBIDDEN", message: "Only admins can use this tool" },
    );
    let api = await request("POST", `/api/agent/tools/${names.report}`, {
      body: { input: {} },
    });
    assert.equal(api.status, 401);
    api = await request("POST", `/api/agent/tools/${names.report}`, {
      headers: { cookie: member.cookie },
      body: { input: {} },
    });
    assert.equal(api.status, 403);
    // A token that doesn't work is refused before any tool.
    const bad = await mcp("tools/list", {}, { token: `${adminToken}x` });
    assert.equal(bad.status, 401);

    // zod checks the input before the tool runs.
    assert.deepEqual(
      errorOf(
        await callTool(names.report, { days: 90 }, { token: adminToken }),
      ),
      {
        code: "INVALID_INPUT",
        message: "days: Too big: expected number to be <=31",
      },
    );
    const extra = errorOf(
      await callTool(
        names.report,
        { days: 1, drop: true },
        { token: adminToken },
      ),
    );
    assert.equal(extra?.code, "INVALID_INPUT");

    // A tool that throws answers in the built-ins' shape, without its
    // message or stack.
    reply = await callTool(names.broken, {}, { token: adminToken });
    assert.deepEqual(errorOf(reply), {
      code: "INTERNAL_ERROR",
      message: "The tool could not complete",
    });
    assert.ok(!JSON.stringify(reply).includes("hunter2"));
    assert.ok(!JSON.stringify(reply).includes(".ts:"));
    api = await request("POST", `/api/agent/tools/${names.broken}`, {
      headers: { cookie: admin.cookie },
      body: { input: {} },
    });
    assert.equal(api.status, 500);
    const apiText = await api.text();
    assert.ok(!apiText.includes("hunter2"));
    assert.equal(
      (JSON.parse(apiText) as { error: { code: string } }).error.code,
      "INTERNAL_ERROR",
    );

    // A writer: unknown until an admin turns it on (and viewers can't).
    reply = await mcp(
      "tools/call",
      { name: names.note, arguments: { text: "hi" } },
      { token: adminToken },
    ).then((each) => each.body);
    assert.match(reply.error?.message ?? "", /Unknown tool/);
    const turnOn = await request(
      "PATCH",
      `/api/admin/agent-tools/${names.note}`,
      { headers: { cookie: admin.cookie }, body: { mode: "on" } },
    );
    assert.equal(turnOn.status, 200, await turnOn.clone().text());
    assert.ok((await listed({ token: adminToken })).includes(names.note));
    assert.ok(!(await listed({ token: viewerToken })).includes(names.note));
    assert.equal(
      errorOf(
        await callTool(names.note, { text: "hi" }, { token: viewerToken }),
      )?.code,
      "FORBIDDEN",
    );
    reply = await callTool(
      names.note,
      { text: "hello" },
      { token: adminToken },
    );
    assert.equal(reply.result?.isError, false, JSON.stringify(reply));
    assert.deepEqual(notes, [{ text: "hello", by: admin.id }]);
    assert.deepEqual(
      errorOf(
        await callTool(names.note, { text: "taken" }, { token: adminToken }),
      ),
      { code: "CONFLICT", message: "Taken" },
    );

    // The write is in the audit log, like a built-in's.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "agent_tool.called"),
          eq(schema.auditLog.targetId, names.note),
        ),
      );
    assert.equal(audited.length, 1);
    assert.equal(audited[0]?.details.source, "mcp");

    // Waiting for approval works as for a built-in writer.
    const approval = await request(
      "PATCH",
      `/api/admin/agent-tools/${names.note}`,
      { headers: { cookie: admin.cookie }, body: { mode: "approval" } },
    );
    assert.equal(approval.status, 200, await approval.clone().text());
    reply = await callTool(
      names.note,
      { text: "later" },
      { token: adminToken },
    );
    const proposalId = reply.result?.structuredContent?.proposalId;
    assert.equal(typeof proposalId, "string", JSON.stringify(reply));
    assert.equal(notes.length, 1, "nothing written before approval");
    const approved = await request(
      "POST",
      `/api/admin/agent-tools/proposals/${proposalId}/approve`,
      { headers: { cookie: admin.cookie, origin: env.APP_ORIGIN } },
    );
    assert.equal(approved.status, 200, await approved.clone().text());
    assert.deepEqual(notes.at(-1), { text: "later", by: admin.id });

    // Every call is logged, with its outcome and never its input.
    const logged = await db
      .select()
      .from(schema.agentToolCalls)
      .where(
        and(
          inArray(schema.agentToolCalls.tool, Object.values(names)),
          gte(schema.agentToolCalls.createdAt, started),
        ),
      );
    const of = (tool: string) => logged.filter((row) => row.tool === tool);
    assert.ok(
      of(names.whoami).some((row) => row.ok && row.userId === member.id),
    );
    assert.ok(
      of(names.report).some(
        (row) =>
          !row.ok && row.errorCode === "FORBIDDEN" && row.source === "mcp",
      ),
    );
    assert.ok(
      of(names.report).some(
        (row) => !row.ok && row.errorCode === "INVALID_INPUT",
      ),
    );
    assert.ok(
      of(names.broken).every(
        (row) => !row.ok && row.errorCode === "INTERNAL_ERROR",
      ),
    );
    assert.ok(!JSON.stringify(logged).includes("hello"));

    // Admin → Developers lists them, for viewers too.
    const overview = await request("GET", "/api/admin/developers/hooks", {
      headers: { cookie: viewer.cookie },
    });
    assert.equal(overview.status, 200);
    const { tools } = (await overview.json()) as DevelopersOverview;
    assert.deepEqual(
      tools.map((tool) => [tool.name, tool.audience, tool.writes]),
      [
        [names.broken, "admin", false],
        [names.note, "admin", true],
        [names.report, "admin", false],
        [names.whoami, "user", false],
      ],
    );
    assert.equal(
      (
        await request("GET", "/api/admin/developers/hooks", {
          headers: { cookie: member.cookie },
        })
      ).status,
      403,
    );

    // A tool named like a starter tool stops the server starting.
    assert.throws(
      () =>
        createAgentTools(db, { appEvents } as unknown as AgentToolServices, {
          tools: [
            defineStarterTool({
              name: names.report,
              title: "Clash",
              description: "A starter tool with an app_ name",
              audience: "public",
              input: noInput,
              annotations: { readOnlyHint: true, destructiveHint: false },
              handler: async () => ({}),
            }),
          ],
        }),
      /Tools: "app_probe_report" in apps\/server\/src\/app\/index.ts has the same name as one of the starter's agent tools/,
    );
  } finally {
    await cleanup();
    await db
      .delete(schema.agentToolCalls)
      .where(inArray(schema.agentToolCalls.tool, Object.values(names)));
    if (users.length) {
      await db
        .delete(schema.apikey)
        .where(inArray(schema.apikey.referenceId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await appEvents.drain(1_000);
    await pool.end();
  }
});
