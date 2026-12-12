import { createMiddleware } from "hono/factory";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv, Session } from "../../lib/context.js";
import type { ApiSecurityService } from "../api-security/service.js";
import { isIpAllowed } from "./ip-cidr.js";
import { checkAdminRouteScope, isSessionOnlyAdminRoute } from "./scopes.js";
import {
  type AdminApiKeys,
  type AuthenticatedAdminApiKey,
  isAdminApiKeyToken,
} from "./service.js";

/**
 * Builds a synthetic admin session for an authenticated `adm_live_` / `adm_test_`
 * key so all existing `requireAdmin(auth)` routes seamlessly work while still
 * preserving attribution to the creating admin and key metadata in audit logs.
 */
export function syntheticAdminSession(key: AuthenticatedAdminApiKey): Session {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 60_000);
  const userId = key.createdBy ?? `admin_api_key:${key.id}`;
  const email = key.createdByEmail ?? `api-key+${key.prefix}@admin.local`;
  return {
    session: {
      id: `admin_api_key:${key.id}`,
      userId,
      token: key.prefix,
      createdAt: now,
      updatedAt: now,
      expiresAt,
      ipAddress: null,
      userAgent: "admin-api-key",
      activeOrganizationId: null,
      impersonatedBy: null,
    },
    user: {
      id: userId,
      name: `API Key: ${key.name}`,
      email,
      emailVerified: true,
      image: null,
      createdAt: now,
      updatedAt: now,
      role: "admin",
      banned: false,
      banReason: null,
      banExpires: null,
      twoFactorEnabled: false,
    },
  } as unknown as Session;
}

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/**
 * Dual-auth middleware for `/api/admin/*` (PRD 172):
 * - Passes through untouched when no `adm_live_`/`adm_test_` Bearer token is
 *   present (existing cookie-session auth runs unchanged).
 * - When an Admin API key IS supplied:
 *   1. Blocks session-only routes (`/api/admin/api-keys*`) with 403.
 *   2. Validates SHA-256 token hash, revocation & expiry (401).
 *   3. Enforces fail-closed IP CIDR allowlist (403 `IP_NOT_ALLOWED`).
 *   4. Enforces per-key sliding-window rate limit + sets `X-RateLimit-*` headers (429).
 *   5. Enforces route-to-scope + destructive-scope policy (403 `INSUFFICIENT_SCOPE`).
 *   6. Sets `adminApiKey` + `requestSession` on context so `requireAdmin(auth)`
 *      and `audit` middleware work with full key attribution.
 */
export function adminApiKeyAuth(
  adminApiKeys: AdminApiKeys,
  security?: ApiSecurityService,
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const token = bearerToken(c.req.header("authorization"));
    if (!token || !isAdminApiKeyToken(token)) {
      await next();
      return;
    }

    const requestId = c.get("requestId");
    const path = c.req.path;
    const method = c.req.method;
    const clientIp = c.req.header(CLIENT_IP_HEADER) ?? null;
    const prefix = token.slice(0, 14);

    if (security) {
      const policy = await security.getPolicy();
      if (!policy.adminApiKeysEnabled) {
        security.recordEvent({
          surface: "admin_api",
          eventType: "surface_disabled",
          keyPrefix: prefix,
          clientIp,
          method,
          pathOrTool: path,
          detail: "Admin API keys surface is paused by security policy",
        });
        return c.json(
          {
            error: {
              code: "SURFACE_DISABLED",
              message:
                "Admin API key access is temporarily paused by security policy.",
              requestId,
            },
          },
          503,
        );
      }
    }

    if (isSessionOnlyAdminRoute(path)) {
      security?.recordEvent({
        surface: "admin_api",
        eventType: "insufficient_scope",
        keyPrefix: prefix,
        clientIp,
        method,
        pathOrTool: path,
        detail: "Attempted to call session-only admin API key management route",
      });
      return c.json(
        {
          error: {
            code: "FORBIDDEN",
            message:
              "Admin API keys can only be managed from an interactive admin browser session.",
            requestId,
          },
        },
        403,
      );
    }

    const key = await adminApiKeys.authenticate(token, clientIp);
    if (!key) {
      security?.recordEvent({
        surface: "admin_api",
        eventType: "invalid_key",
        keyPrefix: prefix,
        clientIp,
        method,
        pathOrTool: path,
        detail: "Invalid, expired, or revoked admin API key",
      });
      c.header(
        "WWW-Authenticate",
        'Bearer error="invalid_token", error_description="Admin API key is invalid, expired, or revoked"',
      );
      return c.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message:
              "That admin API key doesn't work. It may be wrong, expired, or revoked.",
            requestId,
          },
        },
        401,
      );
    }

    if (!isIpAllowed(clientIp, key.allowedIps)) {
      security?.recordEvent({
        surface: "admin_api",
        eventType: "ip_blocked",
        keyPrefix: key.prefix,
        clientIp,
        method,
        pathOrTool: path,
        detail: `Client IP blocked by allowlist on key "${key.name}"`,
      });
      return c.json(
        {
          error: {
            code: "IP_NOT_ALLOWED",
            message:
              "This admin API key is restricted to specific IP addresses and cannot be used from your IP.",
            requestId,
          },
        },
        403,
      );
    }

    const rate = adminApiKeys.takeRateLimit(key);
    c.header("X-RateLimit-Limit", String(rate.limit));
    c.header("X-RateLimit-Remaining", String(rate.remaining));
    c.header("X-RateLimit-Reset", String(rate.resetAtSeconds));
    if (!rate.allowed) {
      security?.recordEvent({
        surface: "admin_api",
        eventType: "rate_limited",
        keyPrefix: key.prefix,
        clientIp,
        method,
        pathOrTool: path,
        detail: `Rate limit (${rate.limit}/min) exceeded`,
      });
      c.header("Retry-After", String(rate.retryAfterSeconds));
      return c.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Admin API key rate limit (${rate.limit}/min) exceeded. Retry in ${rate.retryAfterSeconds}s.`,
            requestId,
          },
        },
        429,
      );
    }

    const scopeCheck = checkAdminRouteScope(method, path, key.scopes);
    if (!scopeCheck.ok) {
      security?.recordEvent({
        surface: "admin_api",
        eventType:
          scopeCheck.missing === "admin:destructive"
            ? "destructive_blocked"
            : "insufficient_scope",
        keyPrefix: key.prefix,
        clientIp,
        method,
        pathOrTool: path,
        detail: `Missing required scope "${scopeCheck.missing}"`,
      });
      return c.json(
        {
          error: {
            code: "INSUFFICIENT_SCOPE",
            message: `This admin API key lacks the required "${scopeCheck.missing}" scope for ${method} ${path}.`,
            requestId,
          },
        },
        403,
      );
    }

    c.set("adminApiKey", key);
    c.set("requestSession", syntheticAdminSession(key));
    await next();
  });
}
