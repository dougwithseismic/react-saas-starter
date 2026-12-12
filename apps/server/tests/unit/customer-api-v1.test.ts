import assert from "node:assert/strict";
import test from "node:test";
import {
  entitlementsFor,
  orgApiKeyCreateSchema,
  orgApiKeyPresets,
  orgApiKeyScopes,
  orgKeyHasScope,
  v1CreditSpendRequestSchema,
  v1CursorQuerySchema,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createKeyRateLimiter } from "../../src/lib/ip-allowlist.js";
import type {
  IdempotencyRecord,
  IdempotencyStore,
} from "../../src/modules/customer-api/middleware.js";
import { customerApiV1Routes } from "../../src/modules/customer-api/routes.js";
import type { AuthenticatedOrgApiKey } from "../../src/modules/org-api/keys.js";

// ---------------------------------------------------------------------------
// Contract & scope helper tests
// ---------------------------------------------------------------------------

test("orgKeyHasScope handles exact matches and legacy read/write/mcp compatibility", () => {
  // Exact match
  for (const scope of orgApiKeyScopes) {
    assert.equal(orgKeyHasScope([scope], scope), true);
  }

  // Legacy "read" grants all *:read scopes and mcp:invoke, but NOT *:write
  assert.equal(orgKeyHasScope(["read"], "org:read"), true);
  assert.equal(orgKeyHasScope(["read"], "members:read"), true);
  assert.equal(orgKeyHasScope(["read"], "billing:read"), true);
  assert.equal(orgKeyHasScope(["read"], "credits:read"), true);
  assert.equal(orgKeyHasScope(["read"], "flags:read"), true);
  assert.equal(orgKeyHasScope(["read"], "roadmap:read"), true);
  assert.equal(orgKeyHasScope(["read"], "catalog:read"), true);
  assert.equal(orgKeyHasScope(["read"], "webhooks:read"), true);
  assert.equal(orgKeyHasScope(["read"], "mcp:invoke"), true);
  assert.equal(orgKeyHasScope(["read"], "credits:write"), false);
  assert.equal(orgKeyHasScope(["read"], "roadmap:write"), false);
  assert.equal(orgKeyHasScope(["read"], "webhooks:write"), false);

  // Legacy "write" grants all *:write scopes, but NOT *:read or mcp:invoke
  assert.equal(orgKeyHasScope(["write"], "credits:write"), true);
  assert.equal(orgKeyHasScope(["write"], "roadmap:write"), true);
  assert.equal(orgKeyHasScope(["write"], "webhooks:write"), true);
  assert.equal(orgKeyHasScope(["write"], "org:read"), false);
  assert.equal(orgKeyHasScope(["write"], "credits:read"), false);
  assert.equal(orgKeyHasScope(["write"], "mcp:invoke"), false);

  // Granular isolation
  assert.equal(orgKeyHasScope(["credits:read"], "credits:read"), true);
  assert.equal(orgKeyHasScope(["credits:read"], "credits:write"), false);
  assert.equal(orgKeyHasScope(["credits:read"], "billing:read"), false);
  assert.equal(orgKeyHasScope(["credits:read"], "mcp:invoke"), false);
});

test("orgApiKeyPresets and orgApiKeyCreateSchema validate scopes, IP allowlists, and rate limits", () => {
  for (const preset of Object.values(orgApiKeyPresets)) {
    const parsed = orgApiKeyCreateSchema.parse({
      name: `Preset ${preset.label}`,
      scopes: [...preset.scopes],
    });
    assert.deepEqual(parsed.scopes, [...preset.scopes]);
    assert.deepEqual(parsed.allowedIps, []);
    assert.equal(parsed.rateLimitPerMinute, 120);
  }

  const withControls = orgApiKeyCreateSchema.parse({
    name: "Locked backend",
    scopes: ["org:read", "credits:write"],
    allowedIps: ["203.0.113.10", "198.51.100.0/24", "203.0.113.10"],
    rateLimitPerMinute: 250,
  });
  assert.deepEqual(withControls.allowedIps, [
    "203.0.113.10",
    "198.51.100.0/24",
  ]);
  assert.equal(withControls.rateLimitPerMinute, 250);

  // Rejects invalid IP or CIDR
  assert.equal(
    orgApiKeyCreateSchema.safeParse({
      name: "Bad IP",
      scopes: ["org:read"],
      allowedIps: ["999.999.999.999"],
    }).success,
    false,
  );
  // Rejects >25 IP entries
  assert.equal(
    orgApiKeyCreateSchema.safeParse({
      name: "Too many IPs",
      scopes: ["org:read"],
      allowedIps: Array.from({ length: 26 }, (_, i) => `10.0.0.${i + 1}`),
    }).success,
    false,
  );
  // Rejects out-of-bounds rate limit
  assert.equal(
    orgApiKeyCreateSchema.safeParse({
      name: "Too low",
      scopes: ["org:read"],
      rateLimitPerMinute: 5,
    }).success,
    false,
  );
  assert.equal(
    orgApiKeyCreateSchema.safeParse({
      name: "Too high",
      scopes: ["org:read"],
      rateLimitPerMinute: 2000,
    }).success,
    false,
  );

  // Customer API contracts
  assert.equal(v1CursorQuerySchema.parse({}).limit, 25);
  assert.equal(
    v1CreditSpendRequestSchema.safeParse({ amount: 0, reason: "nope" }).success,
    false,
  );
  assert.equal(
    v1CreditSpendRequestSchema.safeParse({ amount: 10, reason: "AI call" })
      .success,
    true,
  );
});

// ---------------------------------------------------------------------------
// Customer API v1 HTTP route tests (auth, tenant isolation, scopes, IP,
// rate limiting, idempotency, OpenAPI spec)
// ---------------------------------------------------------------------------

function createMemoryIdempotencyStore(): IdempotencyStore {
  const rows = new Map<string, IdempotencyRecord>();
  const keyOf = (k: {
    organizationId: string;
    idempotencyKey: string;
    method: string;
    path: string;
  }) => `${k.organizationId}::${k.method}::${k.path}::${k.idempotencyKey}`;
  return {
    async find(lookup) {
      return rows.get(keyOf(lookup)) ?? null;
    },
    async save(record) {
      rows.set(keyOf(record), record);
    },
  };
}

function buildTestV1Harness() {
  const nowDate = new Date("2026-12-12T10:00:00.000Z");
  let clockMs = nowDate.getTime();

  const orgs: Record<
    string,
    {
      id: string;
      name: string;
      slug: string;
      logo: string | null;
      createdAt: Date;
    }
  > = {
    org_a: {
      id: "org_a",
      name: "Acme Corp",
      slug: "acme",
      logo: null,
      createdAt: nowDate,
    },
    org_b: {
      id: "org_b",
      name: "Beta Labs",
      slug: "beta",
      logo: null,
      createdAt: nowDate,
    },
    org_free: {
      id: "org_free",
      name: "Free Starter",
      slug: "free-starter",
      logo: null,
      createdAt: nowDate,
    },
  };

  const plansByOrg: Record<string, "free" | "pro" | "team"> = {
    org_a: "pro",
    org_b: "team",
    org_free: "free",
  };

  const balances: Record<string, number> = {
    org_a: 500,
    org_b: 1_000,
    org_free: 100,
  };

  const spendCalls: Array<{
    organizationId: string;
    amount: number;
    reason: string;
    idempotencyKey?: string;
  }> = [];

  const meteringCalls: Array<{
    organizationId: string;
    meter: string;
    quantity: number;
  }> = [];

  const webhooksByOrg: Record<
    string,
    Array<{
      id: string;
      organizationId: string;
      url: string;
      description: string;
      events: ("member.joined" | "api_key.created")[];
      enabled: boolean;
      secretHint: string;
      createdBy: string | null;
      createdAt: string;
      updatedAt: string;
    }>
  > = {
    org_a: [
      {
        id: "owh_a1",
        organizationId: "org_a",
        url: "https://hooks.acme.example/v1",
        description: "Acme hook",
        events: ["member.joined"],
        enabled: true,
        secretHint: "whsec_org_…1111",
        createdBy: "user_a",
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
      },
    ],
    org_b: [
      {
        id: "owh_b1",
        organizationId: "org_b",
        url: "https://hooks.beta.example/v1",
        description: "Beta hook",
        events: ["api_key.created"],
        enabled: true,
        secretHint: "whsec_org_…2222",
        createdBy: "user_b",
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
      },
    ],
  };

  const keyTokens: Record<string, AuthenticatedOrgApiKey> = {
    org_live_acme_full: {
      id: "oak_a_full",
      organizationId: "org_a",
      name: "Acme Full",
      prefix: "org_live_acm",
      scopes: [
        "org:read",
        "credits:read",
        "credits:write",
        "flags:read",
        "roadmap:read",
        "webhooks:read",
        "webhooks:write",
      ],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_org_only: {
      id: "oak_a_org",
      organizationId: "org_a",
      name: "Acme Org Only",
      prefix: "org_live_org",
      scopes: ["org:read"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_legacy_read: {
      id: "oak_a_lread",
      organizationId: "org_a",
      name: "Acme Legacy Read",
      prefix: "org_live_lrd",
      scopes: ["read"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_legacy_write: {
      id: "oak_a_lwrite",
      organizationId: "org_a",
      name: "Acme Legacy Write",
      prefix: "org_live_lwr",
      scopes: ["write"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_ip_locked: {
      id: "oak_a_ip",
      organizationId: "org_a",
      name: "Acme IP Locked",
      prefix: "org_live_ipl",
      scopes: ["org:read"],
      allowedIps: ["203.0.113.0/24", "2001:db8::/32"],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_tight_rl: {
      id: "oak_a_rl",
      organizationId: "org_a",
      name: "Acme Tight Rate Limit",
      prefix: "org_live_rlt",
      scopes: ["org:read"],
      allowedIps: [],
      rateLimitPerMinute: 2,
      createdBy: "user_a",
    },
    org_live_beta_full: {
      id: "oak_b_full",
      organizationId: "org_b",
      name: "Beta Full",
      prefix: "org_live_bet",
      scopes: [
        "org:read",
        "credits:read",
        "credits:write",
        "webhooks:read",
        "webhooks:write",
      ],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_b",
    },
    org_live_free_key: {
      id: "oak_free",
      organizationId: "org_free",
      name: "Free Key",
      prefix: "org_live_fre",
      scopes: ["org:read"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_free",
    },
  };

  // Minimal Drizzle query stub sufficient for `/me` (which looks up org by key.organizationId)
  // while storing the last queried orgId via a lightweight Proxy chain.
  let currentOrgForDb = "org_a";
  const dbStub = {
    select() {
      return {
        from() {
          return {
            where() {
              return {
                limit() {
                  const org = orgs[currentOrgForDb];
                  return Promise.resolve(org ? [org] : []);
                },
              };
            },
          };
        },
      };
    },
  } as unknown as Database;

  const limiter = createKeyRateLimiter({
    windowMs: 60_000,
    now: () => clockMs,
  });

  const v1 = customerApiV1Routes({
    db: dbStub,
    limiter,
    idempotencyStore: createMemoryIdempotencyStore(),
    now: () => new Date(clockMs),
    keys: {
      async authenticateKey(token) {
        const found = keyTokens[token] ?? null;
        if (found) currentOrgForDb = found.organizationId;
        return found;
      },
    },
    billing: {
      async entitlements(organizationId) {
        return entitlementsFor(plansByOrg[organizationId] ?? "free");
      },
      async recordUsage(organizationId, meter, quantity) {
        meteringCalls.push({ organizationId, meter, quantity });
        return { counted: true, used: quantity, included: 10_000 };
      },
      seats: {
        async summary() {
          return {
            pricing: "flat" as const,
            used: 2,
            invited: 0,
            limit: 5,
            enforced: true,
            paid: null,
            gaveUp: false,
            lastChange: null,
          };
        },
      } as never,
      usage: {
        async summary() {
          return [];
        },
      } as never,
    },
    credits: {
      async getSummary(organizationId) {
        return {
          organizationId,
          plan: plansByOrg[organizationId] ?? "free",
          balance: balances[organizationId] ?? 0,
          lifetimeGranted: balances[organizationId] ?? 0,
          lifetimeSpent: 0,
          lowBalanceThreshold: 20,
          lowBalance: false,
          monthlyAllowance: 2_500,
          rollover: false,
          canTopUp: true,
          topUpConfigured: false,
          packs: [],
          recentLedger: [],
          updatedAt: nowDate.toISOString(),
        };
      },
      async spendCredits(input) {
        spendCalls.push({
          organizationId: input.organizationId,
          amount: input.amount,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        const current = balances[input.organizationId] ?? 0;
        if (current < input.amount) {
          throw new HTTPException(402, {
            message: "Insufficient credits",
            cause: {
              code: "INSUFFICIENT_CREDITS",
              balance: current,
              required: input.amount,
            },
          });
        }
        const next = current - input.amount;
        balances[input.organizationId] = next;
        return {
          balance: next,
          deduplicated: false,
          entry: {
            id: `crd_${spendCalls.length}`,
            organizationId: input.organizationId,
            kind: "debit",
            delta: -input.amount,
            balanceAfter: next,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey ?? null,
            actorUserId: input.actorUserId ?? null,
            metadata: input.metadata ?? null,
            createdAt: new Date(clockMs).toISOString(),
          },
        };
      },
    },
    flags: {
      async evaluateAll(ctx) {
        return {
          beta_ui: ctx?.organizationId === "org_a",
        };
      },
      async isEnabled(key, ctx) {
        return key === "beta_ui" && ctx?.organizationId === "org_a";
      },
    },
    roadmap: {
      async listPublic() {
        return {
          items: [],
          counts: {
            total: 0,
            underReview: 0,
            planned: 0,
            inProgress: 0,
            shipped: 0,
          },
        };
      },
      async submit() {
        throw new Error("not used in unit harness");
      },
      async toggleVote() {
        throw new Error("not used in unit harness");
      },
    },
    webhooks: {
      async listEndpoints(organizationId) {
        return webhooksByOrg[organizationId] ?? [];
      },
      async createEndpoint(organizationId, createdBy, input) {
        const created = {
          id: `owh_${Date.now()}`,
          organizationId,
          url: input.url,
          description: input.description ?? "",
          events: input.events,
          enabled: true,
          secretHint: "whsec_org_…9999",
          createdBy,
          createdAt: nowDate.toISOString(),
          updatedAt: nowDate.toISOString(),
          secret: "whsec_org_secret_9999",
        };
        return created;
      },
      async deleteEndpoint(organizationId, endpointId) {
        const list = webhooksByOrg[organizationId] ?? [];
        const idx = list.findIndex((e) => e.id === endpointId);
        if (idx === -1) {
          throw new HTTPException(404, {
            message: "Webhook endpoint not found",
          });
        }
        list.splice(idx, 1);
        return { deleted: true as const };
      },
      async listDeliveries(organizationId, endpointId) {
        const list = webhooksByOrg[organizationId] ?? [];
        if (endpointId && !list.some((e) => e.id === endpointId)) {
          throw new HTTPException(404, {
            message: "Webhook endpoint not found",
          });
        }
        return [];
      },
    },
  });

  return {
    v1,
    balances,
    spendCalls,
    meteringCalls,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
  };
}

test("Customer API v1: auth errors (401), entitlement check (403 UPGRADE_REQUIRED), and metering", async () => {
  const { v1, meteringCalls } = buildTestV1Harness();

  // Missing Authorization header -> 401 + WWW-Authenticate
  const noAuth = await v1.request("/me");
  assert.equal(noAuth.status, 401);
  assert.match(noAuth.headers.get("www-authenticate") ?? "", /^Bearer/);
  const noAuthBody = (await noAuth.json()) as { error: { code: string } };
  assert.equal(noAuthBody.error.code, "UNAUTHORIZED");

  // Unknown Bearer token -> 401
  const badAuth = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_unknown_token" },
  });
  assert.equal(badAuth.status, 401);

  // Free plan lacking apiAccess -> 403 UPGRADE_REQUIRED
  const freeRes = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_free_key" },
  });
  assert.equal(freeRes.status, 403);
  const freeBody = (await freeRes.json()) as { error: { code: string } };
  assert.equal(freeBody.error.code, "UPGRADE_REQUIRED");

  // Valid Pro key succeeds and fires non-blocking apiCalls metering
  const okRes = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_full" },
  });
  assert.equal(okRes.status, 200);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(meteringCalls.length, 1);
  assert.equal(meteringCalls[0]?.organizationId, "org_a");
  assert.equal(meteringCalls[0]?.meter, "apiCalls");
});

test("Customer API v1: granular scope enforcement and backward-compatible read/write scopes", async () => {
  const { v1 } = buildTestV1Harness();

  // Key with only org:read succeeds on /me, denied on /credits and /credits/spend
  const orgOk = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_org_only" },
  });
  assert.equal(orgOk.status, 200);

  const creditsDenied = await v1.request("/credits", {
    headers: { Authorization: "Bearer org_live_acme_org_only" },
  });
  assert.equal(creditsDenied.status, 403);
  const deniedBody = (await creditsDenied.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(deniedBody.error.code, "INSUFFICIENT_SCOPE");
  assert.match(deniedBody.error.message, /credits:read/);

  // Legacy "read" key works on GET /me, GET /credits, GET /webhooks, denied on POST /credits/spend
  assert.equal(
    (
      await v1.request("/me", {
        headers: { Authorization: "Bearer org_live_acme_legacy_read" },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await v1.request("/credits", {
        headers: { Authorization: "Bearer org_live_acme_legacy_read" },
      })
    ).status,
    200,
  );
  const spendWithRead = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_legacy_read",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: 5, reason: "test" }),
  });
  assert.equal(spendWithRead.status, 403);
  assert.equal(
    ((await spendWithRead.json()) as { error: { code: string } }).error.code,
    "INSUFFICIENT_SCOPE",
  );

  // Legacy "write" key works on POST /credits/spend, denied on GET /me
  const spendWithWrite = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_legacy_write",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: 5, reason: "legacy write spend" }),
  });
  assert.equal(spendWithWrite.status, 200);

  const meWithWrite = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_legacy_write" },
  });
  assert.equal(meWithWrite.status, 403);
});

test("Customer API v1: IP allowlist enforcement (exact, CIDR, ::ffff: mapped, and fail-closed)", async () => {
  const { v1 } = buildTestV1Harness();

  // Missing client IP -> 403 IP_NOT_ALLOWED (fail-closed)
  const missingIp = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_ip_locked" },
  });
  assert.equal(missingIp.status, 403);
  assert.equal(
    ((await missingIp.json()) as { error: { code: string } }).error.code,
    "IP_NOT_ALLOWED",
  );

  // Disallowed IP -> 403 IP_NOT_ALLOWED
  const blockedIp = await v1.request("/me", {
    headers: {
      Authorization: "Bearer org_live_acme_ip_locked",
      [CLIENT_IP_HEADER]: "198.51.100.9",
    },
  });
  assert.equal(blockedIp.status, 403);

  // Allowed IPv4 in CIDR -> 200
  const allowedV4 = await v1.request("/me", {
    headers: {
      Authorization: "Bearer org_live_acme_ip_locked",
      [CLIENT_IP_HEADER]: "203.0.113.42",
    },
  });
  assert.equal(allowedV4.status, 200);

  // IPv4-mapped IPv6 -> 200
  const allowedMapped = await v1.request("/me", {
    headers: {
      Authorization: "Bearer org_live_acme_ip_locked",
      [CLIENT_IP_HEADER]: "::ffff:203.0.113.99",
    },
  });
  assert.equal(allowedMapped.status, 200);

  // Allowed IPv6 in CIDR -> 200
  const allowedV6 = await v1.request("/me", {
    headers: {
      Authorization: "Bearer org_live_acme_ip_locked",
      [CLIENT_IP_HEADER]: "2001:db8:cafe::1",
    },
  });
  assert.equal(allowedV6.status, 200);
});

test("Customer API v1: per-key rate-limit headers and 429 RATE_LIMITED behavior", async () => {
  const { v1, advanceClock } = buildTestV1Harness();

  const r1 = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_tight_rl" },
  });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("x-ratelimit-limit"), "2");
  assert.equal(r1.headers.get("x-ratelimit-remaining"), "1");
  assert.ok(Number(r1.headers.get("x-ratelimit-reset")) > 0);

  const r2 = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_tight_rl" },
  });
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("x-ratelimit-remaining"), "0");

  // 3rd request within window -> 429 RATE_LIMITED + Retry-After
  const r3 = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_tight_rl" },
  });
  assert.equal(r3.status, 429);
  assert.equal(r3.headers.get("x-ratelimit-limit"), "2");
  assert.equal(r3.headers.get("x-ratelimit-remaining"), "0");
  assert.ok(Number(r3.headers.get("retry-after")) >= 1);
  const body = (await r3.json()) as { error: { code: string } };
  assert.equal(body.error.code, "RATE_LIMITED");

  // Advancing past 60s window allows requests again
  advanceClock(61_000);
  const r4 = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_tight_rl" },
  });
  assert.equal(r4.status, 200);
});

test("Customer API v1: tenant isolation across organisations", async () => {
  const { v1, balances } = buildTestV1Harness();

  const acmeMe = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_acme_full" },
  });
  assert.equal(acmeMe.status, 200);
  assert.equal(
    ((await acmeMe.json()) as { organization: { id: string } }).organization.id,
    "org_a",
  );

  const betaMe = await v1.request("/me", {
    headers: { Authorization: "Bearer org_live_beta_full" },
  });
  assert.equal(betaMe.status, 200);
  assert.equal(
    ((await betaMe.json()) as { organization: { id: string } }).organization.id,
    "org_b",
  );

  // Acme lists only Acme webhooks; trying to delete or inspect Beta's webhook returns 404
  const acmeHooks = await v1.request("/webhooks", {
    headers: { Authorization: "Bearer org_live_acme_full" },
  });
  const acmeHooksBody = (await acmeHooks.json()) as {
    data: Array<{ id: string; organizationId: string }>;
  };
  assert.deepEqual(
    acmeHooksBody.data.map((w) => w.id),
    ["owh_a1"],
  );

  const crossDelete = await v1.request("/webhooks/owh_b1", {
    method: "DELETE",
    headers: { Authorization: "Bearer org_live_acme_full" },
  });
  assert.equal(crossDelete.status, 404);

  const crossDeliveries = await v1.request("/webhooks/owh_b1/deliveries", {
    headers: { Authorization: "Bearer org_live_acme_full" },
  });
  assert.equal(crossDeliveries.status, 404);

  // Spending credits as Acme only deducts from org_a, leaving org_b untouched
  const spendRes = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_full",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: 40, reason: "Batch run" }),
  });
  assert.equal(spendRes.status, 200);
  assert.equal(balances.org_a, 460);
  assert.equal(balances.org_b, 1_000);
});

test("Customer API v1: Idempotency-Key replays cached response and rejects mismatched payloads with 409", async () => {
  const { v1, balances, spendCalls } = buildTestV1Harness();

  // 1. First request with Idempotency-Key deducts 25 credits
  const first = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_full",
      "Content-Type": "application/json",
      "Idempotency-Key": "spend-req-001",
    },
    body: JSON.stringify({ amount: 25, reason: "Generate summary" }),
  });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("idempotency-replayed"), null);
  const firstBody = (await first.json()) as {
    balance: number;
    entry: { id: string };
  };
  assert.equal(firstBody.balance, 475);
  assert.equal(spendCalls.length, 1);

  // 2. Replay with same key & canonical payload (different key ordering!) -> cached response, no second deduction
  const replay = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_full",
      "Content-Type": "application/json",
      "Idempotency-Key": "spend-req-001",
    },
    body: JSON.stringify({ reason: "Generate summary", amount: 25 }),
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.headers.get("idempotency-replayed"), "true");
  const replayBody = (await replay.json()) as {
    balance: number;
    entry: { id: string };
  };
  assert.equal(replayBody.balance, 475);
  assert.equal(replayBody.entry.id, firstBody.entry.id);
  assert.equal(balances.org_a, 475);
  assert.equal(spendCalls.length, 1);

  // 3. Reuse same key with DIFFERENT body -> 409 IDEMPOTENCY_CONFLICT
  const conflict = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_acme_full",
      "Content-Type": "application/json",
      "Idempotency-Key": "spend-req-001",
    },
    body: JSON.stringify({ amount: 99, reason: "Different amount" }),
  });
  assert.equal(conflict.status, 409);
  const conflictBody = (await conflict.json()) as { error: { code: string } };
  assert.equal(conflictBody.error.code, "IDEMPOTENCY_CONFLICT");
  assert.equal(balances.org_a, 475);

  // 4. Another org using the same Idempotency-Key is isolated and succeeds
  const betaSpend = await v1.request("/credits/spend", {
    method: "POST",
    headers: {
      Authorization: "Bearer org_live_beta_full",
      "Content-Type": "application/json",
      "Idempotency-Key": "spend-req-001",
    },
    body: JSON.stringify({ amount: 10, reason: "Beta spend" }),
  });
  assert.equal(betaSpend.status, 200);
  assert.equal(betaSpend.headers.get("idempotency-replayed"), null);
  assert.equal(balances.org_b, 990);
});

test("Customer API v1: /openapi.json lists all /api/v1/* endpoints, orgApiKey scheme, and ZERO /api/admin/ paths", async () => {
  const { v1 } = buildTestV1Harness();

  const res = await v1.request("/openapi.json");
  assert.equal(res.status, 200);
  const doc = (await res.json()) as {
    openapi: string;
    info: { title: string; version: string };
    paths: Record<string, unknown>;
    components?: {
      securitySchemes?: Record<string, { type: string; scheme?: string }>;
    };
  };

  assert.equal(doc.openapi, "3.0.0");
  assert.equal(doc.info.title, "Customer API v1");
  assert.equal(doc.components?.securitySchemes?.orgApiKey?.type, "http");
  assert.equal(doc.components?.securitySchemes?.orgApiKey?.scheme, "bearer");

  const paths = Object.keys(doc.paths);
  const expected = [
    "/api/v1/me",
    "/api/v1/members",
    "/api/v1/billing",
    "/api/v1/credits",
    "/api/v1/credits/ledger",
    "/api/v1/credits/spend",
    "/api/v1/flags",
    "/api/v1/flags/{key}",
    "/api/v1/roadmap",
    "/api/v1/roadmap/{itemId}/vote",
    "/api/v1/catalog/products",
    "/api/v1/catalog/courses",
    "/api/v1/catalog/events",
    "/api/v1/catalog/bookings",
    "/api/v1/webhooks",
    "/api/v1/webhooks/{endpointId}",
    "/api/v1/webhooks/{endpointId}/deliveries",
  ];
  for (const route of expected) {
    assert.ok(paths.includes(route), `missing OpenAPI path: ${route}`);
  }

  // Strictly ZERO /api/admin/ paths in the public customer OpenAPI spec
  const adminPaths = paths.filter((p) => p.includes("/api/admin"));
  assert.deepEqual(adminPaths, []);
});
