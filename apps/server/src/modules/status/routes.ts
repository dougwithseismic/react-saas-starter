import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminStatusSchema,
  incidentIdSchema,
  incidentInputSchema,
  incidentResolveInputSchema,
  incidentSchema,
  incidentUpdateInputSchema,
  statusSchema,
  statusSummarySchema,
} from "@repo/contracts";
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
import type { StatusService } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const incidentParams = z.object({ incidentId: incidentIdSchema });
// Shared caches may keep it half a minute: the checks run once a minute.
const publicCache = "public, max-age=30";

/** The public status (PRD 72), and Admin → Status's incidents. */
export function statusRoutes(auth: Auth, status: StatusService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/status", requireAdmin(auth));
  app.use("/admin/status/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/status",
        tags: ["Site"],
        responses: {
          200: {
            description:
              "Each component's state and 90 days of uptime, and open and recent incidents. Public.",
            content: json(statusSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", publicCache);
        return c.json(await status.read(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/status/summary",
        tags: ["Site"],
        responses: {
          200: {
            description:
              "The overall line alone, for the site footer's dot. Public.",
            content: json(statusSummarySchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", publicCache);
        return c.json(await status.summary(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/status",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The public status, read fresh, and why each check last failed",
            content: json(adminStatusSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await status.admin(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/status/incidents",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(incidentInputSchema) },
        },
        responses: {
          200: {
            description: "Posts an incident, with its first update",
            content: json(incidentSchema),
          },
          400: errorResponse("The incident isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await status.open(c.req.valid("json"), c.get("session").user.id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/status/incidents/{incidentId}/updates",
        tags,
        security: signedIn,
        request: {
          params: incidentParams,
          body: { required: true, content: json(incidentUpdateInputSchema) },
        },
        responses: {
          200: {
            description: "Adds an update to an open incident",
            content: json(incidentSchema),
          },
          400: errorResponse("The update isn't valid"),
          404: errorResponse("No such incident"),
          409: errorResponse("The incident is resolved"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { status: next, message } = c.req.valid("json");
        return c.json(
          await status.post(
            c.req.valid("param").incidentId,
            next,
            message,
            c.get("session").user.id,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/status/incidents/{incidentId}/resolve",
        tags,
        security: signedIn,
        request: {
          params: incidentParams,
          body: { required: true, content: json(incidentResolveInputSchema) },
        },
        responses: {
          200: {
            description: "Resolves an incident with a closing note",
            content: json(incidentSchema),
          },
          400: errorResponse("The note isn't valid"),
          404: errorResponse("No such incident"),
          409: errorResponse("The incident is already resolved"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await status.post(
            c.req.valid("param").incidentId,
            "resolved",
            c.req.valid("json").message,
            c.get("session").user.id,
          ),
          200,
        ),
    );
}
