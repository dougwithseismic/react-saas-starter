import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { setupChecklistSchema } from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Setup } from "./service.js";

export function setupRoutes(auth: Auth, setup: Setup) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/setup", requireAdmin(auth));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/admin/setup",
      tags: ["Admin"],
      security: signedIn,
      responses: {
        200: {
          description:
            "What's set up and what's left. Secrets are reported as set or not, never their values.",
          content: json(setupChecklistSchema),
        },
        401: errorResponse("Sign in to continue"),
        403: errorResponse("Only admins can open the admin panel"),
      },
    }),
    async (c) =>
      c.json(
        await setup.checklist(
          c.get("session").user.id,
          c.get("session").user.role ?? null,
        ),
        200,
      ),
  );
}
