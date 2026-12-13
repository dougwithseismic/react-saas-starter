import assert from "node:assert/strict";
import test from "node:test";
import { appToolPrefix, entitlementsFor } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import pino from "pino";
import { z } from "zod";
import type { Logger } from "../../src/lib/logger.js";
import {
  appTools,
  asAgentTool,
  UnsettledWrite,
} from "../../src/modules/agent-tools/app-tools.js";
import {
  AgentToolFailure,
  createRegistry,
  defineTool as defineStarterTool,
  noInput,
} from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";
import { recentSignUps } from "../../src/modules/hooks/examples.js";
import {
  callAppTool,
  defineApp,
  defineTool,
  type Tool,
  ToolError,
} from "../../src/modules/hooks/index.js";

// PRD 105, part C1: agent tools registered in apps/server/src/app/index.ts.
// Serving them over MCP with the built-ins' auth is tested against a
// database in tests/integration/app-tools.test.ts.

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = { readOnlyHint: false, destructiveHint: false } as const;

const echo = defineTool({
  name: "app_echo",
  title: "Echo",
  description: "Says back what it's given, with who asked.",
  audience: "user",
  input: z.object({ text: z.string().max(10) }).strict(),
  annotations: readOnly,
  run: ({ text }, ctx) => ({
    text,
    user: ctx.user.id,
    role: ctx.user.role,
    organizationId: ctx.organizationId,
  }),
});

test("the example tool refuses the wrong callers and bad input", async () => {
  const app = defineApp({ tools: [recentSignUps] });
  const name = "app_recent_sign_ups";
  assert.deepEqual(await callAppTool(app, name, {}, { user: null }), {
    ok: false,
    code: "UNAUTHORIZED",
    message: "Sign in to use this tool",
    status: 401,
  });
  const member = await callAppTool(app, name, {}, { user: { role: "user" } });
  assert.equal(!member.ok && member.status, 403);
  const tooFar = await callAppTool(
    app,
    name,
    { days: 90 },
    { user: { role: "admin" } },
  );
  assert.equal(!tooFar.ok && tooFar.code, "INVALID_INPUT");
  assert.match(!tooFar.ok ? tooFar.message : "", /^days: /);
});

test("defineApp asks for the app_ prefix, so no tool can shadow the starter's", () => {
  const named = (name: string) =>
    defineTool({ ...echo, name } as unknown as Tool);
  for (const name of ["get_pricing", "list_hooks", "echo", "App_echo", "app_"])
    assert.throws(
      () => defineApp({ tools: [named(name)] }),
      /Tools: name each tool app_ and then snake_case.*keeps your tools apart from the starter's/,
      name,
    );
  assert.throws(
    () => defineApp({ tools: [echo, named("app_echo")] }),
    /two tools are named "app_echo"/,
  );
  assert.throws(
    () => defineApp({ tools: [{ ...echo, input: z.string() } as Tool] }),
    /needs a zod object as its input/,
  );
  assert.throws(
    () =>
      defineApp({
        tools: [{ ...echo, annotations: {} } as unknown as Tool],
      }),
    /needs annotations/,
  );
  assert.throws(
    () => defineApp({ tools: [{ ...echo, audience: "staff" } as never] }),
    /needs an audience/,
  );
  assert.throws(
    () => defineApp({ tools: [{ ...echo, timeoutMs: 10 }] }),
    /timeoutMs between/,
  );
  assert.throws(
    () => defineApp({ tools: [{ ...echo, run: undefined } as never] }),
    /no function to run/,
  );
  // A signed-out caller's write couldn't be audited.
  assert.throws(
    () =>
      defineApp({
        tools: [{ ...echo, audience: "public", annotations: writes }],
      }),
    /Tools: "app_echo" writes, so it can't have the "public" audience/,
  );
  defineApp({ tools: [{ ...echo, audience: "public" }] });
  const app = defineApp({ tools: [echo] });
  assert.equal(app.tool("app_echo")?.timeoutMs, 30_000);
});

test("no starter tool starts with app_, and a clash fails at start-up", () => {
  const starter = createRegistry(startingTools({} as AgentToolServices)).all;
  assert.deepEqual(
    starter.filter((tool) => tool.name.startsWith(appToolPrefix)),
    [],
  );
  const builtIn = defineStarterTool({
    name: "app_echo",
    title: "Echo",
    description: "A starter tool breaking the rule",
    audience: "public",
    input: noInput,
    annotations: readOnly,
    handler: async () => ({}),
  });
  const app = defineApp({ tools: [echo] });
  assert.throws(
    () => appTools(app, { db: {} as never }, [builtIn]),
    /Tools: "app_echo" in apps\/server\/src\/app\/index.ts has the same name as one of the starter's agent tools/,
  );
  const served = appTools(app, { db: {} as never }, starter);
  assert.deepEqual(
    served.map((tool) => [tool.name, tool.audience]),
    [["app_echo", "user"]],
  );
  // Served as the registry checks the starter's.
  createRegistry([...starter, ...served]);
});

test("callAppTool runs a tool as a fake user, with the real checks", async () => {
  const failing = defineTool({
    name: "app_failing",
    title: "Fails",
    description: "Refuses, throws or hangs, by its input.",
    audience: "admin",
    input: z
      .object({ how: z.enum(["refuse", "throw", "hang", "plan"]) })
      .strict(),
    annotations: writes,
    timeoutMs: 1_000,
    async run({ how }, ctx) {
      if (how === "refuse") throw new ToolError("NOT_FOUND", "No such thing");
      if (how === "throw") throw new Error("secret detail at line 3");
      if (how === "plan") return ctx.requireEntitlement("apiAccess");
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    },
  });
  const app = defineApp({ tools: [echo, failing] });

  const asMember = await callAppTool(
    app,
    "app_echo",
    { text: "hi" },
    { user: { id: "u_1" }, organizationId: "org_1" },
  );
  assert.deepEqual(asMember, {
    ok: true,
    result: { text: "hi", user: "u_1", role: "user", organizationId: "org_1" },
  });
  const unknownKey = await callAppTool(app, "app_echo", { text: "hi", x: 1 });
  assert.equal(!unknownKey.ok && unknownKey.code, "INVALID_INPUT");
  await assert.rejects(
    () => callAppTool(app, "app_missing"),
    /No tool is called "app_missing"/,
  );

  const admin = { user: { role: "admin" } };
  assert.deepEqual(
    await callAppTool(app, "app_failing", { how: "refuse" }, admin),
    { ok: false, code: "NOT_FOUND", message: "No such thing", status: 404 },
  );
  // Anything else rejects in a test, with the real error.
  await assert.rejects(
    () => callAppTool(app, "app_failing", { how: "throw" }, admin),
    /secret detail/,
  );
  // A writer past its time limit may still finish: no blind retry.
  const slow = await callAppTool(app, "app_failing", { how: "hang" }, admin);
  assert.equal(!slow.ok && slow.code, "OUTCOME_UNKNOWN");
  assert.equal(!slow.ok && slow.status, 504);
  assert.match(!slow.ok ? slow.message : "", /Check before calling it again/);
  // Viewers only read.
  const viewer = await callAppTool(
    app,
    "app_failing",
    { how: "refuse" },
    { user: { role: "viewer" } },
  );
  assert.equal(!viewer.ok && viewer.status, 403);
  // requireEntitlement needs an active organisation first.
  const noOrganization = await callAppTool(
    app,
    "app_failing",
    { how: "plan" },
    { ...admin, entitlements: async () => entitlementsFor("team") },
  );
  assert.deepEqual(noOrganization, {
    ok: false,
    code: "FORBIDDEN",
    message: "Choose an organisation first",
    status: 403,
  });
});

/** A logger that keeps what it's told. */
function capture() {
  const lines: { level: number; msg: string; appTool?: string }[] = [];
  const logger = pino(
    {},
    { write: (line: string) => lines.push(JSON.parse(line)) },
  ) as unknown as Logger;
  return { lines, logger };
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("past its time limit, a reader says try again and a writer says the outcome is unknown", async () => {
  let finish: "succeed" | "fail" = "succeed";
  const slow = (name: string, annotations: typeof readOnly | typeof writes) =>
    defineTool({
      name,
      title: "Slow",
      description: "Ends after its time limit.",
      audience: "user",
      input: noInput,
      annotations,
      timeoutMs: 1_000,
      async run() {
        await sleep(1_200);
        if (finish === "fail") throw new Error("late failure detail");
        return { done: true };
      },
    });
  const app = defineApp({
    tools: [slow("app_slow_read", readOnly), slow("app_slow_write", writes)],
  });
  const { lines, logger } = capture();
  const call = (name: string) =>
    asAgentTool(app.tool(name) as never, { db: {} as never, logger })
      .handler(
        {},
        { session: null as never, headers: new Headers(), auditAlso() {} },
      )
      .then(
        () => assert.fail("it should fail"),
        (error: unknown) => error,
      );

  const read = await call("app_slow_read");
  assert.ok(read instanceof AgentToolFailure);
  assert.equal(read.code, "TOOL_ERROR");
  assert.equal(read.status, 503);
  assert.match(read.message, /try again shortly/);

  // A late success is logged, and `wrote` tells the registry to audit it.
  const write = await call("app_slow_write");
  assert.ok(write instanceof UnsettledWrite);
  assert.equal(write.code, "OUTCOME_UNKNOWN");
  assert.equal(write.status, 504);
  assert.match(
    write.message,
    /may still finish.*Check before calling it again/,
  );
  assert.equal(await write.wrote, true);
  assert.ok(
    lines.some(
      (line) =>
        line.appTool === "app_slow_write" &&
        /finished after its time limit/.test(line.msg),
    ),
  );

  // A late failure is logged and wrote nothing.
  finish = "fail";
  const failed = await call("app_slow_write");
  assert.ok(failed instanceof UnsettledWrite);
  assert.equal(await failed.wrote, false);
  const late = lines.find((line) =>
    /failed after its time limit/.test(line.msg),
  );
  assert.equal(late?.level, 50);
  assert.match(JSON.stringify(late), /late failure detail/);
});

test("only a ToolError's message reaches the agent; anything else is INTERNAL_ERROR, logged once", async () => {
  const thrower = (
    name: string,
    run: () => unknown,
    annotations: typeof readOnly | typeof writes = readOnly,
  ) =>
    defineTool({
      name,
      title: "Throws",
      description: "Fails one way or another.",
      audience: "user",
      input: noInput,
      annotations,
      run,
    });
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  const app = defineApp({
    tools: [
      thrower("app_http", () => {
        throw new HTTPException(409, { message: "secret conflict detail" });
      }),
      thrower("app_bigint", () => ({ count: 10n })),
      thrower("app_circular", () => circular),
      thrower("app_bigint_write", () => ({ count: 10n }), writes),
      thrower("app_refuse", () => {
        throw new ToolError("CONFLICT", "Already done");
      }),
    ],
  });
  const { lines, logger } = capture();
  const call = (name: string) =>
    asAgentTool(app.tool(name) as never, { db: {} as never, logger })
      .handler(
        {},
        { session: null as never, headers: new Headers(), auditAlso() {} },
      )
      .then(
        () => assert.fail("it should fail"),
        (error: unknown) => error,
      );
  const generic = { code: "INTERNAL_ERROR", status: 500 };
  for (const name of ["app_http", "app_bigint", "app_circular"]) {
    const failure = await call(name);
    assert.ok(failure instanceof AgentToolFailure, name);
    assert.deepEqual(
      { code: failure.code, status: failure.status },
      generic,
      name,
    );
    assert.equal(failure.message, "The tool could not complete", name);
    assert.equal(
      lines.filter((line) => line.appTool === name).length,
      1,
      `${name} is logged once`,
    );
  }
  assert.match(
    lines.find((line) => line.appTool === "app_bigint")?.msg ?? "",
    /result that can't be sent as JSON/,
  );
  // A writer whose result can't be sent still wrote: audited, not retried.
  const wrote = await call("app_bigint_write");
  assert.ok(wrote instanceof UnsettledWrite);
  assert.equal(wrote.code, "INTERNAL_ERROR");
  assert.equal(wrote.message, "The tool ran, but its result couldn't be sent");
  assert.equal(await wrote.wrote, true);
  const refused = await call("app_refuse");
  assert.ok(refused instanceof ToolError);
  assert.equal(refused.message, "Already done");
  assert.equal(
    lines.filter((line) => line.appTool === "app_refuse").length,
    0,
    "a refusal isn't an error",
  );

  // In a test, callAppTool shows the real error instead.
  await assert.rejects(
    () => callAppTool(app, "app_http"),
    (error: unknown) =>
      error instanceof HTTPException &&
      error.message === "secret conflict detail",
  );
  await assert.rejects(() => callAppTool(app, "app_bigint"), /BigInt/);
});
