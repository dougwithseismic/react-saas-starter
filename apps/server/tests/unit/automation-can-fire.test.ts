/*
 * Which triggers nothing on a site can set off as it is now: plan and
 * payment triggers while billing is off, course triggers with no course
 * (or with theirs gone). And the starters: one works on any site, and each
 * of the others names what it waits for.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type FlowTrigger,
  flowInputSchema,
  flowProblem,
  flowStarter,
  flowStarters,
  flowTriggerSchema,
  flowTriggerTypes,
} from "@repo/contracts";
import {
  type FlowSiteState,
  triggerCantFire,
} from "../../src/modules/automations/can-fire.js";

const site = (state: Partial<FlowSiteState> = {}): FlowSiteState => ({
  billing: true,
  courseIds: new Set(["course_1"]),
  ...state,
});
const bare = site({ billing: false, courseIds: new Set() });

/** One trigger of each type, as an admin might save it. */
const triggers: Record<FlowTrigger["type"], FlowTrigger> = {
  signed_up: { type: "signed_up" },
  subscribed: { type: "subscribed" },
  bought: { type: "bought", product: null },
  plan_started: { type: "plan_started", plan: "pro" },
  plan_cancelled: { type: "plan_cancelled", plan: null },
  course_enrolled: { type: "course_enrolled", courseId: null },
  course_finished: { type: "course_finished", courseId: null },
  event_attended: { type: "event_attended" },
  tag_added: { type: "tag_added", tag: "vip" },
  inactive: { type: "inactive", days: 30 },
  plan_changed: { type: "plan_changed", from: null, to: null },
  payment_failed: { type: "payment_failed" },
};

test("every trigger can fire on a site with billing on and a course", () => {
  for (const type of flowTriggerTypes) {
    assert.equal(flowTriggerSchema.safeParse(triggers[type]).success, true);
    assert.equal(triggerCantFire(triggers[type], site()), null, type);
  }
});

test("plan and payment triggers can't fire while billing is off", () => {
  const off = site({ billing: false });
  const waiting = flowTriggerTypes.filter((type) =>
    triggerCantFire(triggers[type], off),
  );
  assert.deepEqual(waiting, [
    "plan_started",
    "plan_cancelled",
    "plan_changed",
    "payment_failed",
  ]);
  assert.equal(
    triggerCantFire(triggers.plan_started, off),
    "Billing is switched off, so nobody can start a paid plan yet. Add your Stripe keys to switch it on.",
  );
  for (const type of waiting)
    assert.match(
      triggerCantFire(triggers[type], off) ?? "",
      /^Billing is switched off, so .+ yet\. Add your Stripe keys/,
      type,
    );
});

test("course triggers can't fire with no course, or with theirs gone", () => {
  const none = site({ courseIds: new Set() });
  assert.equal(
    triggerCantFire(triggers.course_enrolled, none),
    "There are no courses yet, so nobody can enrol in one. Make a course first.",
  );
  assert.match(
    triggerCantFire(triggers.course_finished, none) ?? "",
    /nobody can finish one/,
  );
  // A named course: there, or gone (other courses don't count for it).
  const named = (courseId: string): FlowTrigger => ({
    type: "course_enrolled",
    courseId,
  });
  assert.equal(triggerCantFire(named("course_1"), site()), null);
  assert.equal(
    triggerCantFire(named("course_gone"), site()),
    "Its course is gone, so nobody can enrol in it. Pick another course.",
  );
  // Billing has no say over courses.
  assert.equal(
    triggerCantFire(triggers.course_enrolled, site({ billing: false })),
    null,
  );
});

test("a site with no billing and no courses: only what any site has can fire", () => {
  assert.deepEqual(
    flowTriggerTypes.filter((type) => !triggerCantFire(triggers[type], bare)),
    [
      "signed_up",
      "subscribed",
      "bought",
      "event_attended",
      "tag_added",
      "inactive",
    ],
  );
});

test("the starters: a welcome that works on any site comes first, and the rest say what they wait for", () => {
  const first = flowStarters[0];
  assert.equal(first?.id, "welcome-member");
  const welcome = flowStarter("welcome-member");
  assert.ok(welcome);
  assert.deepEqual(welcome.trigger, { type: "signed_up" });
  assert.deepEqual(welcome.conditions, []);
  assert.equal(flowInputSchema.safeParse(welcome).success, true);
  assert.equal(flowProblem(welcome), null);
  assert.equal(welcome.steps.filter((step) => step.type === "email").length, 2);
  assert.equal(triggerCantFire(welcome.trigger, bare), null);
  // On a bare site it's the only one that can fire.
  assert.deepEqual(
    flowStarters
      .filter((starter) => !triggerCantFire(starter.trigger, bare))
      .map((starter) => starter.id),
    ["welcome-member"],
  );
  assert.deepEqual(
    flowStarters.map((starter) => [
      starter.id,
      Boolean(triggerCantFire(starter.trigger, site())),
    ]),
    flowStarters.map((starter) => [starter.id, false]),
  );
});
