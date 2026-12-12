import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  apiSecurityEventQuerySchema,
  apiSecurityOverviewSchema,
  apiSecurityPolicySchema,
  apiSecurityPolicyUpdateSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { ApiSecurityService } from "./service.js";

const tags = ["API security"];

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only interactive admin sessions can modify API & MCP security policies",
  ),
};

/**
 * Interactive session-only admin routes for API & MCP security policies,
 * emergency surface kill switches, and security telemetry (PRD 175).
 */
export function apiSecurityRoutes(auth: Auth, security: ApiSecurityService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/developers/security", requireAdmin(auth));
  app.use("/admin/developers/security/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/security",
        tags,
        security: signedIn,
        request: { query: apiSecurityEventQuerySchema },
        responses: {
          200: {
            description:
              "Current API & MCP security policy, 24h KPIs, and paginated security events",
            content: json(apiSecurityOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const result = await security.overview(c.req.valid("query"));
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/developers/security/policy",
        tags,
        security: signedIn,
        request: {
          body: {
            content: json(apiSecurityPolicyUpdateSchema),
            required: true,
          },
        },
        responses: {
          200: {
            description: "Updated API & MCP security policy",
            content: json(apiSecurityPolicySchema),
          },
          400: errorResponse("Invalid policy settings"),
          ...adminErrors,
        },
      }),
      async (c) => {
        // Security policies and kill switches can NEVER be mutated by an API key.
        if (c.get("adminApiKey")) {
          throw new HTTPException(403, {
            message:
              "API & MCP security policies can only be changed from an interactive admin browser session.",
          });
        }
        const session = c.get("session");
        const input = c.req.valid("json");
        const updated = await security.updatePolicy(session.user.id, input);
        c.set("auditDetails", input);
        return c.json(updated, 200);
      },
    );
}
