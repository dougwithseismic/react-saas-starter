/*
 * Which triggers nothing on a site can set off as it is now: plan and
 * payment triggers while billing is off, course triggers with no course
 * (or with theirs gone). And the starters: onboarding and a welcome work
 * on any site, and each of the others names what it waits for.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type FlowBranchStep,
  type FlowTrigger,
  flowInputSchema,
  flowProblem,
  flowStarter,
  flowStarters,
  flowTriggerSchema,
  flowTriggerTypes,
  starterInput,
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
  checkout_abandoned: { type: "checkout_abandoned", product: null },
  ticket_bought: { type: "ticket_bought", eventId: null },
  ticket_checked_in: { type: "ticket_checked_in", eventId: "event_1" },
};

test("every trigger can fire on a site with billing on and a course", () => {
  for (const type of flowTriggerTypes) {
    assert.equal(flowTriggerSchema.safeParse(triggers[type]).success, true);
    assert.equal(triggerCantFire(triggers[type], site()), null, type);
  }
});

test("plan, payment and store triggers can't fire while billing is off", () => {
  const off = site({ billing: false });
  const waiting = flowTriggerTypes.filter((type) =>
    triggerCantFire(triggers[type], off),
  );
  assert.deepEqual(waiting, [
    "bought",
    "plan_started",
    "plan_cancelled",
    "plan_changed",
    "payment_failed",
    "checkout_abandoned",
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
      "event_attended",
      "tag_added",
      "inactive",
      // A free ticket or one sold at the door needs no billing.
      "ticket_bought",
      "ticket_checked_in",
    ],
  );
});

test("the starters: onboarding that works on any site comes first, and the rest say what they wait for", () => {
  const first = flowStarters[0];
  assert.equal(first?.id, "onboarding");
  const onboarding = flowStarter("onboarding");
  assert.ok(onboarding);
  assert.deepEqual(onboarding.trigger, { type: "signed_up" });
  assert.deepEqual(onboarding.conditions, []);
  // Its plan reminder comes only with billing on, and only to people who
  // agreed to marketing email.
  const withBilling = starterInput(onboarding, { billing: true });
  const without = starterInput(onboarding, { billing: false });
  for (const input of [withBilling, without]) {
    assert.equal(flowInputSchema.safeParse(input).success, true);
    assert.equal(flowProblem(input), null);
  }
  assert.equal(withBilling.steps.length, without.steps.length + 2);
  const onFree = withBilling.steps.at(-1) as FlowBranchStep;
  assert.deepEqual(onFree.condition, { type: "plan", plans: ["free"] });
  const reminder = onFree.yes[0];
  assert.ok(reminder?.type === "email");
  assert.equal(reminder.marketing, true);
  // Each paid plan in a line, worded from billing.
  assert.match(
    reminder.body,
    /- \*\*Pro\*\*, for small teams doing real work: £\d+ a month, with a 14-day free trial\./,
  );
  const keyAction = without.steps.find((step) => step.id === "key-action");
  assert.deepEqual(keyAction?.type === "branch" && keyAction.condition, {
    type: "did",
    event: "onboarding_completed",
  });
  const welcome = flowStarter("welcome-member");
  assert.ok(welcome);
  assert.deepEqual(welcome.trigger, { type: "signed_up" });
  assert.deepEqual(welcome.conditions, []);
  assert.equal(flowInputSchema.safeParse(welcome).success, true);
  assert.equal(flowProblem(welcome), null);
  assert.equal(welcome.steps.filter((step) => step.type === "email").length, 2);
  assert.equal(triggerCantFire(welcome.trigger, bare), null);
  // On a bare site they're the only ones that can fire.
  assert.deepEqual(
    flowStarters
      .filter((starter) => !triggerCantFire(starter.trigger, bare))
      .map((starter) => starter.id),
    ["onboarding", "welcome-member"],
  );
  assert.deepEqual(
    flowStarters.map((starter) => [
      starter.id,
      Boolean(triggerCantFire(starter.trigger, site())),
    ]),
    flowStarters.map((starter) => [starter.id, false]),
  );
});
