/*
 * Customer REST API v1 middleware (PRD 173):
 * - Bearer org API key authentication (`org_live_...` / `org_test_...`)
 * - Plan `apiAccess` entitlement enforcement (`403 UPGRADE_REQUIRED`)
 * - Per-key IP/CIDR allowlist enforcement (`403 IP_NOT_ALLOWED`)
 * - Per-key sliding-window rate limiting (`429 RATE_LIMITED` + X-RateLimit-* headers)
 * - Non-blocking `apiCalls` usage metering
 * - Granular scope enforcement with legacy `read`/`write` backward compatibility
 * - `Idempotency-Key` request hashing, replay (`Idempotency-Replayed: true`), and
 *   payload mismatch detection (`409 IDEMPOTENCY_CONFLICT`)
 */
import { createHash, randomUUID } from "node:crypto";
import {
  hasFeature,
  type OrgApiKeyScope,
  orgKeyHasScope,
  upgradeRequiredCode,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  createKeyRateLimiter,
  isIpAllowed,
  type KeyRateLimiter,
} from "../../lib/ip-allowlist.js";
import type { Logger } from "../../lib/logger.js";
import type { Billing } from "../billing/service.js";
import type { AuthenticatedOrgApiKey, OrgApiKeys } from "../org-api/keys.js";

const { apiIdempotencyKeys } = schema;

const bearerPattern = /^Bearer\s+(org_(?:live|test)_\S+)$/i;
const MAX_IDEMPOTENCY_KEY_LENGTH = 128;
const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type CustomerApiBilling = Pick<Billing, "entitlements">;
export type CustomerApiMetering = Pick<Billing, "recordUsage">;

export type RequireCustomerApiKeyOptions = {
  limiter?: KeyRateLimiter;
  logger?: Pick<Logger, "warn">;
  /** Optional override for extracting client IP (defaults to server-stamped CLIENT_IP_HEADER). */
  getClientIp?: (c: Context) => string | null;
};

function extractOrgBearerToken(c: Context): string | null {
  const header = c.req.header("authorization");
  if (!header) return null;
  const match = bearerPattern.exec(header.trim());
  return match?.[1] ?? null;
}

function defaultClientIp(c: Context): string | null {
  return c.req.header(CLIENT_IP_HEADER)?.trim() || null;
}

/**
 * Authenticates an organisation API key for `/api/v1/*`, enforces `apiAccess`
 * entitlement, IP allowlist, per-key sliding-window rate limits, and fires
 * non-blocking `apiCalls` usage metering.
 */
export function requireCustomerApiKey(
  keys: Pick<OrgApiKeys, "authenticateKey">,
  billing: CustomerApiBilling,
  metering: CustomerApiMetering,
  options: RequireCustomerApiKeyOptions = {},
) {
  const limiter = options.limiter ?? createKeyRateLimiter();
  const logger = options.logger ?? { warn() {} };
  const getClientIp = options.getClientIp ?? defaultClientIp;

  return createMiddleware<AppEnv>(async (c, next) => {
    const token = extractOrgBearerToken(c);
    if (!token) {
      c.header("WWW-Authenticate", 'Bearer realm="api-v1"');
      throw new HTTPException(401, {
        message: "Missing or invalid Bearer API key",
        cause: { code: "UNAUTHORIZED" },
      });
    }

    const clientIp = getClientIp(c);
    const key = await keys.authenticateKey(token, { clientIp });
    if (!key) {
      c.header(
        "WWW-Authenticate",
        'Bearer realm="api-v1", error="invalid_token"',
      );
      throw new HTTPException(401, {
        message: "Invalid, expired, or revoked API key",
        cause: { code: "UNAUTHORIZED" },
      });
    }

    const entitlements = await billing.entitlements(key.organizationId);
    if (!hasFeature(entitlements, "apiAccess")) {
      throw new HTTPException(403, {
        message:
          "Customer API v1 isn't included in this organisation's plan. Upgrade in Billing to enable API access.",
        cause: { code: upgradeRequiredCode },
      });
    }

    if (!isIpAllowed(clientIp, key.allowedIps)) {
      throw new HTTPException(403, {
        message: "This IP address is not allowed to use this API key",
        cause: { code: "IP_NOT_ALLOWED" },
      });
    }

    const rl = limiter.check(key.id, key.rateLimitPerMinute);
    c.header("X-RateLimit-Limit", String(rl.limit));
    c.header("X-RateLimit-Remaining", String(rl.remaining));
    c.header("X-RateLimit-Reset", String(rl.resetEpochSeconds));
    if (!rl.allowed) {
      c.header("Retry-After", String(rl.retryAfterSeconds));
      throw new HTTPException(429, {
        message: "Rate limit exceeded for this API key. Try again shortly.",
        cause: { code: "RATE_LIMITED" },
      });
    }

    // Fire `apiCalls` usage metering asynchronously so request latency stays low.
    void metering
      .recordUsage(key.organizationId, "apiCalls", 1, randomUUID())
      .catch((error: unknown) => {
        logger.warn(
          {
            organizationId: key.organizationId,
            keyId: key.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Customer API v1: metering apiCalls failed",
        );
      });

    c.set("orgApiKey", key);
    await next();
  });
}

/**
 * Ensures the authenticated organisation API key holds `scope` (supporting
 * backward-compatible legacy `"read"` / `"write"` scopes via `orgKeyHasScope`).
 */
export function requireOrgScope(scope: OrgApiKeyScope) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const key = c.get("orgApiKey");
    if (!key) {
      c.header("WWW-Authenticate", 'Bearer realm="api-v1"');
      throw new HTTPException(401, {
        message: "Authentication required",
        cause: { code: "UNAUTHORIZED" },
      });
    }
    if (!orgKeyHasScope(key.scopes, scope)) {
      throw new HTTPException(403, {
        message: `This API key lacks the required "${scope}" scope`,
        cause: { code: "INSUFFICIENT_SCOPE" },
      });
    }
    await next();
  });
}

/** Reads the authenticated org API key from context, throwing 401 if absent. */
export function authenticatedOrgKey(
  c: Context<AppEnv>,
): AuthenticatedOrgApiKey {
  const key = c.get("orgApiKey");
  if (!key) {
    throw new HTTPException(401, {
      message: "Authentication required",
      cause: { code: "UNAUTHORIZED" },
    });
  }
  return key;
}

// ---------------------------------------------------------------------------
// Idempotency-Key support for mutating Customer API v1 endpoints
// ---------------------------------------------------------------------------

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = canonicalize(entry);
    }
  }
  return sorted;
}

/** Computes a deterministic SHA-256 hex digest over canonicalized JSON body. */
export function hashIdempotencyBody(body: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(body ?? null)))
    .digest("hex");
}

export type IdempotencyRecord = {
  organizationId: string;
  idempotencyKey: string;
  method: string;
  path: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
  expiresAt: Date;
};

export type IdempotencyStore = {
  find(lookup: {
    organizationId: string;
    idempotencyKey: string;
    method: string;
    path: string;
  }): Promise<IdempotencyRecord | null>;
  save(record: IdempotencyRecord): Promise<void>;
};

export function createDbIdempotencyStore(db: Database): IdempotencyStore {
  return {
    async find({ organizationId, idempotencyKey, method, path }) {
      const [row] = await db
        .select()
        .from(apiIdempotencyKeys)
        .where(
          and(
            eq(apiIdempotencyKeys.organizationId, organizationId),
            eq(apiIdempotencyKeys.idempotencyKey, idempotencyKey),
            eq(apiIdempotencyKeys.method, method),
            eq(apiIdempotencyKeys.path, path),
          ),
        )
        .limit(1);
      if (!row) return null;
      return {
        organizationId: row.organizationId,
        idempotencyKey: row.idempotencyKey,
        method: row.method,
        path: row.path,
        requestHash: row.requestHash,
        statusCode: row.statusCode,
        responseBody: row.responseBody,
        expiresAt: row.expiresAt,
      };
    },
    async save(record) {
      await db
        .insert(apiIdempotencyKeys)
        .values({
          id: `idem_${randomUUID()}`,
          organizationId: record.organizationId,
          idempotencyKey: record.idempotencyKey,
          method: record.method,
          path: record.path,
          requestHash: record.requestHash,
          statusCode: record.statusCode,
          responseBody: record.responseBody,
          expiresAt: record.expiresAt,
        })
        .onConflictDoUpdate({
          target: [
            apiIdempotencyKeys.organizationId,
            apiIdempotencyKeys.idempotencyKey,
            apiIdempotencyKeys.method,
            apiIdempotencyKeys.path,
          ],
          set: {
            requestHash: record.requestHash,
            statusCode: record.statusCode,
            responseBody: record.responseBody,
            expiresAt: record.expiresAt,
          },
        });
    },
  };
}

export type WithIdempotencyOptions = {
  ttlMs?: number;
  now?: () => Date;
  store?: IdempotencyStore;
};

/**
 * Wraps mutating `/api/v1/*` handlers with `Idempotency-Key` support:
 * - No `Idempotency-Key` header -> runs handler normally.
 * - Header > 128 chars -> `400 INVALID_REQUEST`.
 * - Matching unexpired key with identical SHA-256 request body hash -> replays
 *   cached `(statusCode, responseBody)` with `Idempotency-Replayed: true`.
 * - Matching unexpired key with different body hash -> `409 IDEMPOTENCY_CONFLICT`.
 */
export function withIdempotency(
  db: Database,
  options: WithIdempotencyOptions = {},
) {
  const store = options.store ?? createDbIdempotencyStore(db);
  const ttlMs = options.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS;
  const now = options.now ?? (() => new Date());

  return async function runIdempotent<T, S extends ContentfulStatusCode>(
    c: Context<AppEnv>,
    requestBody: unknown,
    work: (idempotencyKey: string | undefined) => Promise<{
      status: S;
      body: T;
    }>,
  ): Promise<{ status: S; body: T; replayed: boolean }> {
    const rawHeader = c.req.header("idempotency-key")?.trim();
    if (!rawHeader) {
      const result = await work(undefined);
      return { status: result.status, body: result.body, replayed: false };
    }
    if (rawHeader.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new HTTPException(400, {
        message: `Idempotency-Key header must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
        cause: { code: "INVALID_REQUEST" },
      });
    }

    const key = authenticatedOrgKey(c);
    const method = c.req.method.toUpperCase();
    const path = c.req.path;
    const requestHash = hashIdempotencyBody(requestBody);
    const current = now();

    const existing = await store.find({
      organizationId: key.organizationId,
      idempotencyKey: rawHeader,
      method,
      path,
    });

    if (existing && existing.expiresAt.getTime() > current.getTime()) {
      if (existing.requestHash !== requestHash) {
        throw new HTTPException(409, {
          message:
            "This Idempotency-Key was already used with a different request payload",
          cause: { code: "IDEMPOTENCY_CONFLICT" },
        });
      }
      c.header("Idempotency-Replayed", "true");
      return {
        status: existing.statusCode as S,
        body: existing.responseBody as T,
        replayed: true,
      };
    }

    const result = await work(rawHeader);
    await store.save({
      organizationId: key.organizationId,
      idempotencyKey: rawHeader,
      method,
      path,
      requestHash,
      statusCode: result.status,
      responseBody: result.body,
      expiresAt: new Date(current.getTime() + ttlMs),
    });
    return { status: result.status, body: result.body, replayed: false };
  };
}
