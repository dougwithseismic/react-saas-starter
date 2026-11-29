import assert from "node:assert/strict";
import test from "node:test";
import type { AgentToolDescriptor } from "@repo/contracts";
import { z } from "zod";
import {
  callResult,
  handleMcp,
  type McpHandlers,
  modernVersion,
  rpcErrors,
  supportedVersions,
} from "../../src/modules/agent-tools/mcp.js";
import {
  audienceOf,
  canUse,
  createRegistry,
  defineTool,
  inputJsonSchema,
  noInput,
  windowCounter,
} from "../../src/modules/agent-tools/registry.js";
import type { CallOutcome } from "../../src/modules/agent-tools/service.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";

/** A field of a JSON-RPC reply body, for asserting on. */
function field(reply: { body: Record<string, unknown> | null }, key: string) {
  return reply.body === null ? undefined : reply.body[key];
}

const readOnly = { readOnlyHint: true, destructiveHint: false };
const tool = (name: string, input: z.ZodType = noInput) =>
  defineTool({
    name,
    title: name,
    description: name,
    audience: "public",
    input,
    annotations: readOnly,
    handler: async () => ({}),
  });

test("tool inputs are served as JSON Schema objects", () => {
  assert.deepEqual(inputJsonSchema(noInput), {
    type: "object",
    properties: {},
    additionalProperties: false,
  });
  const schema = inputJsonSchema(
    z
      .object({
        experimentId: z.string().min(1).describe("The experiment's id"),
        action: z.enum(["start", "pause"]),
        note: z.string().optional(),
      })
      .strict(),
  );
  assert.equal(schema.type, "object");
  assert.equal(schema.$schema, undefined);
  assert.deepEqual(schema.required, ["experimentId", "action"]);
  assert.deepEqual(
    (schema.properties as Record<string, { enum?: string[] }>).action?.enum,
    ["start", "pause"],
  );
  assert.equal(
    (schema.properties as Record<string, { description?: string }>).experimentId
      ?.description,
    "The experiment's id",
  );
});

test("the registry refuses bad names, duplicates and non-object inputs", () => {
  assert.throws(() => createRegistry([tool("Bad-Name")]), /snake_case/);
  assert.throws(() => createRegistry([tool("a_b"), tool("a_b")]), /twice/);
  assert.throws(
    () => createRegistry([tool("strings", z.string())]),
    /object input/,
  );
  const registry = createRegistry([tool("b_tool"), tool("a_tool")]);
  assert.deepEqual(
    registry.all.map((entry) => entry.name),
    ["a_tool", "b_tool"],
  );
});

test("the starting tools are valid, and only the writers are off by default", () => {
  const registry = createRegistry(startingTools({} as AgentToolServices));
  const names = registry.all.map((entry) => entry.name);
  for (const expected of [
    "list_site_pages",
    "get_pricing",
    "get_affiliate_terms",
    "get_my_account",
    "get_my_subscription",
    "get_my_affiliate_summary",
    "get_admin_overview",
    "get_experiments_dashboard",
    "get_experiment_results",
    "list_affiliate_applications",
    "decide_affiliate_application",
    "set_experiment_status",
    "get_page_text",
    "save_page_translation",
    "list_handbook_pages",
    "read_handbook_page",
    "search_handbook",
  ])
    assert.ok(names.includes(expected), expected);
  const writers = registry.all
    .filter((entry) => !entry.annotations.readOnlyHint)
    .map((entry) => entry.name);
  assert.deepEqual(writers.sort(), [
    "create_experiment",
    "decide_affiliate_application",
    "save_page_translation",
    "set_experiment_status",
    "show_variant_to_audience",
  ]);
  for (const name of writers)
    assert.equal(registry.get(name)?.audience, "admin");
});

test("agents translate pages through two tools; the server calls no model", async () => {
  const saved: unknown[][] = [];
  const services = {
    pages: {
      languages: async () => ({ defaultLanguage: "en", languages: ["fr"] }),
      list: async () => [
        { id: "p1", slug: "pricing", title: "Pricing" },
        { id: "h1", slug: "site-header", title: "Header" },
      ],
    },
    translations: {
      text: async () => ({
        translation: null,
        baseUpdatedAt: null,
        fields: [
          {
            key: "@title",
            label: "Page title",
            text: "Pricing",
            translated: null,
          },
        ],
      }),
      saveText: async (...args: unknown[]) => {
        saved.push(args);
        return { pageId: "p1", language: "fr", status: "draft" };
      },
    },
  } as unknown as AgentToolServices;
  const registry = createRegistry(startingTools(services));
  const read = registry.get("get_page_text");
  const save = registry.get("save_page_translation");
  assert.ok(read && save);
  assert.equal(read.audience, "admin");
  assert.equal(read.annotations.readOnlyHint, true);
  assert.equal(save.audience, "admin");
  assert.equal(save.annotations.readOnlyHint, false);
  const context = {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never;
  // By address, a language prefix allowed; the header needs its id.
  const text = (await read.handler(
    read.input.parse({ path: "/fr/pricing", language: "fr" }),
    context,
  )) as Record<string, unknown>;
  assert.deepEqual(text.page, { id: "p1", title: "Pricing", path: "/pricing" });
  assert.deepEqual(text.language, { code: "fr", name: "French" });
  assert.deepEqual(text.siteLanguages, [{ code: "fr", name: "French" }]);
  assert.equal(text.baseUpdatedAt, null);
  assert.match(String(text.instructions), /brand/);
  assert.equal(
    (
      (await read.handler(
        read.input.parse({ pageId: "h1", language: "fr" }),
        context,
      )) as { page: { path: string | null } }
    ).page.path,
    null,
  );
  await assert.rejects(
    read.handler(read.input.parse({ path: "/nope", language: "fr" }), context),
    /no page at that address/,
  );
  assert.equal(read.input.safeParse({ language: "fr" }).success, false);
  // Saving hands the fields and the concurrency token to the service, which
  // writes the draft only.
  const result = (await save.handler(
    save.input.parse({
      pageId: "p1",
      language: "fr",
      fields: [{ key: "@title", text: "Tarifs" }],
      baseUpdatedAt: null,
    }),
    context,
  )) as { message: string; editor: string };
  assert.deepEqual(saved, [
    ["admin-1", "p1", "fr", [{ key: "@title", text: "Tarifs" }], null],
  ]);
  assert.match(result.message, /Nothing is published/);
  assert.equal(result.editor, "/admin/pages/p1/edit?language=fr");
  assert.equal(
    save.input.safeParse({
      pageId: "p1",
      language: "fr",
      fields: [],
      baseUpdatedAt: null,
    }).success,
    false,
  );
});

test("audiences nest: admins can use user tools, users public ones", () => {
  assert.equal(audienceOf(null), "public");
  const session = (role: string | null) =>
    ({ user: { role } }) as unknown as Parameters<typeof audienceOf>[0];
  assert.equal(audienceOf(session("user")), "user");
  assert.equal(audienceOf(session(null)), "user");
  assert.equal(audienceOf(session("admin")), "admin");
  assert.ok(canUse("admin", "user"));
  assert.ok(canUse("user", "public"));
  assert.ok(!canUse("user", "admin"));
  assert.ok(!canUse("public", "user"));
});

test("the window counter limits per key and resets each window", () => {
  let now = 0;
  const counter = windowCounter({ limit: 2, windowMs: 1000 }, () => now);
  assert.equal(counter.take("a"), null);
  assert.equal(counter.take("a"), null);
  assert.equal(counter.take("a"), 1);
  assert.equal(counter.take("b"), null);
  now = 1000;
  assert.equal(counter.take("a"), null);
});

const descriptor: AgentToolDescriptor = {
  name: "get_pricing",
  title: "Get pricing",
  description: "Plans",
  audience: "public",
  inputSchema: { type: "object", properties: {} },
  annotations: readOnly,
};
function handlers(outcome: CallOutcome = { ok: true, result: { a: 1 } }) {
  const calls: { name: string; input: unknown }[] = [];
  const value: McpHandlers & { calls: typeof calls } = {
    signedIn: false,
    calls,
    list: async () => [descriptor],
    call: async (name, input) => {
      calls.push({ name, input });
      return outcome;
    },
  };
  return value;
}
const rpc = (message: unknown) => JSON.stringify(message);
const modern = (method: string, extra: Record<string, string> = {}) =>
  new Headers({
    "mcp-protocol-version": modernVersion,
    "mcp-method": method,
    ...extra,
  });
const meta = {
  "io.modelcontextprotocol/protocolVersion": modernVersion,
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("MCP framing: parse errors, batches, notifications and responses", async () => {
  const none = new Headers();
  let reply = await handleMcp("{nope", none, handlers());
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.parse,
  );
  reply = await handleMcp(rpc([{ jsonrpc: "2.0", id: 1 }]), none, handlers());
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.invalidRequest,
  );
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", method: "notifications/initialized" }),
    none,
    handlers(),
  );
  assert.deepEqual(reply, { status: 202, body: null });
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 9, result: {} }),
    none,
    handlers(),
  );
  assert.deepEqual(reply, { status: 202, body: null });
  reply = await handleMcp(
    rpc({ jsonrpc: "1.0", id: 1, method: "ping" }),
    none,
    handlers(),
  );
  assert.equal(reply.status, 400);
});

test("MCP initialize negotiates a legacy version", async () => {
  const none = new Headers();
  const init = (protocolVersion: string) =>
    handleMcp(
      rpc({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion, capabilities: {}, clientInfo: {} },
      }),
      none,
      handlers(),
    );
  let reply = await init("2025-06-18");
  const result = field(reply, "result") as Record<string, unknown>;
  assert.equal(reply.status, 200);
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.deepEqual(result.capabilities, { tools: { listChanged: false } });
  assert.equal((result.serverInfo as { name: string }).name.length > 0, true);
  reply = await init("1999-01-01");
  assert.equal(
    (field(reply, "result") as { protocolVersion: string }).protocolVersion,
    "2025-11-25",
  );
  // Legacy clients get tools without resultType and 200 for unknown methods.
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    new Headers({ "mcp-protocol-version": "2025-11-25" }),
    handlers(),
  );
  assert.equal(reply.status, 200);
  const list = field(reply, "result") as Record<string, unknown>;
  assert.equal(list.resultType, undefined);
  assert.equal((list.tools as { name: string }[])[0]?.name, "get_pricing");
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 3, method: "resources/list" }),
    none,
    handlers(),
  );
  assert.equal(reply.status, 200);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.methodNotFound,
  );
});

test("MCP 2026-07-28 requests are checked against their headers", async () => {
  let reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    new Headers({ "mcp-protocol-version": "2030-01-01" }),
    handlers(),
  );
  assert.equal(reply.status, 400);
  const unsupported = field(reply, "error") as {
    code: number;
    data: { supported: string[]; requested: string };
  };
  assert.equal(unsupported.code, rpcErrors.unsupportedVersion);
  assert.deepEqual(unsupported.data.supported, supportedVersions);
  assert.equal(unsupported.data.requested, "2030-01-01");

  // _meta without the header.
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    new Headers(),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );
  // The header without _meta.
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    modern("tools/list"),
    handlers(),
  );
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.invalidParams,
  );
  // Mcp-Method and Mcp-Name must match the body.
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    modern("tools/call"),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { _meta: meta, name: "get_pricing", arguments: {} },
    }),
    modern("tools/call", { "mcp-name": "other" }),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );

  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: { _meta: meta },
    }),
    modern("tools/list"),
    handlers(),
  );
  assert.equal(reply.status, 200);
  const list = field(reply, "result") as Record<string, unknown>;
  assert.equal(list.resultType, "complete");
  assert.equal(list.ttlMs, 0);
  assert.equal(list.cacheScope, "public");
  const listed = (list.tools as Record<string, unknown>[])[0];
  assert.deepEqual(listed?.annotations, {
    title: "Get pricing",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });

  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 3,
      method: "server/discover",
      params: { _meta: meta },
    }),
    modern("server/discover"),
    handlers(),
  );
  const discover = field(reply, "result") as Record<string, unknown>;
  assert.equal(discover.resultType, "complete");
  assert.deepEqual(discover.supportedVersions, supportedVersions);

  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 4, method: "nope", params: { _meta: meta } }),
    modern("nope"),
    handlers(),
  );
  assert.equal(reply.status, 404);
});

test("MCP tools/call returns results, tool errors and unknown tools", async () => {
  const call = (name: string, outcome?: CallOutcome) => {
    const h = handlers(outcome);
    return handleMcp(
      rpc({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { _meta: meta, name, arguments: { x: 1 } },
      }),
      modern("tools/call", { "mcp-name": name }),
      h,
    ).then((reply) => ({ reply, h }));
  };
  let { reply, h } = await call("get_pricing");
  const result = field(reply, "result") as Record<string, unknown>;
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { a: 1 });
  assert.deepEqual(result.content, [{ type: "text", text: '{"a":1}' }]);
  assert.deepEqual(h.calls, [{ name: "get_pricing", input: { x: 1 } }]);

  ({ reply } = await call("get_my_account", {
    ok: false,
    code: "UNAUTHORIZED",
    message: "Sign in to use this tool",
    status: 401,
  }));
  const failed = field(reply, "result") as Record<string, unknown>;
  assert.equal(failed.isError, true);
  assert.deepEqual(failed.structuredContent, {
    error: { code: "UNAUTHORIZED", message: "Sign in to use this tool" },
  });

  ({ reply } = await call("missing", {
    ok: false,
    code: "NOT_FOUND",
    message: "No such tool",
    status: 404,
    missing: true,
  }));
  assert.equal(
    (field(reply, "error") as { code: number; message: string }).message,
    "Unknown tool: missing",
  );
  // A 404 from inside a tool is a tool error, not an unknown tool.
  ({ reply } = await call("get_experiment_results", {
    ok: false,
    code: "NOT_FOUND",
    message: "No such experiment",
    status: 404,
  }));
  assert.equal((field(reply, "result") as { isError: boolean }).isError, true);

  assert.deepEqual(callResult({ ok: true, result: [1, 2] }).structuredContent, {
    result: [1, 2],
  });
});
