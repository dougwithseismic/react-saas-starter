import assert from "node:assert/strict";
import test from "node:test";
import {
  customerMcpToolCatalog,
  entitlementsFor,
  orgApiKeyGranularScopes,
} from "@repo/contracts";
import { type Database, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createKeyRateLimiter } from "../../src/lib/ip-allowlist.js";
import {
  customerMcpModernVersion,
  customerMcpRpcErrors,
  customerMcpServerInfo,
} from "../../src/modules/customer-api/mcp.js";
import {
  createCustomerMcpTools,
  customerToolInputJsonSchema,
} from "../../src/modules/customer-api/mcp-tools.js";
import {
  type CustomerApiV1Deps,
  customerApiV1Routes,
} from "../../src/modules/customer-api/routes.js";
import type { AuthenticatedOrgApiKey } from "../../src/modules/org-api/keys.js";
import {
  resolveTarget,
  WebhookAddressError,
} from "../../src/modules/webhooks/address.js";

const TEST_ORIGIN = "https://app.acme.example";

type RpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: Record<string, unknown> };
};

type CallToolResult = {
  content: Array<{ type: string; text: string }>;
  structuredContent: Record<string, unknown>;
  isError: boolean;
};

function buildMcpTestHarness() {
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
      slug: "free",
      logo: null,
      createdAt: nowDate,
    },
  };

  const plansByOrg: Record<string, "free" | "pro" | "team"> = {
    org_a: "pro",
    org_b: "team",
    org_free: "free",
  };

  const membersByOrg: Record<
    string,
    Array<{
      id: string;
      userId: string;
      role: string;
      createdAt: Date;
      name: string;
      email: string;
      image: string | null;
    }>
  > = {
    org_a: [
      {
        id: "mem_a1",
        userId: "user_a",
        role: "owner",
        createdAt: nowDate,
        name: "Alice Owner",
        email: "alice@acme.example",
        image: null,
      },
    ],
    org_b: [
      {
        id: "mem_b1",
        userId: "user_b",
        role: "owner",
        createdAt: nowDate,
        name: "Bob Owner",
        email: "bob@beta.example",
        image: null,
      },
    ],
  };

  const ledgerByOrg: Record<
    string,
    Array<{
      id: string;
      organizationId: string;
      kind: string;
      delta: number;
      balanceAfter: number;
      reason: string;
      idempotencyKey: string | null;
      actorUserId: string | null;
      metadata: Record<string, unknown> | null;
      createdAt: Date;
    }>
  > = {
    org_a: [
      {
        id: "crd_a1",
        organizationId: "org_a",
        kind: "grant",
        delta: 500,
        balanceAfter: 500,
        reason: "Monthly Pro allowance",
        idempotencyKey: "monthly:pro:2026-12",
        actorUserId: null,
        metadata: null,
        createdAt: nowDate,
      },
    ],
    org_b: [],
  };

  const balances: Record<string, number> = {
    org_a: 500,
    org_b: 1_000,
    org_free: 100,
  };

  const spendIdemStore = new Map<
    string,
    {
      balance: number;
      entry: {
        id: string;
        organizationId: string;
        kind: "debit";
        delta: number;
        balanceAfter: number;
        reason: string;
        idempotencyKey: string | null;
        actorUserId: string | null;
        metadata: Record<string, unknown> | null;
        createdAt: string;
      };
    }
  >();

  const spendCalls: Array<{
    organizationId: string;
    amount: number;
    reason: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }> = [];

  const meteringCalls: Array<{
    organizationId: string;
    meter: string;
    quantity: number;
  }> = [];

  const roadmapItems = [
    {
      id: "rm_1",
      title: "SAML SSO",
      slug: "saml-sso",
      description: "Enterprise SSO",
      status: "planned" as const,
      category: "feature" as const,
      voteCount: 12,
      commentCount: 1,
      isPinned: false,
      isPublic: true,
      votedByMe: false,
      authorName: "Alice Owner",
      shippedAt: null,
      createdAt: nowDate.toISOString(),
      updatedAt: nowDate.toISOString(),
    },
  ];

  // Deliberately include a stray `secret` property on the mock rows to prove
  // `list_webhooks` defensively redacts signing secrets!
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
      secret?: string;
      createdBy: string | null;
      createdAt: string;
      updatedAt: string;
    }>
  > = {
    org_a: [
      {
        id: "owh_a1",
        organizationId: "org_a",
        url: "https://hooks.acme.example/events",
        description: "Acme hook",
        events: ["member.joined"],
        enabled: true,
        secretHint: "whsec_org_…1111",
        secret: "whsec_org_MUST_NEVER_LEAK_1111",
        createdBy: "user_a",
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
      },
    ],
    org_b: [
      {
        id: "owh_b1",
        organizationId: "org_b",
        url: "https://hooks.beta.example/events",
        description: "Beta hook",
        events: ["api_key.created"],
        enabled: true,
        secretHint: "whsec_org_…2222",
        secret: "whsec_org_MUST_NEVER_LEAK_2222",
        createdBy: "user_b",
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
      },
    ],
  };

  const deliveriesByEndpoint: Record<
    string,
    Array<{
      id: string;
      endpointId: string;
      organizationId: string;
      event: string;
      eventId: string;
      payload: Record<string, unknown>;
      status: "delivered";
      attempts: number;
      responseStatus: number;
      responseBody: string;
      error: null;
      nextAttemptAt: null;
      deliveredAt: string;
      createdAt: string;
    }>
  > = {
    owh_a1: [
      {
        id: "odlv_a1",
        endpointId: "owh_a1",
        organizationId: "org_a",
        event: "member.joined",
        eventId: "oevt_a1",
        payload: { id: "oevt_a1", type: "member.joined" },
        status: "delivered",
        attempts: 1,
        responseStatus: 200,
        responseBody: "ok",
        error: null,
        nextAttemptAt: null,
        deliveredAt: nowDate.toISOString(),
        createdAt: nowDate.toISOString(),
      },
    ],
    owh_b1: [],
  };

  const keyTokens: Record<string, AuthenticatedOrgApiKey> = {
    org_live_acme_full: {
      id: "oak_a_full",
      organizationId: "org_a",
      name: "Acme Full MCP",
      prefix: "org_live_acm",
      scopes: [...orgApiKeyGranularScopes],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_narrow: {
      id: "oak_a_narrow",
      organizationId: "org_a",
      name: "Acme Narrow MCP",
      prefix: "org_live_nrw",
      scopes: ["org:read", "credits:read", "mcp:invoke"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_no_mcp: {
      id: "oak_a_nomcp",
      organizationId: "org_a",
      name: "Acme No MCP",
      prefix: "org_live_nmp",
      scopes: ["org:read", "credits:read"],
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
    org_live_acme_ip_locked: {
      id: "oak_a_ip",
      organizationId: "org_a",
      name: "Acme IP Locked",
      prefix: "org_live_ipl",
      scopes: ["org:read", "mcp:invoke"],
      allowedIps: ["203.0.113.0/24"],
      rateLimitPerMinute: 120,
      createdBy: "user_a",
    },
    org_live_acme_tight_rl: {
      id: "oak_a_rl",
      organizationId: "org_a",
      name: "Acme Tight Rate Limit",
      prefix: "org_live_rlt",
      scopes: ["org:read", "mcp:invoke"],
      allowedIps: [],
      rateLimitPerMinute: 2,
      createdBy: "user_a",
    },
    org_live_beta_full: {
      id: "oak_b_full",
      organizationId: "org_b",
      name: "Beta Full MCP",
      prefix: "org_live_bet",
      scopes: [...orgApiKeyGranularScopes],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_b",
    },
    org_live_free_key: {
      id: "oak_free",
      organizationId: "org_free",
      name: "Free Key",
      prefix: "org_live_fre",
      scopes: ["org:read", "mcp:invoke"],
      allowedIps: [],
      rateLimitPerMinute: 120,
      createdBy: "user_free",
    },
  };

  // Multi-table lightweight Drizzle query stub scoped to the authenticated org.
  let activeOrgId = "org_a";
  function rowsForTable(table: unknown): unknown[] {
    if (table === schema.organization) {
      const org = orgs[activeOrgId];
      return org ? [org] : [];
    }
    if (table === schema.member) {
      return membersByOrg[activeOrgId] ?? [];
    }
    if (table === schema.user) {
      const first = membersByOrg[activeOrgId]?.[0];
      return first ? [{ id: first.userId, name: first.name }] : [];
    }
    if (table === schema.subscriptions) {
      const plan = plansByOrg[activeOrgId] ?? "free";
      if (plan === "free") return [];
      return [
        {
          id: `sub_${activeOrgId}`,
          organizationId: activeOrgId,
          plan,
          status: "active",
          cancelAtPeriodEnd: false,
          cancelAt: null,
          currentPeriodEnd: new Date("2027-01-12T10:00:00.000Z"),
          trialEnd: null,
          endedAt: null,
          cancellationReason: null,
          paymentFailedAt: null,
          createdAt: nowDate,
        },
      ];
    }
    if (table === schema.planGrants) {
      return [];
    }
    if (table === schema.creditLedger) {
      return ledgerByOrg[activeOrgId] ?? [];
    }
    if (table === schema.storeProducts) {
      return [
        {
          id: "prod_1",
          slug: "pro-kit",
          title: "Pro Kit",
          description: "Everything you need",
          kind: "digital",
          price: 4900,
          compareAtPrice: null,
          tags: ["starter"],
          media: [],
          publishedAt: nowDate,
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      ];
    }
    if (table === schema.storeSettings) {
      return [{ currency: "GBP" }];
    }
    if (table === schema.courses) {
      return [
        {
          id: "crs_1",
          slug: "mcp-101",
          title: "MCP 101",
          summary: "Build agents safely",
          certificates: true,
          cover: null,
          publishedAt: nowDate,
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      ];
    }
    if (table === schema.communityEvents) {
      return [
        {
          id: "evt_1",
          slug: "launch-live",
          title: "Launch Live",
          summary: "Live Q&A",
          startsAt: new Date("2026-12-20T18:00:00.000Z"),
          endsAt: new Date("2026-12-20T19:00:00.000Z"),
          timeZone: "UTC",
          place: "online",
          venueName: "",
          category: "workshop",
          tags: ["mcp"],
          capacity: 100,
          publishedAt: nowDate,
          updatedAt: nowDate,
        },
      ];
    }
    if (table === schema.bookingTypes) {
      return [
        {
          id: "bkt_1",
          slug: "intro-call",
          title: "Intro Call",
          description: "30-minute chat",
          minutes: 30,
          price: 0,
          bufferMinutes: 10,
          noticeMinutes: 60,
          horizonDays: 30,
          position: 0,
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      ];
    }
    return [];
  }

  function queryChain(table: unknown) {
    const result = () => Promise.resolve(rowsForTable(table));
    const chain: Record<string, unknown> = {
      innerJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => result(),
      // biome-ignore lint/suspicious/noThenProperty: Drizzle builders are Promise-like thenables.
      then: (
        resolve: (v: unknown) => unknown,
        reject?: (e: unknown) => unknown,
      ) => result().then(resolve, reject),
    };
    return chain;
  }

  const dbStub = {
    select() {
      return {
        from(table: unknown) {
          return queryChain(table);
        },
      };
    },
  } as unknown as Database;

  const limiter = createKeyRateLimiter({
    windowMs: 60_000,
    now: () => clockMs,
  });

  const deps: CustomerApiV1Deps = {
    db: dbStub,
    limiter,
    appOrigin: TEST_ORIGIN,
    now: () => new Date(clockMs),
    keys: {
      async authenticateKey(token: string) {
        const found = keyTokens[token] ?? null;
        if (found) activeOrgId = found.organizationId;
        return found;
      },
    },
    billing: {
      async entitlements(organizationId: string) {
        return entitlementsFor(plansByOrg[organizationId] ?? "free");
      },
      async recordUsage(
        organizationId: string,
        meter: string,
        quantity: number,
      ) {
        meteringCalls.push({ organizationId, meter, quantity });
        return { counted: true, used: quantity, included: 10_000 };
      },
      seats: {
        async summary() {
          return {
            pricing: "flat" as const,
            used: 1,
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
      async getSummary(organizationId: string) {
        return {
          organizationId,
          plan: plansByOrg[organizationId] ?? "free",
          balance: balances[organizationId] ?? 0,
          lifetimeGranted: 500,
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
      async spendCredits(input: {
        organizationId: string;
        amount: number;
        reason: string;
        idempotencyKey?: string;
        actorUserId?: string | null;
        metadata?: Record<string, unknown>;
      }) {
        spendCalls.push({
          organizationId: input.organizationId,
          amount: input.amount,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          metadata: input.metadata,
        });
        if (input.idempotencyKey) {
          const idemMapKey = `${input.organizationId}::${input.idempotencyKey}`;
          const existing = spendIdemStore.get(idemMapKey);
          if (existing) {
            return {
              balance: existing.balance,
              entry: existing.entry,
              deduplicated: true,
            };
          }
        }
        const current = balances[input.organizationId] ?? 0;
        if (current < input.amount) {
          throw new HTTPException(402, {
            message: "Insufficient credits",
            cause: { code: "INSUFFICIENT_CREDITS" },
          });
        }
        const next = current - input.amount;
        balances[input.organizationId] = next;
        const entry = {
          id: `crd_${spendCalls.length}`,
          organizationId: input.organizationId,
          kind: "debit" as const,
          delta: -input.amount,
          balanceAfter: next,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey ?? null,
          actorUserId: input.actorUserId ?? null,
          metadata: input.metadata ?? null,
          createdAt: new Date(clockMs).toISOString(),
        };
        if (input.idempotencyKey) {
          spendIdemStore.set(
            `${input.organizationId}::${input.idempotencyKey}`,
            {
              balance: next,
              entry,
            },
          );
        }
        return {
          balance: next,
          entry,
          deduplicated: false,
        };
      },
    },
    flags: {
      async evaluateAll(ctx?: { organizationId?: string | null }) {
        return {
          beta_dashboard: ctx?.organizationId === "org_a",
        };
      },
      async isEnabled(key: string, ctx?: { organizationId?: string | null }) {
        return key === "beta_dashboard" && ctx?.organizationId === "org_a";
      },
    },
    roadmap: {
      async listPublic() {
        return {
          items: roadmapItems,
          counts: {
            total: roadmapItems.length,
            underReview: 0,
            planned: 1,
            inProgress: 0,
            shipped: 0,
          },
        };
      },
      async submit(input, actor) {
        return {
          id: "rm_new",
          title: input.title,
          slug: "new-request",
          description: input.description,
          status: "under_review" as const,
          category: input.category,
          voteCount: 1,
          commentCount: 0,
          isPinned: false,
          isPublic: true,
          votedByMe: true,
          authorName: actor.userName ?? null,
          shippedAt: null,
          createdAt: nowDate.toISOString(),
          updatedAt: nowDate.toISOString(),
        };
      },
      async toggleVote(itemId: string) {
        return { itemId, voted: true, voteCount: 13 };
      },
    },
    webhooks: {
      async listEndpoints(organizationId: string) {
        return webhooksByOrg[organizationId] ?? [];
      },
      async createEndpoint(organizationId, createdBy, input) {
        // Run the real SSRF address guard with deterministic DNS stub!
        try {
          await resolveTarget(input.url, {
            allowLocal: false,
            lookup: async (host) => {
              if (host === "hooks.acme.example") {
                return [{ address: "93.184.216.34", family: 4 }];
              }
              return [{ address: "127.0.0.1", family: 4 }];
            },
          });
        } catch (error) {
          if (error instanceof WebhookAddressError) {
            throw new HTTPException(400, {
              message: error.message,
              cause: { code: "SSRF_REFUSED" },
            });
          }
          throw error;
        }
        return {
          id: `owh_${organizationId}_new`,
          organizationId,
          url: input.url,
          description: input.description ?? "",
          events: input.events,
          enabled: true,
          secretHint: "whsec_org_…9999",
          createdBy,
          createdAt: nowDate.toISOString(),
          updatedAt: nowDate.toISOString(),
          secret: "whsec_org_created_once_9999",
        };
      },
      async deleteEndpoint() {
        return { deleted: true as const };
      },
      async listDeliveries(organizationId: string, endpointId?: string) {
        const owned = webhooksByOrg[organizationId] ?? [];
        if (endpointId && !owned.some((e) => e.id === endpointId)) {
          throw new HTTPException(404, {
            message: "Webhook endpoint not found",
            cause: { code: "NOT_FOUND" },
          });
        }
        return endpointId ? (deliveriesByEndpoint[endpointId] ?? []) : [];
      },
    },
  };

  const v1 = customerApiV1Routes(deps);

  async function postMcp(
    token: string | null,
    payload: unknown,
    extraHeaders: Record<string, string> = {},
  ) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return v1.request("/mcp", {
      method: "POST",
      headers,
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    });
  }

  return {
    v1,
    deps,
    postMcp,
    balances,
    spendCalls,
    meteringCalls,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Registry & catalog invariants
// ---------------------------------------------------------------------------

test("Customer MCP registry has 18 tools matching customerMcpToolCatalog with zero admin tools or organizationId params", () => {
  const { deps } = buildMcpTestHarness();
  const registry = createCustomerMcpTools(deps);

  assert.equal(registry.all.length, 18);
  assert.equal(customerMcpToolCatalog.length, 18);
  assert.deepEqual(
    registry.all.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      requiredScope: t.requiredScope,
      readOnly: t.annotations.readOnlyHint,
    })),
    [...customerMcpToolCatalog],
  );

  // No tool accepts organizationId in its input JSON schema
  for (const tool of registry.all) {
    const schemaObj = customerToolInputJsonSchema(tool.inputSchema);
    const props = (schemaObj.properties ?? {}) as Record<string, unknown>;
    assert.equal(
      Object.hasOwn(props, "organizationId"),
      false,
      `Tool ${tool.name} must not accept organizationId`,
    );
  }

  // Zero admin tools exist in the Customer MCP registry
  for (const adminName of [
    "get_admin_overview",
    "list_site_pages",
    "delete_user",
    "list_users",
    "update_feature_flag",
  ]) {
    assert.equal(registry.get(adminName), undefined);
  }
});

// ---------------------------------------------------------------------------
// 2. Transport methods, DNS rebinding guard, auth, IP allowlist, rate limits
// ---------------------------------------------------------------------------

test("Customer MCP: GET/DELETE return 405, foreign Origin returns 403, auth/entitlement/IP/rate-limit enforced", async () => {
  const { v1, postMcp, meteringCalls } = buildMcpTestHarness();

  // GET and DELETE -> 405 METHOD_NOT_ALLOWED with Allow: POST
  for (const method of ["GET", "DELETE"] as const) {
    const res = await v1.request("/mcp", { method });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, "METHOD_NOT_ALLOWED");
  }

  // DNS rebinding guard: foreign Origin -> 403 Origin refused
  const foreign = await postMcp(
    "org_live_acme_full",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { Origin: "https://evil.example" },
  );
  assert.equal(foreign.status, 403);
  const foreignBody = (await foreign.json()) as RpcResponse;
  assert.equal(foreignBody.error?.code, customerMcpRpcErrors.invalidRequest);
  assert.equal(foreignBody.error?.message, "Origin refused");

  // Same-origin is allowed
  const sameOrigin = await postMcp(
    "org_live_acme_full",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { Origin: TEST_ORIGIN },
  );
  assert.equal(sameOrigin.status, 200);

  // Missing token -> 401
  const noAuth = await postMcp(null, {
    jsonrpc: "2.0",
    id: 1,
    method: "ping",
  });
  assert.equal(noAuth.status, 401);
  assert.match(noAuth.headers.get("www-authenticate") ?? "", /^Bearer/);

  // Free plan lacking apiAccess -> 403 UPGRADE_REQUIRED
  const freeRes = await postMcp("org_live_free_key", {
    jsonrpc: "2.0",
    id: 1,
    method: "ping",
  });
  assert.equal(freeRes.status, 403);
  const freeBody = (await freeRes.json()) as RpcResponse;
  assert.equal(freeBody.error?.data?.code, "UPGRADE_REQUIRED");

  // Key without mcp:invoke (or legacy read) -> 403 INSUFFICIENT_SCOPE
  const noMcp = await postMcp("org_live_acme_no_mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "ping",
  });
  assert.equal(noMcp.status, 403);
  const noMcpBody = (await noMcp.json()) as RpcResponse;
  assert.equal(noMcpBody.error?.data?.code, "INSUFFICIENT_SCOPE");

  // IP allowlist enforced -> 403 IP_NOT_ALLOWED
  const blockedIp = await postMcp(
    "org_live_acme_ip_locked",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { [CLIENT_IP_HEADER]: "198.51.100.7" },
  );
  assert.equal(blockedIp.status, 403);
  const blockedIpBody = (await blockedIp.json()) as RpcResponse;
  assert.equal(blockedIpBody.error?.data?.code, "IP_NOT_ALLOWED");

  const allowedIp = await postMcp(
    "org_live_acme_ip_locked",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { [CLIENT_IP_HEADER]: "203.0.113.55" },
  );
  assert.equal(allowedIp.status, 200);

  // Per-key rate limit -> 429 with -32029 and Retry-After
  assert.equal(
    (
      await postMcp("org_live_acme_tight_rl", {
        jsonrpc: "2.0",
        id: 1,
        method: "ping",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await postMcp("org_live_acme_tight_rl", {
        jsonrpc: "2.0",
        id: 2,
        method: "ping",
      })
    ).status,
    200,
  );
  const limited = await postMcp("org_live_acme_tight_rl", {
    jsonrpc: "2.0",
    id: 3,
    method: "ping",
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("x-ratelimit-limit"), "2");
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  const limitedBody = (await limited.json()) as RpcResponse;
  assert.equal(limitedBody.error?.code, customerMcpRpcErrors.rateLimited);

  // Non-blocking apiCalls metering fired
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(meteringCalls.some((c) => c.meter === "apiCalls"));
});

// ---------------------------------------------------------------------------
// 3. Protocol handshake: initialize, notifications/initialized, ping, server/discover
// ---------------------------------------------------------------------------

test("Customer MCP: initialize, notifications/initialized, ping, and 2026-07-28 server/discover", async () => {
  const { postMcp } = buildMcpTestHarness();

  // initialize (2025-11-25)
  const initRes = await postMcp("org_live_acme_full", {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "claude-code", version: "1.0.0" },
    },
  });
  assert.equal(initRes.status, 200);
  const initBody = (await initRes.json()) as RpcResponse;
  assert.equal(initBody.result?.protocolVersion, "2025-11-25");
  assert.deepEqual(initBody.result?.serverInfo, customerMcpServerInfo);

  // notifications/initialized (no id) -> 202 empty
  const notifRes = await postMcp("org_live_acme_full", {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  assert.equal(notifRes.status, 202);
  assert.equal(await notifRes.text(), "");

  // ping -> 200 {}
  const pingRes = await postMcp("org_live_acme_full", {
    jsonrpc: "2.0",
    id: "p1",
    method: "ping",
  });
  assert.equal(pingRes.status, 200);
  const pingBody = (await pingRes.json()) as RpcResponse;
  assert.deepEqual(pingBody.result, {});

  // server/discover under 2026-07-28 modern headers
  const discoverRes = await postMcp(
    "org_live_acme_full",
    {
      jsonrpc: "2.0",
      id: 2,
      method: "server/discover",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": customerMcpModernVersion,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    {
      "MCP-Protocol-Version": customerMcpModernVersion,
      "Mcp-Method": "server/discover",
    },
  );
  assert.equal(discoverRes.status, 200);
  const discoverBody = (await discoverRes.json()) as RpcResponse;
  assert.equal(discoverBody.result?.resultType, "complete");
  assert.equal(discoverBody.result?.cacheScope, "private");
  assert.deepEqual(
    (discoverBody.result?._meta as Record<string, unknown>)?.[
      "io.modelcontextprotocol/serverInfo"
    ],
    customerMcpServerInfo,
  );
});

// ---------------------------------------------------------------------------
// 4. Scope-filtered tools/list & legacy read compatibility
// ---------------------------------------------------------------------------

test("Customer MCP: tools/list filters strictly by key scopes (never leaks out-of-scope or write tools)", async () => {
  const { postMcp, v1 } = buildMcpTestHarness();

  // Narrow key: ["org:read", "credits:read", "mcp:invoke"] -> ONLY 3 read tools!
  const narrowRes = await postMcp("org_live_acme_narrow", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  assert.equal(narrowRes.status, 200);
  const narrowBody = (await narrowRes.json()) as RpcResponse;
  const narrowTools = (
    (narrowBody.result?.tools as Array<{ name: string }> | undefined) ?? []
  ).map((t) => t.name);
  assert.deepEqual(narrowTools, [
    "get_workspace_overview",
    "get_credit_balance",
    "list_credit_ledger",
  ]);
  assert.equal(narrowTools.includes("spend_credits"), false);
  assert.equal(narrowTools.includes("create_webhook"), false);

  // GET /mcp/tools returns the same filtered tool list
  const httpToolsRes = await v1.request("/mcp/tools", {
    headers: { Authorization: "Bearer org_live_acme_narrow" },
  });
  assert.equal(httpToolsRes.status, 200);
  const httpToolsBody = (await httpToolsRes.json()) as {
    endpoint: string;
    tools: Array<{ name: string }>;
  };
  assert.equal(httpToolsBody.endpoint, "/api/v1/mcp");
  assert.deepEqual(
    httpToolsBody.tools.map((t) => t.name),
    ["get_workspace_overview", "get_credit_balance", "list_credit_ledger"],
  );

  // Legacy "read" key -> discovers all 14 read-only tools, ZERO write tools
  const legacyRes = await postMcp("org_live_acme_legacy_read", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
  });
  assert.equal(legacyRes.status, 200);
  const legacyBody = (await legacyRes.json()) as RpcResponse;
  const legacyTools = legacyBody.result?.tools as Array<{
    name: string;
    annotations: { readOnlyHint: boolean };
  }>;
  assert.equal(legacyTools.length, 14);
  for (const t of legacyTools) {
    assert.equal(t.annotations.readOnlyHint, true);
  }
  assert.equal(
    legacyTools.some((t) => t.name === "spend_credits"),
    false,
  );
  assert.equal(
    legacyTools.some((t) => t.name === "create_webhook"),
    false,
  );

  // Full key -> discovers all 18 customer tools
  const fullRes = await postMcp("org_live_acme_full", {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/list",
  });
  assert.equal(fullRes.status, 200);
  const fullBody = (await fullRes.json()) as RpcResponse;
  const fullTools = (fullBody.result?.tools as unknown[] | undefined) ?? [];
  assert.equal(fullTools.length, 18);
});

// ---------------------------------------------------------------------------
// 5. Zero admin tool leakage & out-of-scope tools/call enforcement
// ---------------------------------------------------------------------------

test("Customer MCP: admin tools return NOT_FOUND and out-of-scope tools return INSUFFICIENT_SCOPE", async () => {
  const { postMcp } = buildMcpTestHarness();

  // Calling admin tools -> isError: true with NOT_FOUND
  for (const adminTool of [
    "get_admin_overview",
    "list_site_pages",
    "delete_user",
  ]) {
    const res = await postMcp("org_live_acme_full", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: adminTool, arguments: {} },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as RpcResponse;
    const result = body.result as unknown as CallToolResult;
    assert.equal(result.isError, true);
    assert.equal(
      (result.structuredContent.error as { code: string }).code,
      "NOT_FOUND",
    );
  }

  // Out-of-scope write tool called with narrow read-only key -> INSUFFICIENT_SCOPE
  const denied = await postMcp("org_live_acme_narrow", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "spend_credits",
      arguments: { amount: 10, reason: "Unauthorized attempt" },
    },
  });
  assert.equal(denied.status, 200);
  const deniedBody = (await denied.json()) as RpcResponse;
  const deniedResult = deniedBody.result as unknown as CallToolResult;
  assert.equal(deniedResult.isError, true);
  assert.equal(
    (deniedResult.structuredContent.error as { code: string }).code,
    "INSUFFICIENT_SCOPE",
  );
});

// ---------------------------------------------------------------------------
// 6. Cross-tenant isolation & strict input rejection of organizationId
// ---------------------------------------------------------------------------

test("Customer MCP: strictly tenant-pinned to key.organizationId and rejects organizationId overrides", async () => {
  const { postMcp } = buildMcpTestHarness();

  // Attempting to pass organizationId is rejected by strict Zod schema
  const spoofed = await postMcp("org_live_acme_full", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "get_workspace_overview",
      arguments: { organizationId: "org_b" },
    },
  });
  const spoofedBody = (await spoofed.json()) as RpcResponse;
  const spoofedResult = spoofedBody.result as unknown as CallToolResult;
  assert.equal(spoofedResult.isError, true);
  assert.equal(
    (spoofedResult.structuredContent.error as { code: string }).code,
    "INVALID_INPUT",
  );

  // Acme overview returns org_a; Beta overview returns org_b
  const acmeOverview = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_workspace_overview", arguments: {} },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(acmeOverview.isError, false);
  assert.equal(
    (acmeOverview.structuredContent.organization as { id: string }).id,
    "org_a",
  );

  const betaOverview = (
    (await (
      await postMcp("org_live_beta_full", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_workspace_overview", arguments: {} },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(betaOverview.isError, false);
  assert.equal(
    (betaOverview.structuredContent.organization as { id: string }).id,
    "org_b",
  );

  // Acme cannot read Beta's webhook deliveries -> NOT_FOUND
  const crossDeliveries = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "list_webhook_deliveries",
          arguments: { endpointId: "owh_b1" },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(crossDeliveries.isError, true);
  assert.equal(
    (crossDeliveries.structuredContent.error as { code: string }).code,
    "NOT_FOUND",
  );

  // Acme CAN read its own webhook deliveries
  const ownDeliveries = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "list_webhook_deliveries",
          arguments: { endpointId: "owh_a1" },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(ownDeliveries.isError, false);
  assert.equal((ownDeliveries.structuredContent.data as unknown[]).length, 1);
});

// ---------------------------------------------------------------------------
// 7. spend_credits idempotency, list_webhooks redaction, create_webhook SSRF guard
// ---------------------------------------------------------------------------

test("Customer MCP: spend_credits idempotency, list_webhooks secret redaction, and create_webhook SSRF guard", async () => {
  const { postMcp, balances, spendCalls } = buildMcpTestHarness();

  // spend_credits with idempotencyKey & referenceId
  const firstSpend = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "spend_credits",
          arguments: {
            amount: 45,
            reason: "Agent workflow run",
            referenceId: "run_99",
            idempotencyKey: "mcp-spend-001",
          },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(firstSpend.isError, false);
  assert.equal(firstSpend.structuredContent.balance, 455);
  assert.equal(firstSpend.structuredContent.deduplicated, false);
  assert.equal(balances.org_a, 455);
  assert.equal(balances.org_b, 1_000);
  assert.equal(spendCalls[0]?.idempotencyKey, "mcp-spend-001");
  assert.equal(spendCalls[0]?.metadata?.referenceId, "run_99");

  // Repeat with same idempotencyKey -> deduplicated, balance unchanged
  const repeatSpend = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "spend_credits",
          arguments: {
            amount: 45,
            reason: "Agent workflow run",
            referenceId: "run_99",
            idempotencyKey: "mcp-spend-001",
          },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(repeatSpend.isError, false);
  assert.equal(repeatSpend.structuredContent.balance, 455);
  assert.equal(repeatSpend.structuredContent.deduplicated, true);
  assert.equal(balances.org_a, 455);

  // list_webhooks NEVER returns signing secrets (even if mock row carried one)
  const listHooks = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_webhooks", arguments: {} },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(listHooks.isError, false);
  const rawText = listHooks.content[0]?.text ?? "";
  assert.equal(rawText.includes("MUST_NEVER_LEAK"), false);
  const listedHooks = listHooks.structuredContent.data as Array<
    Record<string, unknown>
  >;
  assert.equal(listedHooks.length, 1);
  assert.equal("secret" in (listedHooks[0] ?? {}), false);
  assert.equal(listedHooks[0]?.secretHint, "whsec_org_…1111");

  // create_webhook enforces SSRF guard (blocks loopback/private URL)
  const ssrfAttempt = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "create_webhook",
          arguments: {
            url: "https://internal.local/hook",
            description: "SSRF probe",
            events: ["member.joined"],
          },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(ssrfAttempt.isError, true);
  assert.equal(
    (ssrfAttempt.structuredContent.error as { code: string }).code,
    "SSRF_REFUSED",
  );

  // create_webhook succeeds for a valid public HTTPS endpoint
  const createdHook = (
    (await (
      await postMcp("org_live_acme_full", {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "create_webhook",
          arguments: {
            url: "https://hooks.acme.example/new",
            description: "Production hook",
            events: ["member.joined"],
          },
        },
      })
    ).json()) as RpcResponse
  ).result as unknown as CallToolResult;
  assert.equal(createdHook.isError, false);
  assert.equal(createdHook.structuredContent.organizationId, "org_a");
});

// ---------------------------------------------------------------------------
// 8. End-to-end execution check across all remaining Customer MCP tools
// ---------------------------------------------------------------------------

test("Customer MCP: remaining workspace, billing, flags, roadmap, and catalogue tools execute cleanly", async () => {
  const { postMcp } = buildMcpTestHarness();

  const calls: Array<{ name: string; args: Record<string, unknown> }> = [
    { name: "list_workspace_members", args: {} },
    { name: "get_billing_status", args: {} },
    { name: "get_credit_balance", args: {} },
    { name: "list_credit_ledger", args: {} },
    { name: "evaluate_feature_flags", args: {} },
    { name: "check_feature_flag", args: { key: "beta_dashboard" } },
    { name: "list_roadmap_items", args: {} },
    {
      name: "submit_roadmap_item",
      args: { title: "Audit log export", description: "CSV download" },
    },
    { name: "vote_roadmap_item", args: { itemId: "rm_1" } },
    { name: "list_store_products", args: {} },
    { name: "list_courses", args: {} },
    { name: "list_upcoming_events", args: {} },
    { name: "list_booking_types", args: {} },
  ];

  for (const [idx, call] of calls.entries()) {
    const res = await postMcp("org_live_acme_full", {
      jsonrpc: "2.0",
      id: idx + 1,
      method: "tools/call",
      params: { name: call.name, arguments: call.args },
    });
    assert.equal(res.status, 200, `${call.name} should return 200`);
    const body = (await res.json()) as RpcResponse;
    const result = body.result as unknown as CallToolResult;
    assert.equal(
      result.isError,
      false,
      `${call.name} failed: ${result.content[0]?.text}`,
    );
  }
});
