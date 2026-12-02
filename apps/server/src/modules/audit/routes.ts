import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { auditListQuerySchema, auditListSchema } from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Audit } from "./service.js";

export function auditRoutes(auth: Auth, audit: Audit) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/audit", requireAdmin(auth));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/admin/audit",
      tags: ["Admin"],
      security: signedIn,
      request: { query: auditListQuerySchema },
      responses: {
        200: {
          description:
            "Admin changes, newest first. Read-only accounts get no addresses or browsers.",
          content: json(auditListSchema),
        },
        400: errorResponse("The search is not valid"),
        401: errorResponse("Sign in to continue"),
        403: errorResponse("Only admins can open the admin panel"),
      },
    }),
    async (c) =>
      c.json(
        await audit.list(c.req.valid("query"), {
          reveal: c.get("session").user.role === "admin",
          privacy: privacyOf(c),
        }),
        200,
      ),
  );
}
