import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type AdminApiKey,
  type AdminApiKeyCreate,
  type AdminApiKeyCreated,
  type AdminApiKeyScope,
  adminApiKeyCreateSchema,
  adminApiKeyLimits,
  adminApiKeyScopes,
} from "@repo/contracts";
import { and, type Database, desc, eq, isNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isValidIpOrCidr } from "./ip-cidr.js";

const validScopeSet = new Set<string>(adminApiKeyScopes);
const dayMs = 86_400_000;
const rateWindowMs = 60_000;

export type AdminApiKeysOptions = {
  production?: boolean;
  now?: () => Date;
  logger?: Logger;
};

export type AuthenticatedAdminApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: AdminApiKeyScope[];
  allowedIps: string[];
  rateLimitPerMinute: number;
  createdBy: string | null;
  createdByEmail: string | null;
};

export type KeyRateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtSeconds: number;
  retryAfterSeconds: number;
};

export type AdminApiKeys = ReturnType<typeof createAdminApiKeys>;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function isAdminApiKeyToken(token: string): boolean {
  return token.startsWith("adm_live_") || token.startsWith("adm_test_");
}

type KeyRow = typeof schema.adminApiKeys.$inferSelect;

function statusOf(row: KeyRow, now: Date): AdminApiKey["status"] {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return "active";
}

function toDto(
  row: KeyRow,
  createdByEmail: string | null,
  now: Date,
): AdminApiKey {
  const scopes = row.scopes.filter((s): s is AdminApiKeyScope =>
    validScopeSet.has(s),
  );
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: scopes.length > 0 ? scopes : ["admin:read"],
    allowedIps: row.allowedIps ?? [],
    rateLimitPerMinute: row.rateLimitPerMinute,
    createdBy: row.createdBy,
    createdByEmail,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    lastUsedIp: row.lastUsedIp ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokedBy: row.revokedBy ?? null,
    createdAt: row.createdAt.toISOString(),
    status: statusOf(row, now),
  };
}

/**
 * Manages scoped Admin API keys (`adm_live_...` / `adm_test_...`) with SHA-256
 * hashing, CIDR allowlists, per-key sliding-window rate limits, and an
 * emergency kill switch (PRD 172).
 */
export function createAdminApiKeys(
  db: Database,
  options: AdminApiKeysOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const production = options.production ?? false;
  const { adminApiKeys: table, user: users } = schema;

  // Per-key sliding-window timestamps (1-minute window).
  const windows = new Map<string, number[]>();

  function takeRateLimit(
    key: Pick<AuthenticatedAdminApiKey, "id" | "rateLimitPerMinute">,
  ): KeyRateLimitResult {
    const nowMs = now().getTime();
    const limit = Math.max(1, key.rateLimitPerMinute);
    const cutoff = nowMs - rateWindowMs;
    const recent = (windows.get(key.id) ?? []).filter((t) => t > cutoff);

    if (recent.length >= limit) {
      const oldest = recent[0] ?? nowMs;
      const resetMs = oldest + rateWindowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetMs - nowMs) / 1000),
      );
      windows.set(key.id, recent);
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtSeconds: Math.ceil(resetMs / 1000),
        retryAfterSeconds,
      };
    }

    recent.push(nowMs);
    windows.set(key.id, recent);
    // Keep memory bounded if many keys come and go.
    if (windows.size > 5000) {
      for (const [id, stamps] of windows) {
        if (stamps.every((t) => t <= cutoff)) windows.delete(id);
      }
    }
    const oldest = recent[0] ?? nowMs;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - recent.length),
      resetAtSeconds: Math.ceil((oldest + rateWindowMs) / 1000),
      retryAfterSeconds: 0,
    };
  }

  async function list(): Promise<AdminApiKey[]> {
    const current = now();
    const rows = await db
      .select({ key: table, email: users.email })
      .from(table)
      .leftJoin(users, eq(table.createdBy, users.id))
      .orderBy(desc(table.createdAt));
    return rows.map((row) => toDto(row.key, row.email ?? null, current));
  }

  async function create(
    createdByUserId: string,
    rawInput: AdminApiKeyCreate,
  ): Promise<AdminApiKeyCreated> {
    const parsed = adminApiKeyCreateSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new HTTPException(400, {
        message: parsed.error.issues[0]?.message ?? "Invalid admin API key",
      });
    }
    const input = parsed.data;
    for (const cidr of input.allowedIps) {
      if (!isValidIpOrCidr(cidr)) {
        throw new HTTPException(400, {
          message: `Invalid IP address or CIDR: ${cidr}`,
        });
      }
    }

    const current = now();
    const active = await db
      .select({ id: table.id, expiresAt: table.expiresAt })
      .from(table)
      .where(isNull(table.revokedAt));
    const activeCount = active.filter(
      (row) => !row.expiresAt || row.expiresAt.getTime() > current.getTime(),
    ).length;
    if (activeCount >= adminApiKeyLimits.maxKeys) {
      throw new HTTPException(409, {
        message: `Maximum of ${adminApiKeyLimits.maxKeys} active admin API keys reached. Revoke an existing key first.`,
      });
    }

    let expiresAt: Date | null = null;
    if (input.expiresAt) {
      expiresAt = new Date(input.expiresAt);
      if (expiresAt.getTime() <= current.getTime()) {
        throw new HTTPException(400, {
          message: "Expiry must be in the future",
        });
      }
      if (
        expiresAt.getTime() - current.getTime() >
        adminApiKeyLimits.maxExpiryDays * dayMs
      ) {
        throw new HTTPException(400, {
          message: `Expiry can be at most ${adminApiKeyLimits.maxExpiryDays} days`,
        });
      }
    } else if (input.expiresInDays) {
      expiresAt = new Date(current.getTime() + input.expiresInDays * dayMs);
    }

    const token = `${production ? "adm_live_" : "adm_test_"}${randomBytes(32).toString("hex")}`;
    const prefix = token.slice(0, 14);
    const id = `admk_${randomUUID().replace(/-/g, "").slice(0, 20)}`;

    const [created] = await db
      .insert(table)
      .values({
        id,
        name: input.name,
        prefix,
        keyHash: sha256(token),
        scopes: input.scopes,
        allowedIps: input.allowedIps,
        rateLimitPerMinute: input.rateLimitPerMinute,
        createdBy: createdByUserId,
        expiresAt,
        createdAt: current,
      })
      .returning();

    if (!created) {
      throw new HTTPException(500, {
        message: "Failed to create admin API key",
      });
    }

    const [creator] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, createdByUserId))
      .limit(1);

    return {
      ...toDto(created, creator?.email ?? null, current),
      token,
    };
  }

  async function revoke(
    keyId: string,
    revokedByUserId: string,
  ): Promise<AdminApiKey> {
    const current = now();
    const [existing] = await db
      .select({ key: table, email: users.email })
      .from(table)
      .leftJoin(users, eq(table.createdBy, users.id))
      .where(eq(table.id, keyId))
      .limit(1);
    if (!existing) {
      throw new HTTPException(404, { message: "Admin API key not found" });
    }
    if (existing.key.revokedAt) {
      return toDto(existing.key, existing.email ?? null, current);
    }
    const [updated] = await db
      .update(table)
      .set({ revokedAt: current, revokedBy: revokedByUserId })
      .where(and(eq(table.id, keyId), isNull(table.revokedAt)))
      .returning();
    windows.delete(keyId);
    return toDto(updated ?? existing.key, existing.email ?? null, current);
  }

  async function revokeAll(revokedByUserId: string): Promise<number> {
    const current = now();
    const revoked = await db
      .update(table)
      .set({ revokedAt: current, revokedBy: revokedByUserId })
      .where(isNull(table.revokedAt))
      .returning({ id: table.id });
    windows.clear();
    return revoked.length;
  }

  async function authenticate(
    rawToken: string,
    clientIp?: string | null,
  ): Promise<AuthenticatedAdminApiKey | null> {
    if (!isAdminApiKeyToken(rawToken)) return null;
    const current = now();
    const hash = sha256(rawToken);
    const [found] = await db
      .select({ key: table, email: users.email })
      .from(table)
      .leftJoin(users, eq(table.createdBy, users.id))
      .where(eq(table.keyHash, hash))
      .limit(1);
    if (!found) return null;
    if (found.key.revokedAt) return null;
    if (
      found.key.expiresAt &&
      found.key.expiresAt.getTime() <= current.getTime()
    ) {
      return null;
    }

    // Best-effort touch of last_used_at + last_used_ip; never fail auth.
    const cleanIp =
      clientIp && clientIp !== "unknown" ? clientIp.slice(0, 64) : null;
    void db
      .update(table)
      .set({ lastUsedAt: current, ...(cleanIp ? { lastUsedIp: cleanIp } : {}) })
      .where(eq(table.id, found.key.id))
      .catch((error) => {
        options.logger?.warn(
          {
            keyId: found.key.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Failed to update admin API key lastUsedAt",
        );
      });

    const scopes = found.key.scopes.filter((s): s is AdminApiKeyScope =>
      validScopeSet.has(s),
    );
    return {
      id: found.key.id,
      name: found.key.name,
      prefix: found.key.prefix,
      scopes: scopes.length > 0 ? scopes : ["admin:read"],
      allowedIps: found.key.allowedIps ?? [],
      rateLimitPerMinute: found.key.rateLimitPerMinute,
      createdBy: found.key.createdBy,
      createdByEmail: found.email ?? null,
    };
  }

  return {
    list,
    create,
    revoke,
    revokeAll,
    authenticate,
    takeRateLimit,
  };
}
