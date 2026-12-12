import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  orgApiKeyCreateSchema,
  orgWebhookEndpointCreateSchema,
  orgWebhookEvents,
} from "@repo/contracts";
import {
  hashOrgApiKey,
  isOrgApiKeyToken,
} from "../../src/modules/org-api/keys.js";
import { signatureHeader } from "../../src/modules/webhooks/send.js";

test("hashOrgApiKey produces deterministic SHA-256 hex digest", () => {
  const token = `org_live_${"a".repeat(64)}`;
  const hash1 = hashOrgApiKey(token);
  const hash2 = hashOrgApiKey(token);
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
  assert.match(hash1, /^[0-9a-f]{64}$/);
  assert.notEqual(hash1, hashOrgApiKey(`org_test_${"a".repeat(64)}`));
});

test("isOrgApiKeyToken recognises org_live_ and org_test_ tokens only", () => {
  assert.equal(isOrgApiKeyToken("org_live_abc123"), true);
  assert.equal(isOrgApiKeyToken("org_test_abc123"), true);
  assert.equal(isOrgApiKeyToken("sst_personal_token"), false);
  assert.equal(isOrgApiKeyToken("bearer_other"), false);
  assert.equal(isOrgApiKeyToken(""), false);
});

test("orgApiKeyCreateSchema validates name, deduplicates scopes, and enforces expiry bounds", () => {
  const valid = orgApiKeyCreateSchema.parse({
    name: "  Backend Worker  ",
    scopes: ["read", "write", "read"],
    expiresInDays: 90,
  });
  assert.equal(valid.name, "Backend Worker");
  assert.deepEqual(valid.scopes, ["read", "write"]);
  assert.equal(valid.expiresInDays, 90);

  assert.equal(
    orgApiKeyCreateSchema.safeParse({ name: "", scopes: ["read"] }).success,
    false,
  );
  assert.equal(
    orgApiKeyCreateSchema.safeParse({ name: "Key", scopes: [] }).success,
    false,
  );
  assert.equal(
    orgApiKeyCreateSchema.safeParse({
      name: "Key",
      scopes: ["read"],
      expiresInDays: 400,
    }).success,
    false,
  );
});

test("orgWebhookEndpointCreateSchema validates URL and deduplicates events", () => {
  const parsed = orgWebhookEndpointCreateSchema.parse({
    url: "https://hooks.example.com/org",
    description: "Sync",
    events: ["member.joined", "api_key.created", "member.joined"],
  });
  assert.deepEqual(parsed.events, ["member.joined", "api_key.created"]);
  assert.ok(orgWebhookEvents.includes("test.ping"));

  assert.equal(
    orgWebhookEndpointCreateSchema.safeParse({
      url: "ftp://hooks.example.com/org",
      events: ["member.joined"],
    }).success,
    false,
  );
  assert.equal(
    orgWebhookEndpointCreateSchema.safeParse({
      url: "https://hooks.example.com/org",
      events: [],
    }).success,
    false,
  );
});

test("webhook HMAC-SHA256 signature matches X-Webhook-Signature format", () => {
  const secret = "whsec_org_0123456789abcdef";
  const ts = 1_796_900_000;
  const body = JSON.stringify({ id: "oevt_1", type: "test.ping", data: {} });
  const header = signatureHeader(secret, ts, body);
  const expected = createHmac("sha256", secret)
    .update(`${ts}.${body}`)
    .digest("hex");
  assert.equal(header, `t=${ts},v1=${expected}`);
});
