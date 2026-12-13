import assert from "node:assert/strict";
import test from "node:test";
import {
  appEventNames,
  appEvents,
  customEventProperties,
  hookLimits,
  jobLimits,
  webhookEventIds,
  webhookEvents,
} from "@repo/contracts";
import appDefinition from "../../src/app/index.js";
import { signHookFileLinks } from "../../src/modules/forms/files.js";
import {
  defineApp,
  fireAppEvent,
  type Hook,
} from "../../src/modules/hooks/index.js";
import { payloads } from "../../src/modules/hooks/payloads.js";

// PRD 105: the event catalogue, defineApp and the test helper. The
// outbox, the worker and the guards are in tests/integration/hooks.test.ts.

test("every event's sample matches its schema", () => {
  for (const name of appEventNames) {
    const event = appEvents[name];
    assert.ok(event.schema.safeParse(event.sample).success, name);
    assert.ok(event.label && event.sentWhen && event.description, name);
  }
  assert.equal(hookLimits.retryDelaysMs.length, hookLimits.attempts - 1);
});

test("webhooks offer the same events, labels and order as before", () => {
  assert.deepEqual(
    [...webhookEventIds],
    [
      "user.signed_up",
      "payment.first",
      "experiment.finished",
      "enquiry.received",
      "affiliate.approved",
      "form.submitted",
      // License keys (PRD 150, part B).
      "license.activated",
      "license.deactivated",
      "license.revoked",
      "license.reinstated",
    ],
  );
  assert.deepEqual(webhookEvents, {
    "user.signed_up": {
      label: "Someone signed up",
      description: "A new account, with its name and email.",
    },
    "payment.first": {
      label: "A customer paid for the first time",
      description: "An organisation's first paid invoice, with the amount.",
    },
    "experiment.finished": {
      label: "A test finished",
      description: "A test was completed, with the winner if one was picked.",
    },
    "enquiry.received": {
      label: "An enquiry came in",
      description: "The contact form was sent, with the message.",
    },
    "affiliate.approved": {
      label: "An affiliate was approved",
      description: "An application was approved, with their referral code.",
    },
    "form.submitted": {
      label: "A form was sent",
      description:
        "Someone sent one of your forms, with every answer by its key. Spam never goes out.",
    },
    "license.activated": {
      label: "A license key was activated",
      description:
        "An app activated a license key on a device or install, with the key as it is now and the new instance.",
    },
    "license.deactivated": {
      label: "A license key was deactivated",
      description:
        "An instance came off a license key, freeing an activation: by the app, an admin, or the workspace that holds a plan's key.",
    },
    "license.revoked": {
      label: "A license key stopped working",
      description:
        "A license key was taken back: its order was refunded in full, an admin disabled it, or its workspace's plan stopped giving one.",
    },
    "license.reinstated": {
      label: "A license key works again",
      description:
        "A license key that had stopped works again: its workspace subscribed again, an admin gave its plan keys again, or an admin turned it back on.",
    },
  });
});

test("the buyer app entry exports a valid defineApp definition", () => {
  assert.ok(Array.isArray(appDefinition.hooks));
  assert.equal(typeof appDefinition.guards, "object");
  assert.ok(Array.isArray(appDefinition.jobs));
  assert.ok(Array.isArray(appDefinition.routes));
  assert.ok(Array.isArray(appDefinition.tools));
  assert.equal(typeof appDefinition.analytics, "object");
});

test("defineApp names every hook and checks timeouts", () => {
  async function welcome() {}
  const app = defineApp({
    hooks: {
      "user.signed_up": [
        welcome,
        { name: "slack", timeoutMs: 5_000, run: async () => {} },
      ],
    },
  });
  assert.deepEqual(
    app.hooks.map((hook) => [hook.event, hook.name, hook.timeoutMs]),
    [
      ["user.signed_up", "welcome", hookLimits.defaultTimeoutMs],
      ["user.signed_up", "slack", 5_000],
    ],
  );
  assert.equal(app.find("user.signed_up", "slack")?.timeoutMs, 5_000);
  assert.equal(app.forEvent("payment.first").length, 0);

  // A hook without a name can't be recorded or retried by it.
  assert.throws(
    () =>
      defineApp({
        hooks: { "user.signed_up": [(() => async () => {})()] },
      }),
    /give each hook for user.signed_up a name/,
  );
  assert.throws(
    () =>
      defineApp({
        hooks: {
          "user.signed_up": [welcome, { name: "welcome", run: welcome }],
        },
      }),
    /two hooks for user.signed_up are named "welcome"/,
  );
  assert.throws(
    () =>
      defineApp({
        hooks: {
          "user.signed_up": [
            { name: "slow", timeoutMs: 600_000, run: welcome },
          ],
        },
      }),
    /timeoutMs between/,
  );
  assert.throws(
    () =>
      defineApp({
        hooks: { "user.deleted": [welcome] } as never,
      }),
    /isn't one of the app's events/,
  );
});

test("defineApp checks jobs and works out their schedule", () => {
  const app = defineApp({
    jobs: {
      nightly: { cron: "0 3 * * *", run: async () => {} },
      standup: {
        cron: "30 9 * * 1-5",
        timeZone: "Europe/Berlin",
        timeoutMs: 5_000,
        run() {},
      },
    },
  });
  assert.deepEqual(
    app.jobs.map((job) => [job.name, job.timeZone, job.timeoutMs]),
    [
      ["nightly", "UTC", jobLimits.defaultTimeoutMs],
      ["standup", "Europe/Berlin", 5_000],
    ],
  );
  const nightly = app.job("nightly");
  assert.ok(nightly);
  assert.equal(nightly.schedule, "At 03:00 (UTC)");
  const at = (iso: string) => new Date(iso);
  // The next due time is strictly after; the latest is at or before.
  assert.equal(
    nightly.nextAfter(at("2026-12-01T03:00:00Z"))?.toISOString(),
    "2026-12-02T03:00:00.000Z",
  );
  assert.equal(
    nightly.latestBy(at("2026-12-02T03:00:00Z"))?.toISOString(),
    "2026-12-02T03:00:00.000Z",
  );
  assert.equal(
    nightly.latestBy(at("2026-12-02T02:59:59.999Z"))?.toISOString(),
    "2026-12-01T03:00:00.000Z",
  );
  // In its time zone: 09:30 in Berlin is 08:30 UTC in winter.
  const standup = app.job("standup");
  assert.equal(
    standup?.nextAfter(at("2026-12-04T12:00:00Z"))?.toISOString(),
    "2026-12-07T08:30:00.000Z",
    "Friday afternoon's next is Monday",
  );
  assert.match(standup?.schedule ?? "", /09:30.*\(Europe\/Berlin\)$/);
  assert.equal(app.job("missing"), undefined);
  assert.equal(defineApp().jobs.length, 0);
  assert.equal(defineApp().routes.length, 0);

  for (const [job, message] of [
    [{ cron: "every night", run() {} }, /five-field cron/],
    [{ cron: "0 3 * * * *", run() {} }, /five-field cron/],
    [{ cron: "0 3 31 2 *", run() {} }, /five-field cron/],
    [{ cron: "0 3 * * *", timeZone: "Mars/Olympus", run() {} }, /time zone/],
    [{ cron: "0 3 * * *", timeoutMs: 10, run() {} }, /timeoutMs between/],
    [{ cron: "0 3 * * *" }, /no function to run/],
  ] as const)
    assert.throws(
      () => defineApp({ jobs: { broken: job as never } }),
      message,
      JSON.stringify(job),
    );
  assert.throws(
    () => defineApp({ jobs: { "two words": { cron: "0 3 * * *", run() {} } } }),
    /name each job/,
  );
  assert.throws(() => defineApp({ routes: "nope" as never }), /routes/);
  assert.throws(() => defineApp({ routes: ["nope"] as never }), /routes/);
});

test("fireAppEvent runs a hook with recorded email and analytics", async () => {
  const welcome: Hook<"user.signed_up"> = async function welcome(
    { user },
    ctx,
  ) {
    await ctx.email.send("notice", user.email, { name: user.name });
    ctx.track("welcome_sent", { plan: "free", nested: { no: true } }, user.id);
    assert.equal(ctx.event.test, true);
    assert.equal(ctx.event.attempt, 1);
  };
  const app = defineApp({ hooks: { "user.signed_up": [welcome] } });
  const payload = appEvents["user.signed_up"].sample;
  const fired = await fireAppEvent(app, "user.signed_up", payload);
  assert.deepEqual(fired.emails, [
    {
      template: "notice",
      to: payload.user.email,
      data: { name: payload.user.name },
    },
  ]);
  assert.equal(fired.tracked[0]?.event, "welcome_sent");
  assert.equal(fired.results[0]?.outcome, "succeeded");

  // A payload that isn't the event's, a hook that throws, a hook that
  // reads the database without one.
  await assert.rejects(
    fireAppEvent(app, "user.signed_up", { user: {} } as never),
    /That payload isn't a user.signed_up/,
  );
  const throwing = defineApp({
    hooks: {
      "payment.first": [
        async function slack() {
          throw new Error("Slack answered 500");
        },
      ],
    },
  });
  await assert.rejects(
    fireAppEvent(throwing, "payment.first", appEvents["payment.first"].sample),
    /Slack answered 500/,
  );
  const reading = defineApp({
    hooks: {
      "user.signed_up": [
        async function lookup(_payload, ctx) {
          await ctx.db.select();
        },
      ],
    },
  });
  await assert.rejects(
    fireAppEvent(reading, "user.signed_up", payload),
    /Pass \{ db \} to fireAppEvent/,
  );
});

test("hooks get form files' links signed as each run starts", () => {
  const sign = signHookFileLinks({
    BETTER_AUTH_SECRET: "x".repeat(32),
    APP_ORIGIN: "https://app.example.com",
  });
  const stored = {
    ...appEvents["form.submitted"].sample,
    submission: {
      ...appEvents["form.submitted"].sample.submission,
      fields: [
        {
          key: "cv",
          label: "CV",
          type: "file",
          value: "cv.pdf",
          files: [{ id: "file_1", name: "cv.pdf", url: null }],
        },
      ],
    },
  };
  const signed = sign("form.submitted", stored) as typeof stored;
  const url = signed.submission.fields[0]?.files?.[0]?.url;
  assert.match(String(url), /^https:\/\/app\.example\.com\//);
  assert.equal(stored.submission.fields[0]?.files?.[0]?.url, null);
  const other = appEvents["user.signed_up"].sample;
  assert.equal(sign("user.signed_up", other), other);
});

test("plan changes become started, changed or cancelled", () => {
  const change = (from: "free" | "pro" | "team", to: "free" | "pro" | "team") =>
    payloads.planChanged(
      {
        eventId: "evt_1",
        organizationId: "org_1",
        from: { plan: from, seats: null },
        to: { plan: to, seats: null },
      },
      "Acme",
    ).event;
  assert.equal(change("free", "pro"), "subscription.started");
  assert.equal(change("pro", "team"), "subscription.changed");
  assert.equal(change("team", "free"), "subscription.cancelled");
});

test("custom analytics events keep scalar properties only", () => {
  const many = Object.fromEntries(
    Array.from({ length: 25 }, (_, index) => [`key${index}`, index]),
  );
  const kept = customEventProperties({
    ...many,
    nested: { a: 1 },
  });
  assert.equal(Object.keys(kept).length, 20);
  assert.equal("nested" in kept, false);
});
