import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  alertSettingsSchema,
  alertSettingsUpdateSchema,
  alertTestSchema,
} from "@repo/contracts";
import { z } from "zod";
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
import type { Alerts } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];

export function alertRoutes(auth: Auth, alerts: Alerts) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/alerts", requireAdmin(auth));
  app.use("/admin/alerts/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/alerts",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The webhook (masked), which events go out, and the latest deliveries",
            content: json(alertSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await alerts.settings(privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/alerts",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(alertSettingsUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the webhook (an empty one stops alerts) or the events turned off",
            content: json(alertSettingsSchema),
          },
          400: errorResponse("The webhook is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await alerts.update(c.req.valid("json"), c.get("session").user.id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/alerts/test",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Posts a test message to the webhook now",
            content: json(alertTestSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await alerts.test(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/alerts/deliveries/{id}/retry",
        tags,
        security: signedIn,
        request: { params: z.object({ id: z.string() }) },
        responses: {
          200: {
            description: "Tries an alert that gave up again, from the start",
            content: json(alertSettingsSchema),
          },
          404: errorResponse("That alert isn't waiting to be retried"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await alerts.retry(c.req.valid("param").id), 200),
    );
}
