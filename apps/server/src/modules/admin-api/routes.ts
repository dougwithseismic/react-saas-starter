import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminApiKeyCreatedSchema,
  adminApiKeyCreateSchema,
  adminApiKeyListSchema,
  adminApiKeyRevokeAllSchema,
  adminApiKeyRevokeSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { ApiSecurityService } from "../api-security/service.js";
import type { Auth } from "../auth/auth.js";
import type { AdminApiKeys } from "./service.js";

const tags = ["Admin API keys"];
const keyParams = z.object({ keyId: z.string().min(1).max(200) });

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only interactive admin sessions can manage admin API keys",
  ),
};

/**
 * Interactive session-only routes for managing scoped Admin API keys (PRD 172).
 * Mounted under `/api` (paths `/api/admin/api-keys*`).
 */
export function adminApiKeyRoutes(
  auth: Auth,
  adminApiKeys: AdminApiKeys,
  mcpUrl?: string | null,
  security?: ApiSecurityService,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/api-keys", requireAdmin(auth));
  app.use("/admin/api-keys/*", requireAdmin(auth));
  // Belt-and-suspenders: even if mounted without adminApiKeyAuth, refuse keys.
  app.use("/admin/api-keys", async (c, next) => {
    if (c.get("adminApiKey")) {
      throw new HTTPException(403, {
        message:
          "Admin API keys can only be managed from an interactive admin browser session.",
      });
    }
    await next();
  });
  app.use("/admin/api-keys/*", async (c, next) => {
    if (c.get("adminApiKey")) {
      throw new HTTPException(403, {
        message:
          "Admin API keys can only be managed from an interactive admin browser session.",
      });
    }
    await next();
  });

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/api-keys",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "All scoped Admin API keys (never includes hashes or plaintext tokens)",
            content: json(adminApiKeyListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const keys = await adminApiKeys.list();
        return c.json({ keys, mcpUrl: mcpUrl ?? null }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/api-keys",
        tags,
        security: signedIn,
        request: {
          body: { content: json(adminApiKeyCreateSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Newly created scoped Admin API key with plaintext token shown once",
            content: json(adminApiKeyCreatedSchema),
          },
          400: errorResponse("Check the API key details"),
          ...adminErrors,
          409: errorResponse("Maximum number of active admin API keys reached"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        const created = await adminApiKeys.create(
          session.user.id,
          c.req.valid("json"),
        );
        c.set("auditDetails", {
          prefix: created.prefix,
          name: created.name,
          scopes: created.scopes,
          allowedIpsCount: created.allowedIps.length,
          rateLimitPerMinute: created.rateLimitPerMinute,
        });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/api-keys/revoke-all",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Emergency kill switch: revoked every active Admin API key",
            content: json(adminApiKeyRevokeAllSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        const revokedCount = await adminApiKeys.revokeAll(session.user.id);
        security?.recordEvent({
          surface: "admin_api",
          eventType: "kill_switch",
          method: "POST",
          pathOrTool: "/api/admin/api-keys/revoke-all",
          detail: `Emergency kill switch revoked ${revokedCount} active admin API key(s)`,
        });
        c.set("auditDetails", { revokedCount });
        return c.json({ revokedCount }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/api-keys/{keyId}",
        tags,
        security: signedIn,
        request: { params: keyParams },
        responses: {
          200: {
            description: "The revoked Admin API key",
            content: json(adminApiKeyRevokeSchema),
          },
          ...adminErrors,
          404: errorResponse("Admin API key not found"),
        },
      }),
      async (c) => {
        const { keyId } = c.req.valid("param");
        const session = c.get("session");
        const key = await adminApiKeys.revoke(keyId, session.user.id);
        c.set("auditDetails", { prefix: key.prefix, name: key.name });
        return c.json({ key }, 200);
      },
    );
}
