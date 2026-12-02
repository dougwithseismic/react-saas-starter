import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import {
  type AgentProposal,
  type DevelopersOverview,
  entitlementsFor,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, gte, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import pino from "pino";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Logger } from "../../src/lib/logger.js";
import {
  defineTool as defineStarterTool,
  noInput,
} from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import {
  createAuth,
  personalTokenHeaders,
} from "../../src/modules/auth/auth.js";
import {
  defineApp,
  defineTool,
  ToolError,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

// PRD 105, part C1: agent tools registered in apps/server/src/app/index.ts
// are listed and called over MCP (cookie, personal access token) and the
// tools API, with the built-ins' audience checks, settings, input
// validation, call log, audit and error shape; they act in an organisation
// the caller still belongs to, an approved call runs as the person who
// asked, in the organisation they asked from, and a writer past its time
// limit says its outcome is unknown.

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
  plan: "app_probe_plan",
  memberNote: "app_probe_member_note",
  slow: "app_probe_slow",
  http: "app_probe_http",
  bigint: "app_probe_bigint",
};
const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = { readOnlyHint: false, destructiveHint: false } as const;

/** A logger that keeps what it's told. */
function capture() {
  const lines: { level: number; msg: string; appTool?: string }[] = [];
  const logger = pino(
    {},
    { write: (line: string) => lines.push(JSON.parse(line)) },
  ) as unknown as Logger;
  return { lines, logger };
}

/** Waits for `check` to hold, for up to five seconds. */
async function until(check: () => Promise<boolean>, what: string) {
  for (let tries = 0; tries < 50; tries++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out waiting for ${what}`);
}

test("tools in code are served over MCP with the built-ins' auth", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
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
  // Where each member's note was written.
  const placed: { text: string; organizationId: string | null }[] = [];
  const orgs = [`org_probe_a_${suffix}`, `org_probe_b_${suffix}`];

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
      defineTool({
        name: names.plan,
        title: "Plan",
        description: "The caller's organisation, if its plan has API access.",
        audience: "user",
        input: noInput,
        annotations: readOnly,
        async run(_input, ctx) {
          const checked = await ctx.requireEntitlement("apiAccess");
          return {
            organizationId: ctx.organizationId,
            checked: checked.organizationId,
          };
        },
      }),
      defineTool({
        name: names.memberNote,
        title: "Write a member's note",
        description: "Writes a note for whoever's signed in.",
        audience: "user",
        input: z.object({ text: z.string().min(1).max(40) }).strict(),
        annotations: writes,
        run({ text }, ctx) {
          notes.push({ text, by: ctx.user.id });
          placed.push({ text, organizationId: ctx.organizationId });
          return { saved: text };
        },
      }),
      defineTool({
        name: names.slow,
        title: "Slow write",
        description: "Writes a note after its time limit.",
        audience: "admin",
        input: z.object({ text: z.string().min(1).max(40) }).strict(),
        annotations: writes,
        timeoutMs: 1_000,
        async run({ text }, ctx) {
          await new Promise((resolve) => setTimeout(resolve, 1_300));
          notes.push({ text, by: ctx.user.id });
          return { saved: text };
        },
      }),
      defineTool({
        name: names.http,
        title: "HTTP refusal",
        description: "Throws an HTTPException with a 4xx status.",
        audience: "admin",
        input: noInput,
        annotations: readOnly,
        run() {
          throw new HTTPException(409, {
            message: `secret conflict ${suffix}`,
          });
        },
      }),
      defineTool({
        name: names.bigint,
        title: "BigInt",
        description: "Returns what JSON can't hold.",
        audience: "admin",
        input: noInput,
        annotations: readOnly,
        run: () => ({ count: 10n }),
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

    // A buyer's tool waiting for approval runs as the person who asked,
    // checked again when it's approved; the audit names both.
    const setMode = async (name: string, mode: string) => {
      const response = await request(
        "PATCH",
        `/api/admin/agent-tools/${name}`,
        {
          headers: { cookie: admin.cookie },
          body: { mode },
        },
      );
      assert.equal(response.status, 200, await response.clone().text());
    };
    const propose = async (name: string, input: unknown, key: string) => {
      const proposed = await callTool(name, input, { token: key });
      const id = proposed.result?.structuredContent?.proposalId;
      assert.equal(typeof id, "string", JSON.stringify(proposed));
      return String(id);
    };
    const approve = async (id: string) => {
      const response = await request(
        "POST",
        `/api/admin/agent-tools/proposals/${id}/approve`,
        { headers: { cookie: admin.cookie, origin: env.APP_ORIGIN } },
      );
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json()) as AgentProposal;
    };
    await setMode(names.memberNote, "approval");
    let decided = await approve(
      await propose(names.memberNote, { text: "asked" }, memberToken),
    );
    assert.equal(decided.status, "approved");
    assert.deepEqual(notes.at(-1), { text: "asked", by: member.id });
    const [asked] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "agent_tool.called"),
          eq(schema.auditLog.targetId, names.memberNote),
          gte(schema.auditLog.createdAt, started),
        ),
      );
    assert.equal(asked?.actorId, member.id);
    assert.deepEqual(asked?.details.approvedBy, {
      id: admin.id,
      email: `app-tools-admin-${suffix}@example.com`,
    });

    // Someone banned since, or no longer allowed the tool, fails cleanly.
    const banned = await account("app-tools-banned");
    const bannedProposal = await propose(
      names.memberNote,
      { text: "banned" },
      banned.key,
    );
    await db
      .update(schema.user)
      .set({ banned: true })
      .where(eq(schema.user.id, banned.id));
    decided = await approve(bannedProposal);
    assert.equal(decided.status, "failed");
    assert.deepEqual(decided.error, {
      code: "FORBIDDEN",
      message: "The person who asked no longer has access, so it didn't run",
    });
    const demoted = await account("app-tools-demoted", "admin");
    const demotedProposal = await propose(
      names.note,
      { text: "demoted" },
      demoted.key,
    );
    await db
      .update(schema.user)
      .set({ role: "user" })
      .where(eq(schema.user.id, demoted.id));
    decided = await approve(demotedProposal);
    assert.equal(decided.status, "failed");
    assert.equal(
      decided.error?.message,
      "The person who asked can't use this tool any more (Only admins can use this tool), so it didn't run",
    );
    assert.ok(!notes.some((note) => ["banned", "demoted"].includes(note.text)));

    // A writer past its time limit may still finish: its outcome is
    // unknown, so the agent mustn't retry blindly. It's audited when it
    // lands, and a proposal records the outcome as unknown, not failed.
    await setMode(names.slow, "on");
    const unknown = errorOf(
      await callTool(names.slow, { text: "slow mcp" }, { token: adminToken }),
    );
    assert.equal(unknown?.code, "OUTCOME_UNKNOWN");
    assert.match(
      unknown?.message ?? "",
      /may still finish.*Check before calling it again/,
    );
    api = await request("POST", `/api/agent/tools/${names.slow}`, {
      headers: { cookie: admin.cookie },
      body: { input: { text: "slow api" } },
    });
    assert.equal(api.status, 504);
    await setMode(names.slow, "approval");
    decided = await approve(
      await propose(names.slow, { text: "slow proposal" }, adminToken),
    );
    assert.equal(decided.status, "unknown");
    assert.equal(decided.error?.code, "OUTCOME_UNKNOWN");
    const slowAudited = () =>
      db.$count(
        schema.auditLog,
        and(
          eq(schema.auditLog.action, "agent_tool.called"),
          eq(schema.auditLog.targetId, names.slow),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    await until(
      async () =>
        notes.filter((note) => note.text.startsWith("slow ")).length === 3 &&
        (await slowAudited()) === 3,
      "the slow writes to land and be audited",
    );

    // An HTTPException is a throw like any other: no message for the agent.
    reply = await callTool(names.http, {}, { token: adminToken });
    assert.deepEqual(errorOf(reply), {
      code: "INTERNAL_ERROR",
      message: "The tool could not complete",
    });
    assert.ok(!JSON.stringify(reply).includes("secret conflict"));
    // A result JSON can't hold fails as the tool's call, not as a 500 later.
    assert.deepEqual(
      errorOf(await callTool(names.bigint, {}, { token: adminToken })),
      { code: "INTERNAL_ERROR", message: "The tool could not complete" },
    );
    api = await request("POST", `/api/agent/tools/${names.bigint}`, {
      headers: { cookie: admin.cookie },
      body: { input: {} },
    });
    assert.equal(api.status, 500);
    assert.equal(
      ((await api.json()) as { error: { code: string } }).error.code,
      "INTERNAL_ERROR",
    );
    // Each is logged once, by the tool, and not again by the registry.
    const { lines, logger } = capture();
    const logging = createAgentTools(
      db,
      { appEvents } as unknown as AgentToolServices,
      { tools: [], logger },
    );
    const adminSession = await auth.api.getSession({
      headers: personalTokenHeaders(adminToken, new Headers()),
    });
    for (const name of [names.http, names.bigint, names.broken])
      assert.equal(
        (
          await logging.call(
            { session: adminSession, headers: new Headers(), ip },
            name,
            {},
            "mcp",
          )
        ).ok,
        false,
      );
    const where = "An agent tool in apps/server/src/app/index.ts";
    assert.deepEqual(
      lines
        .filter((line) => line.level >= 50)
        .map((line) => [line.appTool, line.msg]),
      [
        [names.http, `${where} threw`],
        [names.bigint, `${where} returned a result that can't be sent as JSON`],
        [names.broken, `${where} threw`],
      ],
    );

    // The organisation a tool acts in is one the caller still belongs to.
    // A token's session has no active one, so it's their first.
    await db.insert(schema.organization).values(
      orgs.map((id, index) => ({
        id,
        name: `Probe ${index}`,
        slug: `probe-${index}-${suffix}`,
      })),
    );
    await db.insert(schema.member).values({
      id: `mem_probe_a_${suffix}`,
      organizationId: orgs[0] as string,
      userId: member.id,
      createdAt: new Date(Date.now() - 60_000),
    });
    reply = await callTool(names.whoami, {}, { token: memberToken });
    assert.equal(reply.result?.structuredContent?.organizationId, orgs[0]);
    const team = createAgentTools(
      db,
      {
        appEvents,
        billing: { entitlements: async () => entitlementsFor("team") },
      } as unknown as AgentToolServices,
      { tools: [] },
    );
    const viaToken = await auth.api.getSession({
      headers: personalTokenHeaders(memberToken, new Headers()),
    });
    assert.equal(viaToken?.session.activeOrganizationId ?? null, null);
    const plan = async (session: typeof viaToken) =>
      team.call({ session, headers: new Headers(), ip }, names.plan, {}, "mcp");
    assert.deepEqual(await plan(viaToken), {
      ok: true,
      result: { organizationId: orgs[0], checked: orgs[0] },
    });
    // Removed from A elsewhere, A stays active on their other sessions;
    // the tool gets the organisation they're still in, then none.
    await db.insert(schema.member).values({
      id: `mem_probe_b_${suffix}`,
      organizationId: orgs[1] as string,
      userId: member.id,
    });
    await db
      .update(schema.session)
      .set({ activeOrganizationId: orgs[0] })
      .where(eq(schema.session.userId, member.id));
    const organizationOf = async () =>
      (await callTool(names.whoami, {}, { cookie: member.cookie })).result
        ?.structuredContent?.organizationId;
    assert.equal(await organizationOf(), orgs[0], "a member of both");
    await db
      .delete(schema.member)
      .where(eq(schema.member.id, `mem_probe_a_${suffix}`));
    const viaCookie = () =>
      auth.api.getSession({ headers: new Headers({ cookie: member.cookie }) });
    const stale = await viaCookie();
    assert.equal(stale?.session.activeOrganizationId, orgs[0]);
    assert.equal(await organizationOf(), orgs[1]);
    assert.deepEqual(await plan(stale), {
      ok: true,
      result: { organizationId: orgs[1], checked: orgs[1] },
    });
    await db
      .delete(schema.member)
      .where(eq(schema.member.id, `mem_probe_b_${suffix}`));
    assert.equal(await organizationOf(), null);
    assert.deepEqual(await plan(await viaCookie()), {
      ok: false,
      code: "FORBIDDEN",
      message: "Choose an organisation first",
      status: 403,
    });

    // An approved call runs in the organisation it was asked from, not the
    // one they joined first or the one they've switched to since, and its
    // audit entry names it, with the address and browser they asked from.
    await db.insert(schema.member).values([
      {
        id: `mem_probe_a_${suffix}`,
        organizationId: orgs[0] as string,
        userId: member.id,
        createdAt: new Date(Date.now() - 60_000),
      },
      {
        id: `mem_probe_b_${suffix}`,
        organizationId: orgs[1] as string,
        userId: member.id,
      },
    ]);
    const switchTo = (organizationId: string) =>
      db
        .update(schema.session)
        .set({ activeOrganizationId: organizationId })
        .where(eq(schema.session.userId, member.id));
    const askerIp = `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
    const askerAgent = `Probe agent ${suffix}`;
    const askFrom = async (text: string) => {
      const asked = await request(
        "POST",
        `/api/agent/tools/${names.memberNote}`,
        {
          headers: {
            cookie: member.cookie,
            [CLIENT_IP_HEADER]: askerIp,
            "user-agent": askerAgent,
          },
          body: { input: { text } },
        },
      );
      assert.equal(asked.status, 200, await asked.clone().text());
      const { result } = (await asked.json()) as {
        result: { proposalId: string };
      };
      return result.proposalId;
    };
    await switchTo(orgs[1] as string);
    const fromB = await askFrom("from b");
    await switchTo(orgs[0] as string);
    decided = await approve(fromB);
    assert.equal(decided.status, "approved", JSON.stringify(decided));
    assert.deepEqual(placed.at(-1), {
      text: "from b",
      organizationId: orgs[1],
    });
    const [ranInB] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "agent_tool.called"),
          eq(schema.auditLog.targetId, names.memberNote),
          eq(schema.auditLog.actorId, member.id),
          gte(schema.auditLog.createdAt, started),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.equal(ranInB?.organizationId, orgs[1]);
    assert.equal(ranInB?.ipAddress, askerIp);
    assert.equal(ranInB?.userAgent, askerAgent);
    assert.equal(
      (ranInB?.details.approvedBy as { id: string } | undefined)?.id,
      admin.id,
    );
    // Asked for over a token (no active organisation, so their first) by a
    // client that sent no browser: the entry has none, and the approving
    // admin's isn't put in its place.
    const overToken = await propose(
      names.memberNote,
      { text: "over a token" },
      memberToken,
    );
    const [kept] = await db
      .select()
      .from(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.id, overToken));
    assert.equal(kept?.organizationId, orgs[0]);
    assert.equal(kept?.ipAddress, ip);
    assert.equal(kept?.userAgent, null);
    const fromBrowser = await request(
      "POST",
      `/api/admin/agent-tools/proposals/${overToken}/approve`,
      {
        headers: {
          cookie: admin.cookie,
          origin: env.APP_ORIGIN,
          "user-agent": `Admin browser ${suffix}`,
        },
      },
    );
    assert.equal(fromBrowser.status, 200, await fromBrowser.clone().text());
    decided = (await fromBrowser.json()) as AgentProposal;
    assert.equal(decided.status, "approved", JSON.stringify(decided));
    assert.deepEqual(placed.at(-1), {
      text: "over a token",
      organizationId: orgs[0],
    });
    const [ranInA] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "agent_tool.called"),
          eq(schema.auditLog.targetId, names.memberNote),
          eq(schema.auditLog.actorId, member.id),
          gte(schema.auditLog.createdAt, started),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.equal(ranInA?.organizationId, orgs[0]);
    assert.equal(ranInA?.userAgent, null);

    // Removed from that organisation before approval, it doesn't run in
    // another one: it's refused, and the approval's own entry says so.
    await switchTo(orgs[1] as string);
    const leaving = await askFrom("left b");
    await db
      .delete(schema.member)
      .where(eq(schema.member.id, `mem_probe_b_${suffix}`));
    decided = await approve(leaving);
    assert.equal(decided.status, "failed");
    assert.deepEqual(decided.error, {
      code: "FORBIDDEN",
      message:
        "The person who asked is no longer a member of the organisation they asked from, so it didn't run",
    });
    assert.ok(!placed.some((note) => note.text === "left b"));
    const [refusal] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "agent_proposal.approved"),
          eq(schema.auditLog.targetId, leaving),
        ),
      );
    assert.equal(refusal?.actorId, admin.id);
    assert.equal(refusal?.details.status, "failed");
    assert.equal(refusal?.details.errorCode, "FORBIDDEN");
    await db
      .delete(schema.member)
      .where(eq(schema.member.id, `mem_probe_a_${suffix}`));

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
        [names.bigint, "admin", false],
        [names.broken, "admin", false],
        [names.http, "admin", false],
        [names.memberNote, "user", true],
        [names.note, "admin", true],
        [names.plan, "user", false],
        [names.report, "admin", false],
        [names.slow, "admin", true],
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
      .delete(schema.organization)
      .where(inArray(schema.organization.id, orgs));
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
