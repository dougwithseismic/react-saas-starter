import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "../../src/lib/context.js";
import {
  isIpAllowed,
  isValidIpOrCidr,
} from "../../src/modules/admin-api/ip-cidr.js";
import { adminApiKeyAuth } from "../../src/modules/admin-api/middleware.js";
import {
  adminKeyCanUseTool,
  checkAdminRouteScope,
  isDestructiveAdminRoute,
  isSessionOnlyAdminRoute,
  requiredAdminRouteScopes,
  requiredAdminToolScopes,
} from "../../src/modules/admin-api/scopes.js";
import type {
  AdminApiKeys,
  AuthenticatedAdminApiKey,
} from "../../src/modules/admin-api/service.js";
import { isAdminApiKeyToken } from "../../src/modules/admin-api/service.js";

describe("PRD 172 — IPv4/IPv6 CIDR allowlist", () => {
  it("allows any IP when the allowlist is empty", () => {
    assert.equal(isIpAllowed("203.0.113.10", []), true);
    assert.equal(isIpAllowed(null, []), true);
    assert.equal(isIpAllowed("unknown", []), true);
  });

  it("fails closed when an allowlist is set and client IP is missing or invalid", () => {
    assert.equal(isIpAllowed(null, ["203.0.113.10"]), false);
    assert.equal(isIpAllowed("unknown", ["203.0.113.10"]), false);
    assert.equal(isIpAllowed("not-an-ip", ["203.0.113.10"]), false);
  });

  it("matches exact IPv4, IPv4 CIDR, and IPv4-mapped IPv6 addresses", () => {
    assert.equal(isIpAllowed("203.0.113.10", ["203.0.113.10"]), true);
    assert.equal(isIpAllowed("203.0.113.11", ["203.0.113.10"]), false);
    assert.equal(isIpAllowed("10.0.5.42", ["10.0.0.0/16"]), true);
    assert.equal(isIpAllowed("10.1.5.42", ["10.0.0.0/16"]), false);
    assert.equal(isIpAllowed("::ffff:203.0.113.10", ["203.0.113.0/24"]), true);
  });

  it("matches exact IPv6 and IPv6 CIDR ranges", () => {
    assert.equal(isIpAllowed("2001:db8::42", ["2001:db8::/32"]), true);
    assert.equal(isIpAllowed("2001:db9::42", ["2001:db8::/32"]), false);
    assert.equal(isIpAllowed("::1", ["::1"]), true);
  });

  it("validates CIDR syntax strictly", () => {
    assert.equal(isValidIpOrCidr("203.0.113.10"), true);
    assert.equal(isValidIpOrCidr("10.0.0.0/24"), true);
    assert.equal(isValidIpOrCidr("2001:db8::/32"), true);
    assert.equal(isValidIpOrCidr("10.0.0.0/33"), false);
    assert.equal(isValidIpOrCidr("2001:db8::/129"), false);
    assert.equal(isValidIpOrCidr("999.0.0.1"), false);
    assert.equal(isValidIpOrCidr("example.com"), false);
  });
});

describe("PRD 172 — Admin REST & MCP scope policy", () => {
  it("recognizes adm_live_ and adm_test_ prefixes only", () => {
    assert.equal(isAdminApiKeyToken("adm_live_abc"), true);
    assert.equal(isAdminApiKeyToken("adm_test_abc"), true);
    assert.equal(isAdminApiKeyToken("org_live_abc"), false);
    assert.equal(isAdminApiKeyToken("sst_abc"), false);
  });

  it("marks /api/admin/api-keys* as session-only", () => {
    assert.equal(isSessionOnlyAdminRoute("/api/admin/api-keys"), true);
    assert.equal(
      isSessionOnlyAdminRoute("/api/admin/api-keys/revoke-all"),
      true,
    );
    assert.equal(isSessionOnlyAdminRoute("/api/admin/api-keys/admk_123"), true);
    assert.equal(isSessionOnlyAdminRoute("/api/admin/overview"), false);
  });

  it("lets admin:read satisfy all domain GET endpoints but never writes", () => {
    assert.equal(
      checkAdminRouteScope("GET", "/api/admin/pages", ["admin:read"]).ok,
      true,
    );
    assert.equal(
      checkAdminRouteScope("GET", "/api/admin/users", ["admin:read"]).ok,
      true,
    );
    assert.equal(
      checkAdminRouteScope("GET", "/api/admin/credits", ["admin:read"]).ok,
      true,
    );
    const writeCheck = checkAdminRouteScope("POST", "/api/admin/pages", [
      "admin:read",
    ]);
    assert.equal(writeCheck.ok, false);
    if (!writeCheck.ok) assert.equal(writeCheck.missing, "content:write");
  });

  it("requires explicit admin:destructive on high-risk deletes and refunds", () => {
    assert.equal(
      isDestructiveAdminRoute("DELETE", "/api/admin/users/u_1"),
      true,
    );
    assert.equal(
      isDestructiveAdminRoute("POST", "/api/admin/store/orders/ord_1/refund"),
      true,
    );
    assert.deepEqual(
      requiredAdminRouteScopes("DELETE", "/api/admin/users/u_1"),
      ["users:write", "admin:destructive"],
    );
    assert.equal(
      checkAdminRouteScope("DELETE", "/api/admin/users/u_1", ["users:write"])
        .ok,
      false,
    );
    assert.equal(
      checkAdminRouteScope("DELETE", "/api/admin/users/u_1", [
        "users:write",
        "admin:destructive",
      ]).ok,
      true,
    );
  });

  it("enforces mcp:invoke, domain scopes, and admin:destructive on MCP tools", () => {
    const readTool = {
      name: "list_site_pages",
      annotations: { readOnlyHint: true, destructiveHint: false },
    };
    const writeTool = {
      name: "publish_page",
      annotations: { readOnlyHint: false, destructiveHint: false },
    };
    const deleteTool = {
      name: "delete_user",
      annotations: { readOnlyHint: false, destructiveHint: true },
    };

    assert.equal(adminKeyCanUseTool(["admin:read"], readTool).ok, false);
    assert.equal(
      adminKeyCanUseTool(["admin:read", "mcp:invoke"], readTool).ok,
      true,
    );
    assert.equal(
      adminKeyCanUseTool(["admin:read", "mcp:invoke"], writeTool).ok,
      false,
    );
    assert.equal(
      adminKeyCanUseTool(["content:write", "mcp:invoke"], writeTool).ok,
      true,
    );
    assert.ok(
      requiredAdminToolScopes(deleteTool).includes("admin:destructive"),
    );
    assert.equal(
      adminKeyCanUseTool(["users:write", "mcp:invoke"], deleteTool).ok,
      false,
    );
    assert.equal(
      adminKeyCanUseTool(
        ["users:write", "mcp:invoke", "admin:destructive"],
        deleteTool,
      ).ok,
      true,
    );
  });
});

describe("PRD 172 — adminApiKeyAuth middleware", () => {
  function makeApp(key: AuthenticatedAdminApiKey | null, maxCalls = 10) {
    let calls = 0;
    const fakeService = {
      authenticate: async (token: string) =>
        key && token === "adm_test_validtoken" ? key : null,
      takeRateLimit: () => {
        calls += 1;
        return {
          allowed: calls <= maxCalls,
          limit: maxCalls,
          remaining: Math.max(0, maxCalls - calls),
          resetAtSeconds: 1_900_000_000,
          retryAfterSeconds: calls <= maxCalls ? 0 : 42,
        };
      },
    } as unknown as AdminApiKeys;

    const app = new Hono<AppEnv>();
    app.use("/api/admin/*", adminApiKeyAuth(fakeService));
    app.get("/api/admin/pages", (c) =>
      c.json({ ok: true, keyId: c.get("adminApiKey")?.id ?? null }),
    );
    app.post("/api/admin/pages", (c) => c.json({ ok: true }));
    app.get("/api/admin/api-keys", (c) => c.json({ ok: true }));
    return app;
  }

  const baseKey: AuthenticatedAdminApiKey = {
    id: "admk_1",
    name: "Test key",
    prefix: "adm_test_valid",
    scopes: ["content:read"],
    allowedIps: ["203.0.113.0/24"],
    rateLimitPerMinute: 2,
    createdBy: "user_1",
    createdByEmail: "admin@example.com",
  };

  it("blocks session-only /api/admin/api-keys* for any admin API key", async () => {
    const app = makeApp(baseKey);
    const res = await app.request("/api/admin/api-keys", {
      headers: {
        authorization: "Bearer adm_test_validtoken",
        "x-forwarded-for": "203.0.113.10",
      },
    });
    assert.equal(res.status, 403);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, "FORBIDDEN");
  });

  it("rejects invalid tokens with 401 and WWW-Authenticate", async () => {
    const app = makeApp(baseKey);
    const res = await app.request("/api/admin/pages", {
      headers: { authorization: "Bearer adm_test_wrong" },
    });
    assert.equal(res.status, 401);
    assert.ok(res.headers.get("www-authenticate")?.includes("invalid_token"));
  });

  it("enforces IP CIDR allowlist with 403 IP_NOT_ALLOWED", async () => {
    const app = makeApp(baseKey);
    const denied = await app.request("/api/admin/pages", {
      headers: {
        authorization: "Bearer adm_test_validtoken",
        "x-real-ip": "198.51.100.5",
      },
    });
    assert.equal(denied.status, 403);
    const body = (await denied.json()) as { error: { code: string } };
    assert.equal(body.error.code, "IP_NOT_ALLOWED");
  });

  it("enforces scopes, sets X-RateLimit-* headers, and returns 429 when exceeded", async () => {
    const app = makeApp({ ...baseKey, allowedIps: [] }, 2);
    const ok1 = await app.request("/api/admin/pages", {
      headers: { authorization: "Bearer adm_test_validtoken" },
    });
    assert.equal(ok1.status, 200);
    assert.equal(ok1.headers.get("x-ratelimit-limit"), "2");
    assert.equal(ok1.headers.get("x-ratelimit-remaining"), "1");

    const forbidden = await app.request("/api/admin/pages", {
      method: "POST",
      headers: { authorization: "Bearer adm_test_validtoken" },
    });
    assert.equal(forbidden.status, 403);
    const fbBody = (await forbidden.json()) as { error: { code: string } };
    assert.equal(fbBody.error.code, "INSUFFICIENT_SCOPE");

    const limited = await app.request("/api/admin/pages", {
      headers: { authorization: "Bearer adm_test_validtoken" },
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "42");
  });
});
