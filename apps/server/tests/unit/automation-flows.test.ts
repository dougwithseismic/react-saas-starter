/*
 * Automations that branch (PRD 123, part B), as the contract reads them:
 * where each step is and what comes after it, what stops one being turned
 * on, the limits across a whole automation, and a newsletter email's open
 * pixel only where an automation asks for it. And the key action (PRD 145,
 * part C): a condition on an event the product records.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailPost,
  emailSlots,
  type FlowInput,
  type FlowStep,
  flowAllSteps,
  flowConditionSchema,
  flowEventNames,
  flowInputSchema,
  flowPlaces,
  flowProblem,
  flowStarters,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import { conditionText } from "../../src/modules/automations/flow-engine.js";

test("a key action is an event Analytics can use as a goal, said as something they did", () => {
  assert.ok(flowEventNames.includes("onboarding_completed"));
  const did = flowConditionSchema.parse({
    type: "did",
    event: "onboarding_completed",
  });
  assert.equal(conditionText(did), "They've finished onboarding");
  for (const event of ["made_up", "engagement", ""])
    assert.equal(
      flowConditionSchema.safeParse({ type: "did", event }).success,
      false,
      event,
    );
});

const email = (id: string) =>
  ({ id, type: "email", subject: "Hi", preheader: "", body: "Hello" }) as const;
const tag = (id: string) =>
  ({ id, type: "tag", action: "add", tag: "seen" }) as const;
const branch = (
  id: string,
  yes: FlowStep[],
  no: FlowStep[],
  condition: Extract<FlowStep, { type: "branch" }>["condition"] = {
    type: "has_tag",
    tag: "vip",
  },
) => ({ id, type: "branch", condition, yes, no }) as FlowStep;
const input = (steps: FlowStep[]): FlowInput => ({
  name: "Branchy",
  description: "",
  trigger: { type: "signed_up" },
  conditions: [],
  repeat: false,
  steps,
});

test("a branch's paths are walked after it, and each path's last step goes on to the step after the branch", () => {
  const steps = [
    email("hello"),
    branch("vip", [tag("a"), tag("b")], [tag("c")]),
    email("bye"),
  ];
  const places = flowPlaces(steps);
  assert.deepEqual(
    [...places.values()].map((place) => [
      place.step.id,
      place.name,
      place.next,
      place.branch?.path ?? null,
    ]),
    [
      ["hello", "Step 1", "vip", null],
      ["vip", "Step 2", "bye", null],
      ["a", "Step 2's yes path, step 1", "b", "yes"],
      ["b", "Step 2's yes path, step 2", "bye", "yes"],
      ["c", "Step 2's no path, step 1", "bye", "no"],
      ["bye", "Step 3", null, null],
    ],
  );
  assert.deepEqual(
    flowAllSteps(steps).map((step) => step.id),
    ["hello", "vip", "a", "b", "c", "bye"],
  );
  // A branch at the end: its paths end the automation.
  assert.equal(
    flowPlaces([branch("last", [tag("x")], [])]).get("x")?.next,
    null,
  );
});

test("what stops an automation with branches being turned on", () => {
  assert.equal(
    flowProblem(input([branch("empty", [], [])])),
    "Add a step that does something: an email, a tag, access, a note to the admins or a job for your agent.",
  );
  assert.equal(
    flowProblem(input([email("hello"), branch("empty", [], [])])),
    "Step 2's branch needs a step on at least one of its paths.",
  );
  assert.equal(
    flowProblem(
      input([branch("vip", [{ ...email("inner"), subject: "" }], [])]),
    ),
    "Step 1's yes path, step 1's email needs a subject and words.",
  );
  // "Opened" looks back at an email before the branch.
  const opened = (stepId: string) => ({ type: "opened" as const, stepId });
  assert.equal(
    flowProblem(
      input([email("note"), branch("seen", [tag("t")], [], opened("note"))]),
    ),
    null,
  );
  for (const steps of [
    [branch("seen", [email("later")], [], opened("later"))],
    [email("note"), branch("seen", [tag("t")], [], opened("missing"))],
    [tag("t"), branch("seen", [email("e")], [], opened("t"))],
  ])
    assert.equal(
      flowProblem(input(steps)),
      "Step 1's branch checks an email that isn't before it.".replace(
        "Step 1",
        `Step ${steps.findIndex((step) => step.type === "branch") + 1}`,
      ),
    );
});

test("ids are unique across a whole automation, and it has 40 steps at most", () => {
  const twice = flowInputSchema.safeParse(
    input([email("same"), branch("vip", [email("same")], [])]),
  );
  assert.equal(twice.success, false);
  assert.match(
    JSON.stringify(twice.error?.issues),
    /Two steps have the same id/,
  );
  // No branch inside a branch.
  assert.equal(
    flowInputSchema.safeParse(
      input([branch("outer", [branch("inner", [tag("x")], [])], [])]),
    ).success,
    false,
  );
  const wide = (index: number) =>
    branch(
      `b${index}`,
      Array.from({ length: 5 }, (_, at) => tag(`y${index}-${at}`)),
      Array.from({ length: 4 }, (_, at) => tag(`n${index}-${at}`)),
    );
  const four = Array.from({ length: 4 }, (_, index) => wide(index));
  assert.equal(flowInputSchema.safeParse(input(four)).success, true);
  const over = flowInputSchema.safeParse(input([...four, tag("one-more")]));
  assert.equal(over.success, false);
  assert.match(JSON.stringify(over.error?.issues), /at most 40 steps in all/);
  for (const starter of flowStarters)
    assert.equal(flowProblem(starter), null, starter.id);
});

test("a newsletter email carries its open pixel; an automation's only when it has one", async () => {
  const post: EmailPost = {
    title: "",
    subtitle: "",
    cover: null,
    body: "Hello",
    paidBody: "",
    access: null,
    preheader: "",
    authors: [],
  };
  const frame = {
    siteName: "Site",
    origin: "https://example.com",
    webUrl: null,
    upgradeUrl: "https://example.com/pricing",
    postalAddress: "1 Street",
  };
  const pixel = new RegExp(`<img src="${emailSlots.pixel}"`);
  const html = async (lifecycle?: { reason: string; pixel?: boolean }) =>
    (await renderNewsletterEmail(post, "full", { ...frame, lifecycle })).html;
  assert.match(await html(), pixel);
  assert.doesNotMatch(await html({ reason: "Why" }), pixel);
  assert.match(await html({ reason: "Why", pixel: true }), pixel);
});
