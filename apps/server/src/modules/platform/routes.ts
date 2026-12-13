import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminPlatformOverviewSchema,
  publicPlatformModulesSchema,
} from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { PlatformService } from "./service.js";

const tags = ["Platform"];

/**
 * Platform module manifest routes (PRD 182):
 * - GET /api/platform/modules (public — active preset & enabled/disabled module IDs)
 * - GET /api/admin/developers/platform (admin/viewer — full module catalogue,
 *   protected buyer zones, custom app tables & release metadata)
 */
export function platformRoutes(auth: Auth, platform: PlatformService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });

  app.openapi(
    createRoute({
      method: "get",
      path: "/platform/modules",
      tags,
      summary: "Active platform module manifest",
      responses: {
        200: {
          description: "Enabled and disabled optional modules for this app",
          content: json(publicPlatformModulesSchema),
        },
      },
    }),
    (c) => {
      c.header("Cache-Control", "public, max-age=60");
      return c.json(platform.publicModules(), 200);
    },
  );

  app.use("/admin/developers/platform", requireAdmin(auth));

  app.openapi(
    createRoute({
      method: "get",
      path: "/admin/developers/platform",
      tags,
      summary: "Platform modules, custom app tables and protected zones",
      security: signedIn,
      responses: {
        200: {
          description: "Full platform module and extension manifest",
          content: json(adminPlatformOverviewSchema),
        },
        401: errorResponse("Sign in to continue"),
        403: errorResponse("Admin access required"),
      },
    }),
    (c) => c.json(platform.adminOverview(), 200),
  );

  return app;
}
