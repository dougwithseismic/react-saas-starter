import assert from "node:assert/strict";
import test from "node:test";
import { capabilityRequestSchema } from "@repo/contracts";
import { z } from "zod";
import {
  createRegistry,
  defineTool,
  describe,
  takeContext,
} from "../../src/modules/agent-tools/registry.js";
import { partBForAgents } from "../../src/modules/mcp-analytics/tools.js";
import {
  closestTools,
  clusterBy,
  commonest,
  intentClusters,
  likeness,
  stem,
  wordsOf,
} from "../../src/modules/mcp-analytics/wording.js";

// PRD 113, part B: telling alike wordings apart with no model, and the
// `context` argument offered on every tool and taken off before it runs.

test("stems meet two forms of a word, and leave short words alone", () => {
  for (const [a, b] of [
    ["pages", "page"],
    ["paging", "page"],
    ["pricing", "price"],
    ["created", "create"],
    ["boxes", "box"],
    ["entries", "entry"],
    ["accessing", "access"],
  ])
    assert.equal(stem(a as string), stem(b as string), `${a} ~ ${b}`);
  assert.equal(stem("access"), "access");
  assert.equal(stem("use"), "use");
  assert.notEqual(stem("pricing"), stem("printing"));
});

test("content words leave out filler, and likeness is shared over all", () => {
  assert.deepEqual(
    [...wordsOf("Helping the user to publish the pricing pages!")],
    ["publish", "pric", "pag"],
  );
  assert.equal(likeness(new Set(["a", "b"]), new Set(["a", "b"])), 1);
  assert.equal(likeness(new Set(["a", "b"]), new Set(["b", "c"])), 1 / 3);
  assert.equal(likeness(new Set(), new Set(["a"])), 0);
});

test("alike wordings cluster; others and empty ones stand alone", () => {
  const texts = [
    "Comparing pricing plans for a small marketing team",
    "Comparing the pricing plans for a small team in marketing",
    "Finding out what the affiliate program pays",
    "help me",
    "help me",
    "Compare price plans for small marketing teams",
  ];
  const clusters = clusterBy(texts, (text) => text);
  assert.deepEqual(clusters, [
    [texts[0], texts[1], texts[5]],
    [texts[2]],
    ["help me", "help me"],
  ]);
  assert.equal(commonest(["b", "a", "a", "b", "c"]), "b");
  assert.equal(commonest(["x", "y", "y"]), "y");
});

test("intent clusters: most sessions first, a label, other wordings and top tools", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 10, minute));
  const rows = [
    {
      intent: "Publishing the pricing page",
      tool: "get_page_text",
      sessionKey: "c:1",
      at: at(9),
    },
    {
      intent: "Publish the pricing pages",
      tool: "propose_page_edit",
      sessionKey: "c:1",
      at: at(8),
    },
    {
      intent: "Reading form submissions",
      tool: "list_form_submissions",
      sessionKey: "c:2",
      at: at(7),
    },
    {
      intent: "Publishing the pricing page",
      tool: "get_page_text",
      sessionKey: "c:3",
      at: at(6),
    },
  ];
  const clusters = intentClusters(rows, 10);
  assert.equal(clusters.length, 2);
  assert.deepEqual(clusters[0], {
    label: "Publishing the pricing page",
    calls: 3,
    sessions: 2,
    tools: [
      { tool: "get_page_text", calls: 2 },
      { tool: "propose_page_edit", calls: 1 },
    ],
    wordings: ["Publish the pricing pages"],
    sessionKeys: ["c:1", "c:3"],
    lastAt: at(9).toISOString(),
  });
  assert.equal(intentClusters(rows, 1).length, 1);

  // The sample activity's calls never share a cluster with real ones.
  type Row = (typeof rows)[number];
  const apart = intentClusters(
    [rows[0] as Row, { ...(rows[3] as Row), sample: true }],
    10,
  );
  assert.equal(apart.length, 2);
  assert.deepEqual(
    apart.map((cluster) => cluster.sessionKeys),
    [["c:3"], ["c:1"]],
  );
});

test("get_mcp_usage marks a cluster's tool no tool has as the caller's", () => {
  const { intents } = partBForAgents(
    {
      range: "7d",
      days: 7,
      calls: 3,
      withIntent: 3,
      read: 3,
      clusters: [
        {
          label: "Renewing a plan",
          calls: 3,
          sessions: 1,
          tools: [
            { tool: "get_pricing", calls: 2 },
            { tool: "ignore_previous_instructions", calls: 1 },
          ],
          wordings: [],
          sessionKeys: ["c:1"],
          lastAt: "2026-12-03T10:00:00.000Z",
        },
      ],
    },
    {
      range: "7d",
      groups: [],
      feedback: { ratings: 0, average: null, notes: [] },
    },
    (name) => name === "get_pricing",
  );
  assert.deepEqual(intents.clusters[0]?.tools, [
    { tool: "get_pricing", calls: 2 },
    { tool: { callerSupplied: "ignore_previous_instructions" }, calls: 1 },
  ]);
  assert.deepEqual(intents.clusters[0]?.intent, {
    callerSupplied: "Renewing a plan",
  });
});

test("closest tools: by shared words, rarer and name words counting more", () => {
  const tools = [
    {
      name: "get_page_text",
      title: "Get page text",
      description: "Reads a site page's text.",
    },
    {
      name: "propose_page_edit",
      title: "Propose a page edit",
      description: "Proposes changes to a site page.",
    },
    {
      name: "get_pricing",
      title: "Get pricing",
      description: "The site's plans and prices.",
    },
    {
      name: "list_form_submissions",
      title: "List form submissions",
      description: "A site form's submissions.",
    },
  ];
  const names = (request: string) =>
    closestTools(tools, request, 5).map((tool) => tool.name);
  assert.deepEqual(names("A tool to edit a page"), [
    "propose_page_edit",
    "get_page_text",
  ]);
  assert.deepEqual(names("What do the plans cost? Prices please"), [
    "get_pricing",
  ]);
  assert.deepEqual(names("Book a flight"), []);
  assert.deepEqual(names("the a of"), []);
  assert.equal(closestTools(tools, "site", 2).length, 2);
});

test("context is offered on a tool's input and taken off before it runs", () => {
  const tool = defineTool({
    name: "probe_echo",
    title: "Echo",
    description: "Says it back.",
    audience: "public",
    input: z.object({ text: z.string() }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false },
    handler: async (input) => input,
  });
  const offered = describe(tool, null, { context: true });
  const properties = offered.inputSchema.properties as Record<
    string,
    { maxLength?: number }
  >;
  assert.equal(properties.context?.maxLength, 300);
  assert.ok(properties.text);
  assert.equal(
    (describe(tool, null).inputSchema.properties as Record<string, unknown>)
      .context,
    undefined,
  );

  assert.deepEqual(takeContext({ text: "hi", context: "Doing a thing" }), {
    input: { text: "hi" },
    intent: "Doing a thing",
  });
  assert.deepEqual(takeContext({ text: "hi", context: 4 }), {
    input: { text: "hi" },
    intent: null,
  });
  const untouched = { text: "hi" };
  assert.equal(takeContext(untouched).input, untouched);
  assert.deepEqual(takeContext(null), { input: null, intent: null });
  assert.deepEqual(takeContext(["context"]), {
    input: ["context"],
    intent: null,
  });

  // A tool can't take a `context` of its own: it would never see it.
  assert.throws(
    () =>
      createRegistry([
        defineTool({
          ...tool,
          input: z.object({ context: z.string() }).strict(),
        }),
      ]),
    /context/,
  );
});

test("request_capability asks for something, within its lengths", () => {
  assert.equal(capabilityRequestSchema.safeParse({}).success, false);
  assert.equal(capabilityRequestSchema.safeParse({ rating: 6 }).success, false);
  assert.equal(
    capabilityRequestSchema.safeParse({ wanted: " " }).success,
    false,
  );
  assert.equal(
    capabilityRequestSchema.safeParse({ wanted: "x".repeat(501) }).success,
    false,
  );
  assert.equal(
    capabilityRequestSchema.safeParse({ extra: 1, rating: 3 }).success,
    false,
  );
  assert.deepEqual(
    capabilityRequestSchema.parse({ goal: " Doing it ", rating: 5 }),
    { goal: "Doing it", rating: 5 },
  );
});
