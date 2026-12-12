/*
 * Organisation-scoped customer API keys (PRD 164 + PRD 173): scoped Bearer tokens
 * (`org_live_...` in production, `org_test_...` outside production) that let
 * customer organisations call `/api/app/*` and `/api/v1/*` programmatically.
 *
 * Only the 12-character prefix and SHA-256 hex digest are stored; the
 * plaintext token is returned once on creation and never retrievable again.
 */
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type OrgApiKey,
  type OrgApiKeyCreate,
  type OrgApiKeyCreated,
  type OrgApiKeyScope,
  type OrgApiKeyStatus,
  orgApiKeyCreateSchema,
  orgApiKeyLimits,
  orgApiKeyScopes,
} from "@repo/contracts";
import { and, count, type Database, desc, eq, isNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";

const { orgApiKeys } = schema;
type KeyRow = typeof orgApiKeys.$inferSelect;

export type AuthenticatedOrgApiKey = {
  id: string;
  organizationId: string;
  name: string;
  prefix: string;
  scopes: OrgApiKeyScope[];
  allowedIps: string[];
  rateLimitPerMinute: number;
  createdBy: string | null;
};

export type OrgApiKeysOptions = {
  /** Uses `org_live_` when true, `org_test_` otherwise. */
  production?: boolean;
  now?: () => Date;
  logger?: Pick<Logger, "warn" | "info">;
  onEvent?: (
    organizationId: string,
    event: "api_key.created" | "api_key.revoked",
    data: Record<string, unknown>,
  ) => void;
};

/** SHA-256 hex digest of a raw organisation API key. */
export function hashOrgApiKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Whether a token looks like an organisation-scoped API key. */
export function isOrgApiKeyToken(token: string): boolean {
  return token.startsWith("org_live_") || token.startsWith("org_test_");
}

function keyStatus(row: KeyRow, now: Date): OrgApiKeyStatus {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime())
    return "expired";
  return "active";
}

function toDto(row: KeyRow, now: Date): OrgApiKey {
  const scopes = row.scopes.filter((scope): scope is OrgApiKeyScope =>
    (orgApiKeyScopes as readonly string[]).includes(scope),
  );
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    prefix: row.prefix,
    scopes,
    allowedIps: [...row.allowedIps],
    rateLimitPerMinute: row.rateLimitPerMinute,
    lastUsedIp: row.lastUsedIp ?? null,
    createdBy: row.createdBy,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    status: keyStatus(row, now),
  };
}

export function createOrgApiKeys(
  db: Database,
  options: OrgApiKeysOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const production = options.production ?? false;
  const logger = options.logger ?? { warn() {}, info() {} };

  async function list(organizationId: string): Promise<OrgApiKey[]> {
    const rows = await db
      .select()
      .from(orgApiKeys)
      .where(eq(orgApiKeys.organizationId, organizationId))
      .orderBy(desc(orgApiKeys.createdAt));
    const current = now();
    return rows.map((row) => toDto(row, current));
  }

  async function create(
    organizationId: string,
    createdBy: string,
    rawInput: OrgApiKeyCreate,
  ): Promise<OrgApiKeyCreated> {
    const parsed = orgApiKeyCreateSchema.parse(rawInput);
    const [existing] = await db
      .select({ total: count() })
      .from(orgApiKeys)
      .where(
        and(
          eq(orgApiKeys.organizationId, organizationId),
          isNull(orgApiKeys.revokedAt),
        ),
      );
    if ((existing?.total ?? 0) >= orgApiKeyLimits.maxKeys)
      throw new HTTPException(409, {
        message: `This organisation already has ${orgApiKeyLimits.maxKeys} active API keys. Revoke an unused key first.`,
      });

    const current = now();
    let expiresAt: Date | null = null;
    if (parsed.expiresAt) {
      expiresAt = new Date(parsed.expiresAt);
      if (expiresAt.getTime() <= current.getTime())
        throw new HTTPException(400, {
          message: "Expiry date must be in the future",
        });
    } else if (parsed.expiresInDays) {
      expiresAt = new Date(
        current.getTime() + parsed.expiresInDays * 24 * 60 * 60 * 1000,
      );
    }

    const token = `${production ? "org_live_" : "org_test_"}${randomBytes(32).toString("hex")}`;
    const prefix = token.slice(0, 12);
    const keyHash = hashOrgApiKey(token);
    const id = `oak_${randomUUID()}`;

    const [inserted] = await db
      .insert(orgApiKeys)
      .values({
        id,
        organizationId,
        name: parsed.name,
        prefix,
        keyHash,
        scopes: parsed.scopes,
        allowedIps: parsed.allowedIps,
        rateLimitPerMinute: parsed.rateLimitPerMinute,
        createdBy,
        expiresAt,
        createdAt: current,
      })
      .returning();
    if (!inserted)
      throw new HTTPException(500, { message: "Couldn't create API key" });

    const dto = toDto(inserted, current);
    options.onEvent?.(organizationId, "api_key.created", {
      key: {
        id: dto.id,
        name: dto.name,
        prefix: dto.prefix,
        scopes: dto.scopes,
        allowedIps: dto.allowedIps,
        rateLimitPerMinute: dto.rateLimitPerMinute,
        expiresAt: dto.expiresAt,
        createdAt: dto.createdAt,
      },
      actorId: createdBy,
    });
    return { ...dto, token };
  }

  async function revoke(
    organizationId: string,
    keyId: string,
    actorId?: string,
  ): Promise<OrgApiKey> {
    const [existing] = await db
      .select()
      .from(orgApiKeys)
      .where(
        and(
          eq(orgApiKeys.id, keyId),
          eq(orgApiKeys.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!existing)
      throw new HTTPException(404, { message: "API key not found" });

    const current = now();
    if (existing.revokedAt) return toDto(existing, current);

    const [updated] = await db
      .update(orgApiKeys)
      .set({ revokedAt: current })
      .where(
        and(
          eq(orgApiKeys.id, keyId),
          eq(orgApiKeys.organizationId, organizationId),
        ),
      )
      .returning();
    if (!updated)
      throw new HTTPException(404, { message: "API key not found" });

    const dto = toDto(updated, current);
    options.onEvent?.(organizationId, "api_key.revoked", {
      key: {
        id: dto.id,
        name: dto.name,
        prefix: dto.prefix,
        revokedAt: dto.revokedAt,
      },
      actorId: actorId ?? null,
    });
    return dto;
  }

  /**
   * Authenticates a raw Bearer token (`org_live_...` or `org_test_...`).
   * Verifies non-revoked and non-expired, and asynchronously updates
   * `lastUsedAt` (and `lastUsedIp` when provided) so authentication stays fast.
   */
  async function authenticateKey(
    bearerToken: string,
    authOptions?: { clientIp?: string | null },
  ): Promise<AuthenticatedOrgApiKey | null> {
    if (!bearerToken || !isOrgApiKeyToken(bearerToken)) return null;
    const hash = hashOrgApiKey(bearerToken);
    const [row] = await db
      .select()
      .from(orgApiKeys)
      .where(eq(orgApiKeys.keyHash, hash))
      .limit(1);
    if (!row) return null;

    const given = Buffer.from(hash, "hex");
    const stored = Buffer.from(row.keyHash, "hex");
    if (given.length !== stored.length || !timingSafeEqual(given, stored))
      return null;

    const current = now();
    if (row.revokedAt) return null;
    if (row.expiresAt && row.expiresAt.getTime() <= current.getTime())
      return null;

    const clientIp = authOptions?.clientIp?.trim() || null;

    // Update lastUsedAt (and lastUsedIp) asynchronously without blocking the request path.
    void db
      .update(orgApiKeys)
      .set({
        lastUsedAt: current,
        ...(clientIp ? { lastUsedIp: clientIp } : {}),
      })
      .where(eq(orgApiKeys.id, row.id))
      .catch((error: unknown) => {
        logger.warn(
          {
            keyId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Updating org API key lastUsedAt failed",
        );
      });

    const scopes = row.scopes.filter((scope): scope is OrgApiKeyScope =>
      (orgApiKeyScopes as readonly string[]).includes(scope),
    );
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      prefix: row.prefix,
      scopes,
      allowedIps: [...row.allowedIps],
      rateLimitPerMinute: row.rateLimitPerMinute,
      createdBy: row.createdBy,
    };
  }

  return {
    list,
    create,
    revoke,
    authenticateKey,
  };
}

export type OrgApiKeys = ReturnType<typeof createOrgApiKeys>;
