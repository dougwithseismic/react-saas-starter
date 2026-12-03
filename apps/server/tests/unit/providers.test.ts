import assert from "node:assert/strict";
import test from "node:test";
import {
  noopAnalytics,
  protectAnalytics,
} from "../../src/modules/analytics/analytics.js";

test("analytics abstraction forwards semantic payloads and isolates provider failures", async () => {
  const records: unknown[] = [];
  let warnings = 0;
  const logger = {
    warn: () => {
      warnings++;
    },
  };
  const sink = protectAnalytics(
    {
      capture: (...args) => {
        records.push(args);
      },
      identify: (id) => {
        records.push(id);
      },
      async shutdown() {
        records.push("shutdown");
      },
    },
    logger,
  );
  sink.capture("organization.created", "user-id", { organizationId: "org-id" });
  sink.identify("user-id");
  await sink.shutdown();
  assert.deepEqual(records, [
    ["organization.created", "user-id", { organizationId: "org-id" }],
    "user-id",
    "shutdown",
  ]);
  const failing = protectAnalytics(
    {
      capture() {
        throw new Error("secret");
      },
      identify() {
        throw new Error("secret");
      },
      async shutdown() {
        throw new Error("secret");
      },
    },
    logger,
  );
  failing.capture("account.created", "id");
  failing.identify("id");
  await failing.shutdown();
  assert.equal(warnings, 3);
  await noopAnalytics.shutdown();
});

test("analytics drops undeclared properties at runtime", () => {
  let captured: unknown;
  const sink = protectAnalytics(
    {
      capture(_event, _id, properties) {
        captured = properties;
      },
      identify() {},
      async shutdown() {},
    },
    { warn() {} },
  );
  const unsafe = {
    organizationId: "org",
    role: "member",
    plan: "pro",
    email: "secret@example.com",
    token: "secret",
  };
  sink.capture("organization.created", "id", unsafe);
  assert.deepEqual(captured, {
    organizationId: "org",
    role: "member",
    plan: "pro",
  });
});
