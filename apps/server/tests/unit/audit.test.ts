import assert from "node:assert/strict";
import test from "node:test";
import {
  adminStepUpMinutes,
  auditActionIds,
  workspaceAuditActions,
} from "@repo/contracts";
import { createDatabase } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import type { Session } from "../../src/lib/context.js";
import {
  blockedForImpersonation,
  needsStepUp,
  steppedUp,
} from "../../src/middleware/admin-security.js";
import {
  auditRules,
  matchRule,
  notChanges,
  summarizeBody,
} from "../../src/modules/audit/actions.js";
import { createAuth } from "../../src/modules/auth/auth.js";

const base = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  LOG_LEVEL: "silent",
};

const writeMethods = ["post", "put", "patch", "delete"] as const;
// Better Auth admin endpoints the admin role is granted (ban, impersonate,
// revoke). The rest of the plugin's endpoints are refused by the role.
const grantedAdminEndpoints = [
  "/api/auth/admin/ban-user",
  "/api/auth/admin/unban-user",
  "/api/auth/admin/revoke-user-session",
  "/api/auth/admin/revoke-user-sessions",
  "/api/auth/admin/impersonate-user",
];

test("every admin write route records a named action, and needs the step-up", async () => {
  const { db, pool } = createDatabase(base.DATABASE_URL);
  try {
    const env = readEnvironment(base);
    const app = createApp(db, createAuth(db, env), env);
    const document = await (await app.request("/openapi.json")).json();
    const writes: string[] = [];
    const routes: string[] = [];
    for (const [path, item] of Object.entries(
      document.paths as Record<string, Record<string, unknown>>,
    )) {
      for (const method of writeMethods) {
        if (!item[method]) continue;
        routes.push(`${method.toUpperCase()} ${path}`);
        if (
          path.startsWith("/api/admin/") ||
          grantedAdminEndpoints.includes(path)
        )
          writes.push(`${method.toUpperCase()} ${path}`);
      }
    }
    assert.ok(writes.length > 20, `only ${writes.length} admin writes found`);
    for (const write of writes) {
      const [method, path] = write.split(" ") as [string, string];
      // The conversion report is a read sent as POST.
      if (notChanges.some((pattern) => pattern.test(path))) continue;
      const concrete = path.replace(/\{[^}]+\}/g, "id-1");
      assert.ok(matchRule(method, concrete), `${write} has no audit rule`);
      assert.ok(needsStepUp(method, concrete), `${write} skips the step-up`);
    }
    // And every rule names a route that exists.
    for (const rule of auditRules)
      assert.ok(
        routes.includes(`${rule.method} ${rule.path}`),
        `${rule.method} ${rule.path} is not a route`,
      );
  } finally {
    await pool.end();
  }
});

test("rules resolve path parameters and use known actions", () => {
  const found = matchRule(
    "PUT",
    "/api/admin/experiments/exp%201/variants/v2/content",
  );
  assert.equal(found?.rule.action, "experiment.variant_updated");
  assert.deepEqual(found?.params, { experimentId: "exp 1", variantId: "v2" });
  assert.equal(matchRule("GET", "/api/admin/pages/p1"), null);
  assert.equal(matchRule("POST", "/api/admin/pages/p1/extra"), null);
  // The template route isn't read as a page id.
  assert.equal(
    matchRule("POST", "/api/admin/pages/template")?.rule.action,
    "page.template_installed",
  );
  for (const rule of auditRules)
    assert.ok(auditActionIds.includes(rule.action));
});

test("workspace changes are recorded for everyone, with their organisation", () => {
  // Stripe's webhook records plan and seat changes (modules/audit/billing.ts).
  const fromStripe = [
    "organization.plan_changed",
    "organization.seats_changed",
  ];
  for (const action of workspaceAuditActions) {
    if (fromStripe.includes(action)) continue;
    const rules = auditRules.filter((rule) => rule.action === action);
    assert.ok(rules.length, `${action} has no rule`);
    for (const rule of rules) {
      assert.ok(rule.everyone, `${action} is recorded for admins only`);
      assert.ok(
        rule.organization || rule.target?.type === "organization",
        `${action} has no organisation`,
      );
    }
  }
  assert.equal(
    matchRule("POST", "/api/auth/organization/update-member-role")?.rule.action,
    "organization.member_role_changed",
  );
  // Switching organisation changes nothing worth recording.
  assert.equal(matchRule("POST", "/api/auth/organization/set-active"), null);
});

test("the step-up covers admin writes and passkey changes, not reads or stopping", () => {
  assert.equal(needsStepUp("PATCH", "/api/admin/users/u1"), true);
  assert.equal(needsStepUp("POST", "/api/auth/admin/impersonate-user"), true);
  assert.equal(needsStepUp("POST", "/api/auth/admin/ban-user"), true);
  assert.equal(
    needsStepUp("POST", "/api/auth/passkey/verify-registration"),
    true,
  );
  assert.equal(needsStepUp("POST", "/api/auth/passkey/delete-passkey"), true);
  assert.equal(needsStepUp("GET", "/api/admin/users"), false);
  assert.equal(needsStepUp("POST", "/api/admin/analytics/conversion"), false);
  assert.equal(
    needsStepUp("POST", "/api/auth/admin/stop-impersonating"),
    false,
  );
  assert.equal(needsStepUp("POST", "/api/auth/admin/has-permission"), false);
  assert.equal(
    needsStepUp("POST", "/api/auth/passkey/verify-authentication"),
    false,
  );
  assert.equal(needsStepUp("POST", "/api/organizations/o1/members"), false);
  // The page editor's heartbeat and unread marks (PRD 83); comments do.
  assert.equal(needsStepUp("POST", "/api/admin/pages/p1/presence"), false);
  assert.equal(
    needsStepUp("DELETE", "/api/admin/pages/p1/presence/tab-0001"),
    false,
  );
  assert.equal(needsStepUp("POST", "/api/admin/pages/p1/comments/read"), false);
  assert.equal(needsStepUp("POST", "/api/admin/pages/p1/comments"), true);
  // The admin's presence for the chat bubble (PRD 141, part B) is no
  // change; saying hi from Live is.
  assert.equal(needsStepUp("POST", "/api/admin/support/here"), false);
  assert.equal(needsStepUp("POST", "/api/admin/live/hello"), true);
  assert.equal(
    matchRule("POST", "/api/admin/pages/p1/comments")?.rule.action,
    "page.comment_added",
  );
  assert.equal(matchRule("POST", "/api/admin/pages/p1/comments/read"), null);
});

test("a passkey sign-in counts for the step-up window only", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  const at = (minutesAgo: number | null) =>
    ({
      session: {
        passkeyVerifiedAt:
          minutesAgo === null ? null : new Date(now - minutesAgo * 60_000),
      },
    }) as unknown as Session;
  assert.equal(steppedUp(at(null), now), false);
  assert.equal(steppedUp(at(1), now), true);
  assert.equal(steppedUp(at(adminStepUpMinutes - 0.1), now), true);
  assert.equal(steppedUp(at(adminStepUpMinutes), now), false);
});

test("an impersonation can't change sign-in, delete, or touch money", () => {
  for (const path of [
    "/api/auth/change-password",
    "/api/auth/change-email",
    "/api/auth/set-password",
    "/api/auth/delete-user",
    "/api/auth/two-factor/disable",
    "/api/auth/passkey/verify-registration",
    "/api/auth/unlink-account",
    "/api/auth/revoke-sessions",
    "/api/auth/organization/delete",
    "/api/organizations/o1/billing/checkout",
    "/api/affiliates/me/payout",
    "/api/account/data-export",
    "/api/organizations/o1/data-export",
  ])
    assert.equal(blockedForImpersonation("POST", path), true, path);
  for (const path of [
    "/api/auth/update-user",
    "/api/auth/admin/stop-impersonating",
    "/api/organizations/o1/members",
  ])
    assert.equal(blockedForImpersonation("POST", path), false, path);
  assert.equal(
    blockedForImpersonation("GET", "/api/organizations/o1/billing/plan"),
    false,
  );
  // A copy of someone's data is theirs, not an admin's acting as them.
  assert.equal(
    blockedForImpersonation("GET", "/api/data-exports/exp_1/download"),
    true,
  );
  assert.equal(
    blockedForImpersonation("GET", "/api/account/data-export"),
    false,
  );
  // Nor are their messages, read or sent, in the inbox or live.
  for (const [method, path] of [
    ["GET", "/api/community/messages"],
    ["GET", "/api/community/messages/c1"],
    ["POST", "/api/community/messages/c1"],
    ["GET", "/api/realtime"],
    ["POST", "/api/community/push/subscriptions"],
    ["DELETE", "/api/community/push/subscriptions"],
  ] as const)
    assert.equal(blockedForImpersonation(method, path), true, path);
  for (const path of [
    "/api/community/notifications/count",
    "/api/community/push",
  ])
    assert.equal(blockedForImpersonation("GET", path), false, path);
});

test("request bodies are kept short and without credentials", () => {
  const summary = summarizeBody({
    role: "admin",
    password: "hunter2",
    newPassword: "x",
    sessionToken: "t",
    clientSecret: "s",
    payoutDetails: "IBAN",
    code: "SPRING",
    banExpiresIn: 3600,
    enabled: true,
    note: "a".repeat(250),
    content: { blocks: Array.from({ length: 100 }, (_, i) => ({ i })) },
    small: { a: 1, apiToken: "t" },
  });
  assert.equal(summary.role, "admin");
  for (const key of [
    "password",
    "newPassword",
    "sessionToken",
    "clientSecret",
    "payoutDetails",
  ])
    assert.equal(key in summary, false, key);
  assert.equal(summary.code, "SPRING");
  assert.equal(summary.banExpiresIn, 3600);
  assert.equal(summary.enabled, true);
  assert.equal((summary.note as string).length, 201);
  assert.equal(summary.content, "(changed)");
  assert.deepEqual(summary.small, { a: 1 });
  assert.deepEqual(summarizeBody(null), {});
  assert.deepEqual(summarizeBody(["a"]), {});
});
