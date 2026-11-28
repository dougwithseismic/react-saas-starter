import assert from "node:assert/strict";
import test from "node:test";
import {
  analyticsEvents,
  describeGoal,
  eventGoalSchema,
  eventProperties,
  goalStepSchema,
  stepMatches,
} from "@repo/contracts";
import {
  cleanHref,
  cleanPath,
  clientEvents,
  referrerHost,
} from "../../src/modules/analytics/store.js";

test("every registered event is described, and goal filters fit their events", () => {
  for (const [name, definition] of Object.entries(analyticsEvents)) {
    assert.ok(definition.label && definition.description, name);
    if ("goalFilter" in definition) assert.ok(definition.goal, name);
  }
});

test("event properties keep only what the registry allows, as scalars", () => {
  assert.deepEqual(
    eventProperties("billing.subscribed", {
      plan: "pro",
      amount: 2900,
      email: "a@b.c",
      organizationId: { nested: true },
      currency: "x".repeat(400),
    }),
    { plan: "pro", amount: 2900, currency: "x".repeat(300) },
  );
  assert.deepEqual(eventProperties("made_up", { plan: "pro" }), {});
  assert.deepEqual(eventProperties("page_viewed", { path: "/a" }), {});
});

test("paths, addresses and referrers are cleaned", () => {
  assert.equal(cleanPath("/invitations/abc123?x=1#y"), "/invitations/:id");
  assert.equal(cleanPath("pricing"), null);
  const origin = "https://example.com";
  assert.equal(cleanHref("/sign-up?plan=pro", origin), "/sign-up");
  assert.equal(cleanHref("https://example.com/a#b", origin), "/a");
  assert.equal(
    cleanHref("https://other.dev/x?token=1", origin),
    "https://other.dev/x",
  );
  assert.equal(cleanHref("mailto:hi@example.com", origin), "mailto:");
  assert.equal(
    referrerHost("https://www.google.com/search?q=1", "example.com"),
    "google.com",
  );
  assert.equal(
    referrerHost("https://example.com/pricing", "example.com"),
    null,
  );
  assert.equal(referrerHost("not a url", "example.com"), null);
});

test("client events are filtered, ordered by age and never dated far back", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const rows = clientEvents(
    {
      events: [
        { name: "page_viewed", age: 5000, path: "/a" },
        {
          name: "link_clicked",
          age: 5000,
          properties: { href: "https://x.dev/y" },
        },
        { name: "account.created" },
        { name: "nope" },
        { name: "page_engaged", age: 99_000_000, path: "/a" },
      ],
    },
    { visitorId: "v", userId: null },
    "https://example.com",
    now,
  );
  assert.deepEqual(
    rows.map((row) => row.name),
    ["page_viewed", "link_clicked", "page_engaged"],
  );
  assert.equal(rows[0]?.occurredAt.getTime(), now.getTime() - 5000);
  assert.equal(rows[1]?.occurredAt.getTime(), now.getTime() - 4999);
  assert.deepEqual(rows[1]?.properties, {
    href: "https://x.dev/y",
    external: true,
  });
  assert.ok(
    (rows[2]?.occurredAt.getTime() ?? 0) > (rows[1]?.occurredAt.getTime() ?? 0),
  );
});

test("goal steps match events by name, path and address", () => {
  const pricing = goalStepSchema.parse({
    name: "page_viewed",
    filter: { op: "equals", value: "/pricing" },
  });
  assert.ok(stepMatches(pricing, { name: "page_viewed", path: "/pricing" }));
  assert.ok(
    !stepMatches(pricing, { name: "page_viewed", path: "/pricing/team" }),
  );
  const signUp = goalStepSchema.parse({
    name: "link_clicked",
    filter: { op: "starts_with", value: "/sign-up" },
  });
  assert.ok(
    stepMatches(signUp, {
      name: "link_clicked",
      properties: { href: "/sign-up" },
    }),
  );
  assert.ok(!stepMatches(signUp, { name: "link_clicked", properties: {} }));
  assert.ok(
    stepMatches({ name: "account.created" }, { name: "account.created" }),
  );
  assert.equal(goalStepSchema.safeParse({ name: "signed_out" }).success, false);
  assert.equal(
    goalStepSchema.safeParse({
      name: "account.created",
      filter: { op: "equals", value: "/x" },
    }).success,
    false,
  );
  assert.equal(
    goalStepSchema.safeParse({
      name: "page_viewed",
      filter: { op: "equals", value: "pricing" },
    }).success,
    false,
  );
  assert.equal(
    eventGoalSchema.safeParse({ match: "any", events: [] }).success,
    false,
  );
  assert.equal(
    describeGoal({
      match: "all",
      events: [pricing, { name: "account.created" }],
    }),
    "Viewed a page on /pricing and Signed up",
  );
  assert.equal(
    describeGoal({ match: "any", events: [signUp] }),
    "Clicked a link to anything under /sign-up",
  );
});
