import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { docsCoverageSchema } from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { DocsCoverageService } from "./coverage.js";

/**
 * Admin → Docs → Coverage (PRD 117): what the public docs cover and which
 * have fallen behind. Admins and read-only accounts read it; nothing here
 * writes.
 */
export function docsAdminRoutes(auth: Auth, coverage: DocsCoverageService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/docs/*", requireAdmin(auth));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/admin/docs/coverage",
      tags: ["Docs"],
      security: signedIn,
      responses: {
        200: {
          description:
            "Coverage of each kind of surface (features, screens, settings, agent tools, API areas, server settings) as covered of total, what no doc covers, and the docs whose sources changed after them",
          content: json(docsCoverageSchema),
        },
        401: errorResponse("Sign in to continue"),
        403: errorResponse("Only admins can open the admin panel"),
      },
    }),
    async (c) => c.json(await coverage.report(), 200),
  );
}
