import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  evaluatedFlagsSchema,
  featureFlagInputSchema,
  featureFlagListSchema,
  featureFlagSchema,
  featureFlagUpdateSchema,
  flagKeySchema,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { resolveFlagContext } from "./middleware.js";
import type { Flags } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const adminTags = ["Admin"];
const flagParams = z.object({ key: flagKeySchema });
const deletedSchema = z.object({ deleted: z.literal(true) });

/** Runtime feature flags routes: public/session evaluation + Admin → Flags CRUD (PRD 166). */
export function flagRoutes(auth: Auth, flags: Flags, db: Database) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/flags", requireAdmin(auth));
  app.use("/admin/flags/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/flags",
        tags: ["Account"],
        responses: {
          200: {
            description:
              "Evaluated runtime feature flags for the current visitor, signed-in user, active organisation, and plan",
            content: json(evaluatedFlagsSchema),
          },
        },
      }),
      async (c) => {
        const ctx = await resolveFlagContext(c, auth, db);
        const evaluated = await flags.evaluateAll(ctx);
        c.header("Cache-Control", "private, no-store");
        return c.json({ flags: evaluated }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/flags",
        tags: adminTags,
        security: signedIn,
        responses: {
          200: {
            description:
              "All runtime feature flags and their rollout/targeting configuration",
            content: json(featureFlagListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await flags.list(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/flags",
        tags: adminTags,
        security: signedIn,
        request: {
          body: { required: true, content: json(featureFlagInputSchema) },
        },
        responses: {
          201: {
            description: "Creates a new runtime feature flag",
            content: json(featureFlagSchema),
          },
          400: errorResponse("Invalid feature flag configuration"),
          409: errorResponse("A feature flag with that key already exists"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await flags.create(c.req.valid("json"), c.get("session").user.id),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/flags/{key}",
        tags: adminTags,
        security: signedIn,
        request: {
          params: flagParams,
          body: { required: true, content: json(featureFlagUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Updates a feature flag's kill switch, rollout percentage, or targeting rules",
            content: json(featureFlagSchema),
          },
          400: errorResponse("Invalid feature flag update"),
          404: errorResponse("Feature flag not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await flags.update(
            c.req.valid("param").key,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/flags/{key}",
        tags: adminTags,
        security: signedIn,
        request: {
          params: flagParams,
        },
        responses: {
          200: {
            description: "Deletes a runtime feature flag",
            content: json(deletedSchema),
          },
          404: errorResponse("Feature flag not found"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await flags.remove(c.req.valid("param").key), 200),
    );
}
