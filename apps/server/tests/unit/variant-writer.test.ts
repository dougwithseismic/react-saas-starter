/*
 * The variant writer (PRD 52), with a fake Anthropic client: tests never
 * call the API.
 */
import assert from "node:assert/strict";
import test from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import type { Session } from "../../src/lib/context.js";
import { AgentToolFailure } from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";
import {
  createVariantWriter,
  defaultWriterModel,
  settle,
  WriterUnavailable,
} from "../../src/modules/experiments/writer.js";

const fields = [
  { key: "hero:title", label: "Hero title", text: "Ship your SaaS faster" },
  { key: "hero:primary.label", label: "Hero button", text: "Start free" },
];
const input = { fields, instruction: "", count: 2 };

test("settle keeps only the fields that were sent, in order", () => {
  const variants = settle(input, {
    variants: [
      {
        name: " Outcome first ",
        rationale: "Leads with the result.",
        fields: [
          { key: "hero:primary.label", text: "Try it free" },
          { key: "invented:key", text: "Should be dropped" },
          { key: "hero:title", text: "  Launch in a week  " },
        ],
      },
      // Changes nothing, so it isn't a variant.
      {
        name: "Same",
        rationale: "",
        fields: fields.map(({ key, text }) => ({ key, text })),
      },
      // A missing field keeps its original text.
      {
        name: "Button only",
        rationale: "",
        fields: [{ key: "hero:primary.label", text: "Get started" }],
      },
      { name: "Over the count", rationale: "", fields: [] },
    ],
  });
  assert.deepEqual(variants, [
    {
      name: "Outcome first",
      rationale: "Leads with the result.",
      fields: [
        { key: "hero:title", text: "Launch in a week" },
        { key: "hero:primary.label", text: "Try it free" },
      ],
    },
  ]);
});

test("the writer asks Claude for structured variants and checks them", async () => {
  const requests: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        async parse(params: Record<string, unknown>) {
          requests.push(params);
          return {
            model: defaultWriterModel,
            stop_reason: "end_turn",
            parsed_output: {
              variants: [
                {
                  name: "Shorter",
                  rationale: "Fewer words.",
                  fields: [
                    { key: "hero:title", text: "Ship faster" },
                    { key: "hero:primary.label", text: "Start free" },
                  ],
                },
              ],
            },
          };
        },
      },
    },
  } as unknown as Anthropic;
  const writer = createVariantWriter({ apiKey: "test", client });
  const written = await writer.write({ ...input, instruction: "shorter" });
  assert.equal(written.model, defaultWriterModel);
  assert.deepEqual(written.variants[0]?.fields[0], {
    key: "hero:title",
    text: "Ship faster",
  });
  const sent = requests[0] as {
    model: string;
    messages: { content: string }[];
  };
  assert.equal(sent.model, defaultWriterModel);
  assert.match(sent.messages[0]?.content ?? "", /shorter/);
  assert.match(sent.messages[0]?.content ?? "", /hero:primary\.label/);

  // A refusal comes back as no variants rather than an error.
  const refusing = createVariantWriter({
    apiKey: "test",
    client: {
      beta: {
        messages: {
          parse: async () => ({
            model: defaultWriterModel,
            stop_reason: "refusal",
            parsed_output: null,
          }),
        },
      },
    } as unknown as Anthropic,
  });
  assert.deepEqual((await refusing.write(input)).variants, []);

  // API errors say what to do instead of failing blind.
  const failing = (status: number) =>
    createVariantWriter({
      apiKey: "test",
      client: {
        beta: {
          messages: {
            parse: async () => {
              throw Object.assign(Object.create(Anthropic.APIError.prototype), {
                status,
              });
            },
          },
        },
      } as unknown as Anthropic,
    }).write(input);
  await assert.rejects(failing(401), (error) => {
    assert.ok(error instanceof WriterUnavailable);
    assert.match(error.message, /ANTHROPIC_API_KEY/);
    return true;
  });
  await assert.rejects(failing(404), /ANTHROPIC_MODEL/);
  await assert.rejects(failing(529), /busy/);
});

test("settle gives every variant its own name", () => {
  const rewrite = (name: string, text: string) => ({
    name,
    rationale: "",
    fields: [{ key: "hero:title", text }],
  });
  const names = settle(
    { ...input, count: 4 },
    {
      variants: [
        rewrite("Control", "One"),
        rewrite("Shorter", "Two"),
        rewrite("shorter", "Three"),
        rewrite("  ", "Four"),
      ],
    },
  ).map((variant) => variant.name);
  assert.deepEqual(names, ["Control 2", "Shorter", "shorter 4", "Variant 5"]);
});

const session = (role: string) =>
  ({
    user: { id: `user-${role}`, email: `${role}@example.com`, role },
    session: {},
  }) as unknown as Session;

function writeTool(services: Partial<AgentToolServices>) {
  const tool = startingTools(services as AgentToolServices).find(
    (candidate) => candidate.name === "write_variants",
  );
  assert.ok(tool);
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, true);
  return (role: string, body: unknown = input) =>
    tool.handler(tool.input.parse(body), {
      session: session(role),
      headers: new Headers(),
    });
}

const failsWith = async (promise: Promise<unknown>, status: number) => {
  await assert.rejects(
    promise,
    (error) => error instanceof AgentToolFailure && error.status === status,
  );
};

test("write_variants explains a missing key, keeps viewers out and has a budget", async () => {
  // No key: a 503 that says how to turn it on.
  const unset = writeTool({});
  await assert.rejects(unset("admin"), /ANTHROPIC_API_KEY/);
  await failsWith(unset("admin"), 503);

  // The service enforces these (tests/integration/agent-tools.test.ts).
  const tool = startingTools({} as AgentToolServices).find(
    (candidate) => candidate.name === "write_variants",
  );
  assert.equal(tool?.viewers, false);
  assert.deepEqual(tool?.limit, { limit: 30, windowMs: 3_600_000 });

  const call = writeTool({
    writer: {
      model: "fake",
      write: async () => ({
        model: "fake",
        variants: [
          {
            name: "Fake",
            rationale: "",
            fields: [{ key: "hero:title", text: "Different" }],
          },
        ],
      }),
    },
  });
  // Input is checked: at most four variants.
  assert.throws(() => call("admin", { ...input, count: 5 }));
  const first = (await call("admin")) as { variants: unknown[] };
  assert.equal(first.variants.length, 1);

  // Nothing new written is a 409, not an empty success.
  const empty = writeTool({
    writer: {
      model: "fake",
      write: async () => ({ model: "fake", variants: [] }),
    },
  });
  await failsWith(empty("admin"), 409);
});
