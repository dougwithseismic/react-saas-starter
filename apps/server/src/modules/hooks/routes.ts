import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  developersOverviewSchema,
  hookRunDetailSchema,
  hookRunListSchema,
  hookRunQuerySchema,
  hookTestInputSchema,
  hookTestResultSchema,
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
import type { AppEvents } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const runParams = z.object({ runId: z.string().max(200) });

/**
 * Admin → Developers (PRD 105): the hooks registered in code, their runs
 * and the guards. Viewers read it all but payloads, errors and what a
 * guard was given; only admins retry or send a test event.
 */
export function hookRoutes(auth: Auth, appEvents: AppEvents) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/developers/*", requireAdmin(auth));
  const full = (role: string | null | undefined) => role === "admin";
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/hooks",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every app event with the hooks registered for it in apps/server/src/app/index.ts (each one's timeout, last run and failures in the last 7 days), and the guards with their recent refusals",
            content: json(developersOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.overview(full(c.get("session").user.role)), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/runs",
        tags,
        security: signedIn,
        request: { query: hookRunQuerySchema },
        responses: {
          200: {
            description: "The latest hook runs, newest first",
            content: json(hookRunListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await appEvents.runs(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/runs/{runId}",
        tags,
        security: signedIn,
        request: { params: runParams },
        responses: {
          200: {
            description:
              "One run with its payload and every attempt's outcome, duration and error. Viewers get no payload or errors",
            content: json(hookRunDetailSchema),
          },
          404: errorResponse("Run not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await appEvents.run(
            c.req.valid("param").runId,
            full(c.get("session").user.role),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/runs/{runId}/retry",
        tags,
        security: signedIn,
        request: { params: runParams },
        responses: {
          200: {
            description:
              "Runs the hook again now, in the background; the run comes back marked running",
            content: json(hookRunDetailSchema),
          },
          404: errorResponse("Run not found"),
          409: errorResponse(
            "The run succeeded, is going, its hook is gone, or it's been retried the most it allows",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.retry(c.req.valid("param").runId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/test",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(hookTestInputSchema) },
        },
        responses: {
          201: {
            description:
              "Raises the event's sample payload as a test: each of its hooks runs once, in the background, marked as a test",
            content: json(hookTestResultSchema),
          },
          400: errorResponse("No hook runs on that event"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.sendTest(c.req.valid("json").event), 201),
    );
}
