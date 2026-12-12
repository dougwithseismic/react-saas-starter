import { createHash, randomUUID } from "node:crypto";
import {
  type ApiSecurityEvent,
  type ApiSecurityEventQuery,
  type ApiSecurityEventType,
  type ApiSecurityOverview,
  type ApiSecurityPolicy,
  type ApiSecurityPolicyUpdate,
  type ApiSecuritySurface,
  apiSecurityEventTypes,
  apiSecurityPolicyUpdateSchema,
  apiSecuritySurfaces,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lt,
  or,
  type SQL,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";

const DEFAULT_POLICY_ID = "default";
const DAY_MS = 86_400_000;
const RETENTION_DAYS = 30;
const surfaceSet = new Set<string>(apiSecuritySurfaces);
const eventTypeSet = new Set<string>(apiSecurityEventTypes);

export type ApiSecurityOptions = {
  now?: () => Date;
  logger?: Logger;
  /** Short TTL cache for hot-path policy checks (default 5s; 0 in tests). */
  cacheMs?: number;
  /** Optional per-install salt for hashing client IPs in security events. */
  ipHashSalt?: string;
};

export type RecordSecurityEventInput = {
  surface: ApiSecuritySurface;
  eventType: ApiSecurityEventType;
  keyPrefix?: string | null;
  organizationId?: string | null;
  clientIp?: string | null;
  method?: string | null;
  pathOrTool: string;
  detail?: string;
};

export type ApiSecurityService = ReturnType<typeof createApiSecurity>;

const defaultPolicy: ApiSecurityPolicy = {
  customerApiEnabled: true,
  customerMcpEnabled: true,
  adminApiKeysEnabled: true,
  adminMcpKeysEnabled: true,
  requireApprovalForDestructiveMcp: true,
  maxKeyExpiryDays: null,
  defaultRateLimitPerMinute: 120,
  updatedBy: null,
  updatedAt: null,
};

function hashIp(ip: string | null | undefined, salt: string): string | null {
  if (!ip || ip === "unknown") return null;
  return createHash("sha256")
    .update(`${salt}:${ip.trim()}`)
    .digest("hex")
    .slice(0, 16);
}

function toPolicyDto(
  row: typeof schema.apiSecurityPolicies.$inferSelect | undefined,
): ApiSecurityPolicy {
  if (!row) return { ...defaultPolicy };
  return {
    customerApiEnabled: row.customerApiEnabled,
    customerMcpEnabled: row.customerMcpEnabled,
    adminApiKeysEnabled: row.adminApiKeysEnabled,
    adminMcpKeysEnabled: row.adminMcpKeysEnabled,
    requireApprovalForDestructiveMcp: row.requireApprovalForDestructiveMcp,
    maxKeyExpiryDays: row.maxKeyExpiryDays ?? null,
    defaultRateLimitPerMinute: row.defaultRateLimitPerMinute,
    updatedBy: row.updatedBy ?? null,
    updatedAt: row.updatedAt?.toISOString() ?? null,
  };
}

function toEventDto(
  row: typeof schema.apiSecurityEvents.$inferSelect,
): ApiSecurityEvent {
  return {
    id: row.id,
    surface: surfaceSet.has(row.surface)
      ? (row.surface as ApiSecuritySurface)
      : "admin_api",
    eventType: eventTypeSet.has(row.eventType)
      ? (row.eventType as ApiSecurityEventType)
      : "invalid_key",
    keyPrefix: row.keyPrefix ?? null,
    organizationId: row.organizationId ?? null,
    ipHash: row.ipHash ?? null,
    method: row.method ?? null,
    pathOrTool: row.pathOrTool,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Manages persisted API & MCP security policies, emergency surface kill
 * switches, and privacy-preserving security event telemetry (PRD 175).
 */
export function createApiSecurity(
  db: Database,
  options: ApiSecurityOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const cacheMs = options.cacheMs ?? 5_000;
  const ipHashSalt = options.ipHashSalt ?? "api-security-v1";
  const {
    apiSecurityPolicies: policies,
    apiSecurityEvents: events,
    adminApiKeys,
    orgApiKeys,
  } = schema;

  let cachedPolicy: { value: ApiSecurityPolicy; expiresAt: number } | null =
    null;

  async function getPolicy(): Promise<ApiSecurityPolicy> {
    const nowMs = now().getTime();
    if (cacheMs > 0 && cachedPolicy && cachedPolicy.expiresAt > nowMs) {
      return cachedPolicy.value;
    }
    const [row] = await db
      .select()
      .from(policies)
      .where(eq(policies.id, DEFAULT_POLICY_ID))
      .limit(1);
    const value = toPolicyDto(row);
    if (cacheMs > 0) {
      cachedPolicy = { value, expiresAt: nowMs + cacheMs };
    }
    return value;
  }

  async function updatePolicy(
    actorUserId: string,
    rawPatch: ApiSecurityPolicyUpdate,
  ): Promise<ApiSecurityPolicy> {
    const parsed = apiSecurityPolicyUpdateSchema.safeParse(rawPatch);
    if (!parsed.success) {
      throw new HTTPException(400, {
        message: parsed.error.issues[0]?.message ?? "Invalid security policy",
      });
    }
    const patch = parsed.data;
    const current = await getPolicy();
    const at = now();
    const next = {
      customerApiEnabled:
        patch.customerApiEnabled ?? current.customerApiEnabled,
      customerMcpEnabled:
        patch.customerMcpEnabled ?? current.customerMcpEnabled,
      adminApiKeysEnabled:
        patch.adminApiKeysEnabled ?? current.adminApiKeysEnabled,
      adminMcpKeysEnabled:
        patch.adminMcpKeysEnabled ?? current.adminMcpKeysEnabled,
      requireApprovalForDestructiveMcp:
        patch.requireApprovalForDestructiveMcp ??
        current.requireApprovalForDestructiveMcp,
      maxKeyExpiryDays:
        patch.maxKeyExpiryDays !== undefined
          ? patch.maxKeyExpiryDays
          : current.maxKeyExpiryDays,
      defaultRateLimitPerMinute:
        patch.defaultRateLimitPerMinute ?? current.defaultRateLimitPerMinute,
    };

    const [saved] = await db
      .insert(policies)
      .values({
        id: DEFAULT_POLICY_ID,
        ...next,
        updatedBy: actorUserId,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: policies.id,
        set: {
          ...next,
          updatedBy: actorUserId,
          updatedAt: at,
        },
      })
      .returning();

    const dto = toPolicyDto(saved);
    cachedPolicy =
      cacheMs > 0 ? { value: dto, expiresAt: at.getTime() + cacheMs } : null;
    return dto;
  }

  /** Best-effort non-throwing security telemetry recorder. */
  function recordEvent(input: RecordSecurityEventInput): void {
    const id = `secevt_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    void db
      .insert(events)
      .values({
        id,
        surface: input.surface,
        eventType: input.eventType,
        keyPrefix: input.keyPrefix ? input.keyPrefix.slice(0, 20) : null,
        organizationId: input.organizationId ?? null,
        ipHash: hashIp(input.clientIp, ipHashSalt),
        method: input.method ? input.method.slice(0, 12) : null,
        pathOrTool: input.pathOrTool.slice(0, 200),
        detail: (input.detail ?? "").slice(0, 400),
        createdAt: now(),
      })
      .catch((error) => {
        options.logger?.warn(
          {
            eventType: input.eventType,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Failed to record API security event",
        );
      });
  }

  async function overview(
    query: ApiSecurityEventQuery,
  ): Promise<ApiSecurityOverview> {
    const current = now();
    const since24h = new Date(current.getTime() - DAY_MS);
    const filters: SQL[] = [];
    if (query.surface) filters.push(eq(events.surface, query.surface));
    if (query.eventType) filters.push(eq(events.eventType, query.eventType));
    if (query.q) {
      const pattern = `%${query.q}%`;
      const searchCond = or(
        ilike(events.pathOrTool, pattern),
        ilike(events.detail, pattern),
        ilike(events.keyPrefix, pattern),
      );
      if (searchCond) filters.push(searchCond);
    }
    const whereClause = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [
      policy,
      [blockedRow],
      [rateRow],
      adminKeyRows,
      orgKeyRows,
      [totalRow],
      eventRows,
    ] = await Promise.all([
      getPolicy(),
      db
        .select({ total: count() })
        .from(events)
        .where(gte(events.createdAt, since24h)),
      db
        .select({ total: count() })
        .from(events)
        .where(
          and(
            gte(events.createdAt, since24h),
            eq(events.eventType, "rate_limited"),
          ),
        ),
      db
        .select({ expiresAt: adminApiKeys.expiresAt })
        .from(adminApiKeys)
        .where(isNull(adminApiKeys.revokedAt)),
      db
        .select({ expiresAt: orgApiKeys.expiresAt })
        .from(orgApiKeys)
        .where(isNull(orgApiKeys.revokedAt)),
      db.select({ total: count() }).from(events).where(whereClause),
      db
        .select()
        .from(events)
        .where(whereClause)
        .orderBy(desc(events.createdAt))
        .limit(query.pageSize)
        .offset(offset),
    ]);

    const nowMs = current.getTime();
    const activeAdminKeys = adminKeyRows.filter(
      (k) => !k.expiresAt || k.expiresAt.getTime() > nowMs,
    ).length;
    const activeOrgKeys = orgKeyRows.filter(
      (k) => !k.expiresAt || k.expiresAt.getTime() > nowMs,
    ).length;

    return {
      policy,
      stats: {
        blocked24h: blockedRow?.total ?? 0,
        rateLimited24h: rateRow?.total ?? 0,
        activeAdminKeys,
        activeOrgKeys,
      },
      events: eventRows.map(toEventDto),
      totalEvents: totalRow?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async function pruneOldEvents(): Promise<number> {
    const cutoff = new Date(now().getTime() - RETENTION_DAYS * DAY_MS);
    const deleted = await db
      .delete(events)
      .where(lt(events.createdAt, cutoff))
      .returning({ id: events.id });
    return deleted.length;
  }

  function invalidateCache(): void {
    cachedPolicy = null;
  }

  return {
    getPolicy,
    updatePolicy,
    recordEvent,
    overview,
    pruneOldEvents,
    invalidateCache,
  };
}
