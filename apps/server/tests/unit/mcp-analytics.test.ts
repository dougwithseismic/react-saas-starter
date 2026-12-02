import assert from "node:assert/strict";
import test from "node:test";
import {
  adminHarness,
  detectHarness,
  errorTypeOf,
  productOf,
  unknownHarness,
  webMcpHarness,
} from "@repo/contracts";
import { defineApp, type PostHogEvent } from "../../src/modules/hooks/index.js";
import {
  callerKeyOf,
  clientOf,
} from "../../src/modules/mcp-analytics/client.js";
import {
  addHistogram,
  bucketOf,
  emptyHistogram,
  percentileOf,
} from "../../src/modules/mcp-analytics/histogram.js";
import {
  createPostHogSender,
  type PostHogClient,
} from "../../src/modules/mcp-analytics/posthog.js";
import {
  argKeysOf,
  captureJson,
  redactMessage,
  redactText,
} from "../../src/modules/mcp-analytics/redact.js";
import { windowOf } from "../../src/modules/mcp-analytics/report.js";
import { dayOf } from "../../src/modules/mcp-analytics/rollups.js";
import { createSessions } from "../../src/modules/mcp-analytics/sessions.js";

test("the harness table reads client names and user agents, and never guesses", () => {
  const cases: [Parameters<typeof detectHarness>[0], string][] = [
    [{ clientName: "claude-code" }, "Claude Code"],
    [{ userAgent: "claude-code/2.1.3 (cli)" }, "Claude Code"],
    [{ clientName: "claude-ai" }, "Claude Desktop"],
    [{ clientName: "Anthropic/ClaudeAI" }, "Claude.ai"],
    [{ userAgent: "Claude-User" }, "Claude.ai"],
    [{ clientName: "cursor-vscode" }, "Cursor"],
    [{ userAgent: "Cursor/2.3.1 (darwin arm64)" }, "Cursor"],
    [{ clientName: "Visual Studio Code" }, "VS Code"],
    [{ clientName: "Visual Studio Code - Insiders" }, "VS Code"],
    [{ clientName: "windsurf-client" }, "Windsurf"],
    [{ userAgent: "openai-mcp/1.0.0 (ChatGPT; +https://x)" }, "ChatGPT"],
    // The name says OpenAI, the user agent narrows it to ChatGPT.
    [
      {
        clientName: "openai-mcp",
        userAgent: "openai-mcp/1.0.0 (ChatGPT)",
      },
      "ChatGPT",
    ],
    [{ clientName: "openai-mcp" }, "OpenAI"],
    [{ clientName: "codex-mcp-client" }, "Codex"],
    [{ userAgent: "codex_cli_rs/0.50.0" }, "Codex"],
    [{ clientName: "gemini-cli-mcp-client" }, "Gemini CLI"],
    [{ clientName: "goose" }, "Goose"],
    [{ clientName: "Zed" }, "Zed"],
    [{ clientName: "Cline" }, "Cline"],
    [{ clientName: "Roo Code" }, "Roo Code"],
    [{ clientName: "continue-client" }, "Continue"],
    [{ clientName: "LM Studio" }, "LM Studio"],
    [{ clientName: "mcp-inspector" }, "MCP Inspector"],
    // The client name wins over the user agent.
    [{ clientName: "cursor", userAgent: "node" }, "Cursor"],
    // Not in the table: the name it gave, never a guess.
    [{ clientName: "my-agent" }, "Other (my-agent)"],
    [{ userAgent: "python-httpx/0.28.1" }, "Other (python-httpx)"],
    [{ userAgent: "curl/8.7.1" }, "Other (curl)"],
    // Near misses aren't matched.
    [{ clientName: "claude-code-fork" }, "Other (claude-code-fork)"],
    [{ clientName: "not cursor" }, "Other (not cursor)"],
    [{}, unknownHarness],
    [{ clientName: "  ", userAgent: "" }, unknownHarness],
    // The site's own clients say who they are.
    [{ agentClient: "webmcp", userAgent: "Mozilla/5.0" }, webMcpHarness],
    [{ agentClient: "admin", clientName: "cursor" }, adminHarness],
    [{ agentClient: "something" }, unknownHarness],
  ];
  for (const [signals, harness] of cases)
    assert.equal(detectHarness(signals), harness, JSON.stringify(signals));
  assert.deepEqual(productOf("Cursor/2.3.1 (darwin)"), {
    name: "Cursor",
    version: "2.3.1",
  });
  assert.deepEqual(productOf("Mozilla/5.0 (Macintosh)"), {
    name: "Browser",
    version: null,
  });
  assert.equal(productOf(""), null);
  // Control characters never reach the log.
  assert.equal(
    detectHarness({ clientName: "bad\u0000\nname" }),
    "Other (bad name)",
  );
});

test("a call's client comes from _meta, initialize or the user agent", () => {
  const headers = new Headers({ "user-agent": "node" });
  let client = clientOf(headers, {
    method: "tools/call",
    protocolVersion: "2026-07-28",
    clientInfo: { name: "claude-code", version: "2.1.3" },
    meta: { "com.anthropic/session": "conv-1" },
  });
  assert.equal(client.harness, "Claude Code");
  assert.equal(client.clientName, "claude-code");
  assert.equal(client.clientVersion, "2.1.3");
  assert.equal(client.protocolVersion, "2026-07-28");
  assert.equal(client.conversationId, "conv-1");
  assert.equal(client.conversationSource, "client_metadata");
  // Another harness's key isn't read.
  client = clientOf(headers, {
    method: "tools/call",
    protocolVersion: null,
    clientInfo: { name: "cursor", version: "2.3" },
    meta: { "com.anthropic/session": "conv-1" },
  });
  assert.equal(client.harness, "Cursor");
  assert.equal(client.conversationId, null);
  // The transport's session id wins.
  client = clientOf(
    new Headers({ "user-agent": "Cursor/2.3.1", "mcp-session-id": "abc" }),
    {
      method: "tools/call",
      protocolVersion: null,
      clientInfo: null,
      meta: { "gen_ai.conversation.id": "conv-2" },
    },
  );
  assert.equal(client.harness, "Cursor");
  assert.equal(client.clientVersion, "2.3.1");
  assert.equal(client.conversationId, "abc");
  assert.equal(client.conversationSource, "transport");
  // A conversation id that isn't printable ASCII up to 128 is ignored.
  client = clientOf(new Headers({ "mcp-session-id": "x".repeat(129) }));
  assert.equal(client.conversationId, null);
  assert.equal(client.harness, unknownHarness);
  assert.equal(client.clientName, null);
  // The site's own clients are named by the REST route, never by a header.
  assert.equal(
    clientOf(new Headers({ "x-agent-client": "admin" })).harness,
    unknownHarness,
  );
  assert.equal(clientOf(new Headers(), null, "webmcp").harness, webMcpHarness);

  // A visitor's key is a keyed hash, never the address.
  const key = callerKeyOf(null, "203.0.113.9", "secret-one");
  assert.match(key, /^n:[a-f0-9]{24}$/);
  assert.ok(!key.includes("203.0.113.9"));
  assert.equal(key, callerKeyOf(null, "203.0.113.9", "secret-one"));
  assert.notEqual(key, callerKeyOf(null, "203.0.113.9", "secret-two"));
  assert.notEqual(key, callerKeyOf(null, "203.0.113.10", "secret-one"));
});

test("errors are typed, timeouts included", () => {
  assert.equal(
    errorTypeOf({ code: "NOT_FOUND", missing: true }),
    "unknown_tool",
  );
  assert.equal(errorTypeOf({ code: "NOT_FOUND" }), "not_found");
  assert.equal(errorTypeOf({ code: "UNAUTHORIZED" }), "forbidden");
  assert.equal(errorTypeOf({ code: "FORBIDDEN" }), "forbidden");
  assert.equal(errorTypeOf({ code: "INVALID_INPUT" }), "invalid_input");
  assert.equal(
    errorTypeOf({ code: "OUTCOME_UNKNOWN", status: 504 }),
    "timeout",
  );
  assert.equal(
    errorTypeOf({
      code: "TOOL_ERROR",
      status: 503,
      message: "The tool didn't answer within its time limit",
    }),
    "timeout",
  );
  assert.equal(
    errorTypeOf({ code: "TOOL_ERROR", status: 503, message: "Not set up" }),
    "tool_error",
  );
  assert.equal(errorTypeOf({ code: "INTERNAL_ERROR" }), "internal_error");
});

test("redaction takes out tokens, passwords, emails and phone numbers", () => {
  const text = redactText(
    "Bearer abc.def-ghi sk_live_1234567890abcdef ada@example.com +44 20 7946 0958 eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl",
  );
  assert.equal(text, "Bearer [token] [token] [email] [phone] [token]");
  // Dates, short numbers and slugs stay.
  assert.equal(
    redactText(
      "2026-12-02 10:00:00, 42 items, how-to-price-a-saas-product-for-teams",
    ),
    "2026-12-02 10:00:00, 42 items, how-to-price-a-saas-product-for-teams",
  );
  assert.equal(redactText("a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7"), "[token]");
  assert.equal(redactMessage(null), null);
  assert.equal(redactMessage("x".repeat(900))?.length, 500);

  const captured = JSON.parse(
    captureJson({
      title: "Write to ada@example.com",
      password: "hunter2",
      apiKey: "plain",
      "x-auth-token": "plain",
      code: "123456",
      contactEmail: "ada@example.com",
      phone_number: "07700 900123",
      nested: { list: [{ secret: "s" }, "call +1 (415) 555-0100"] },
      count: 3,
    }) ?? "null",
  );
  assert.deepEqual(captured, {
    title: "Write to [email]",
    password: "[redacted]",
    apiKey: "[redacted]",
    "x-auth-token": "[redacted]",
    code: "[redacted]",
    contactEmail: "[email]",
    phone_number: "[phone]",
    nested: { list: [{ secret: "[redacted]" }, "call [phone]"] },
    count: 3,
  });
  // At most 2 KB, cut without splitting a character.
  const long = captureJson({ text: "é".repeat(3000) }) ?? "";
  assert.ok(Buffer.byteLength(long) <= 2048, String(Buffer.byteLength(long)));
  assert.ok(long.endsWith("…"));
  assert.ok(!long.includes("\ufffd"));
  assert.equal(captureJson(undefined), null);

  // Key names only, by default.
  assert.deepEqual(argKeysOf({ query: "x", limit: 2 }), ["query", "limit"]);
  assert.deepEqual(argKeysOf(["a"]), []);
  assert.deepEqual(argKeysOf(null), []);
  assert.equal(
    argKeysOf(
      Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i])),
    ).length,
    32,
  );
});

test("sessions: a conversation id, else calls under 30 minutes apart", async () => {
  let at = Date.parse("2026-12-02T10:00:00Z");
  const now = () => new Date(at);
  const lookups: string[] = [];
  let stored: string | null = null;
  const sessionFor = createSessions(async (callerKey, harness, since) => {
    lookups.push(`${callerKey}/${harness}/${since.toISOString()}`);
    return stored;
  }, now);

  // A conversation id is the session, the same for each call.
  const named = await sessionFor("u:1", "Claude Code", "conv-1");
  assert.match(named, /^c:[\w-]{22}$/);
  assert.equal(await sessionFor("u:1", "Claude Code", "conv-1"), named);
  assert.notEqual(await sessionFor("u:2", "Claude Code", "conv-1"), named);
  assert.equal(lookups.length, 0);

  // Calls at once share one session and one lookup.
  const [first, second] = await Promise.all([
    sessionFor("u:1", "Cursor", null),
    sessionFor("u:1", "Cursor", null),
  ]);
  assert.match(first, /^d:/);
  assert.equal(first, second);
  assert.equal(lookups.length, 1);
  assert.equal(lookups[0], "u:1/Cursor/2026-12-02T09:30:00.000Z");
  // 29 minutes later: the same session.
  at += 29 * 60_000;
  assert.equal(await sessionFor("u:1", "Cursor", null), first);
  // Another harness or caller is another session.
  assert.notEqual(await sessionFor("u:1", "Claude Code", null), first);
  assert.notEqual(await sessionFor("n:abc", "Cursor", null), first);
  // 30 minutes after the last call: a new one, unless the log knows one
  // (another server's call in between).
  at += 30 * 60_000;
  const third = await sessionFor("u:1", "Cursor", null);
  assert.notEqual(third, first);
  at += 31 * 60_000;
  stored = "d:from-the-log";
  assert.equal(await sessionFor("u:1", "Cursor", null), "d:from-the-log");
});

test("latency buckets and rollups give percentiles within a bucket", () => {
  assert.equal(bucketOf(0), 0);
  assert.equal(bucketOf(0.5), 0);
  assert.equal(bucketOf(1), 1);
  assert.equal(bucketOf(1_000_000_000), 61);
  const durations = Array.from({ length: 1000 }, (_, i) => i + 1);
  const histogram = emptyHistogram();
  for (const ms of durations)
    histogram[bucketOf(ms)] = (histogram[bucketOf(ms)] ?? 0) + 1;
  const p50 = percentileOf(histogram, 0.5) ?? 0;
  const p95 = percentileOf(histogram, 0.95) ?? 0;
  assert.ok(Math.abs(p50 - 500) / 500 < 0.13, `p50 ${p50}`);
  assert.ok(Math.abs(p95 - 950) / 950 < 0.13, `p95 ${p95}`);
  assert.equal(percentileOf(emptyHistogram(), 0.5), null);
  // Days add up bucket by bucket.
  const day = emptyHistogram();
  day[3] = 2;
  const total = addHistogram(addHistogram(emptyHistogram(), day), day);
  assert.equal(total[3], 4);

  // Ranges end now, in whole hours or UTC days, against the one before.
  const now = new Date("2026-12-02T10:30:00Z");
  const week = windowOf("7d", now);
  assert.equal(week.current.from.toISOString(), "2026-11-26T00:00:00.000Z");
  assert.equal(week.previous.from.toISOString(), "2026-11-19T00:00:00.000Z");
  assert.equal(week.previous.to.toISOString(), "2026-11-26T00:00:00.000Z");
  assert.equal(week.starts.length, 7);
  const day24 = windowOf("24h", now);
  assert.equal(day24.current.from.toISOString(), "2026-12-01T11:00:00.000Z");
  assert.equal(day24.starts.length, 24);
  assert.equal(dayOf(now), "2026-12-02");
});

function fakePostHog() {
  const sent: {
    event: string;
    distinctId: string;
    properties: Record<string, unknown>;
  }[] = [];
  const client: PostHogClient = {
    capture(message) {
      sent.push(message);
    },
  };
  return { sent, client };
}

const event = () => ({
  event: "$mcp_tool_call",
  distinctId: "u:1",
  properties: { $mcp_tool_name: "get_pricing" } as Record<string, unknown>,
});

test("PostHog: beforeSend may change, drop, throw or be slow; send never waits", async () => {
  const warnings: string[] = [];
  const logger = {
    warn: (...args: unknown[]) => {
      warnings.push(String(args[1]));
    },
  };

  // Changed: the changed event goes.
  let fake = fakePostHog();
  let sender = createPostHogSender({
    client: fake.client,
    logger,
    beforeSend: async (given) => ({
      ...given,
      properties: { ...given.properties, plan: "pro" },
    }),
  });
  sender.send(event());
  await sender.flush();
  assert.equal(fake.sent.length, 1);
  assert.equal(fake.sent[0]?.properties.plan, "pro");

  // Null: nothing goes.
  fake = fakePostHog();
  sender = createPostHogSender({
    client: fake.client,
    logger,
    beforeSend: () => null,
  });
  sender.send(event());
  await sender.flush();
  assert.equal(fake.sent.length, 0);

  // Throws: dropped, logged once, never the original.
  fake = fakePostHog();
  sender = createPostHogSender({
    client: fake.client,
    logger,
    beforeSend: () => {
      throw new Error("boom");
    },
  });
  sender.send(event());
  sender.send(event());
  await sender.flush();
  assert.equal(fake.sent.length, 0);
  assert.equal(warnings.filter((w) => w.includes("threw")).length, 1);

  // Slow: dropped after the limit.
  fake = fakePostHog();
  sender = createPostHogSender({
    client: fake.client,
    logger,
    timeoutMs: 20,
    beforeSend: (given) =>
      new Promise((resolve) => setTimeout(() => resolve(given), 200)),
  });
  sender.send(event());
  await sender.flush();
  assert.equal(fake.sent.length, 0);
  assert.equal(warnings.filter((w) => w.includes("longer than")).length, 1);

  // A capture that throws is swallowed.
  sender = createPostHogSender({
    client: {
      capture() {
        throw new Error("network");
      },
    },
    logger,
  });
  sender.send(event());
  await sender.flush();

  // Sending returns at once, before beforeSend runs.
  let ran = false;
  sender = createPostHogSender({
    client: fakePostHog().client,
    beforeSend: (given) => {
      ran = true;
      return given;
    },
  });
  sender.send(event());
  assert.equal(ran, false);
  await sender.flush();
  assert.equal(ran, true);

  // No client: nothing is queued.
  sender = createPostHogSender({ client: null });
  assert.equal(sender.enabled, false);
  sender.send(event());
  await sender.flush();

  // A full queue drops what doesn't fit, and says so once.
  fake = fakePostHog();
  warnings.length = 0;
  sender = createPostHogSender({ client: fake.client, logger });
  for (let n = 0; n < 1005; n++) sender.send(event());
  await sender.flush();
  assert.equal(fake.sent.length, 1000);
  assert.equal(warnings.filter((w) => w.includes("full")).length, 1);
});

test("defineApp takes analytics.beforeSend as a function only", () => {
  const beforeSend = (event: PostHogEvent) => event;
  assert.equal(
    defineApp({ analytics: { beforeSend } }).analytics.beforeSend,
    beforeSend,
  );
  assert.equal(defineApp().analytics.beforeSend, undefined);
  assert.throws(
    () =>
      defineApp({
        analytics: { beforeSend: "drop" as unknown as typeof beforeSend },
      }),
    /give beforeSend as a function/,
  );
});
