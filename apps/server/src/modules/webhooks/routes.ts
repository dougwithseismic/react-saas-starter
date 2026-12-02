import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  webhookDeliveryListSchema,
  webhookDeliverySchema,
  webhookEndpointCreatedSchema,
  webhookEndpointCreateSchema,
  webhookEndpointListSchema,
  webhookEndpointSchema,
  webhookEndpointUpdateSchema,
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
import type { Webhooks } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const endpointParams = z.object({ endpointId: z.string().max(200) });

/** Admin → Integrations (PRD 67). Secrets only appear in 201 and roll. */
export function webhookRoutes(auth: Auth, webhooks: Webhooks) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/webhooks", requireAdmin(auth));
  app.use("/admin/webhooks/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/webhooks",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Webhook endpoints with their events and last delivery; never their secrets. Viewers get each address masked to its host and the last four characters of its path",
            content: json(webhookEndpointListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await webhooks.list({
            full: c.get("session").user.role === "admin",
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/webhooks",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(webhookEndpointCreateSchema) },
        },
        responses: {
          201: {
            description:
              "Adds an endpoint. The response holds its signing secret, the only time it's shown",
            content: json(webhookEndpointCreatedSchema),
          },
          400: errorResponse(
            "The address isn't https or points at a private network",
          ),
          409: errorResponse("Too many endpoints"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await webhooks.create(c.req.valid("json"), c.get("session").user.id),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/webhooks/{endpointId}",
        tags,
        security: signedIn,
        request: {
          params: endpointParams,
          body: { required: true, content: json(webhookEndpointUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Changes the address, description or events, or turns it on or off",
            content: json(webhookEndpointSchema),
          },
          400: errorResponse("The address isn't allowed"),
          404: errorResponse("Webhook not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await webhooks.update(
            c.req.valid("param").endpointId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/webhooks/{endpointId}",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          204: { description: "Deletes the endpoint and its delivery log" },
          404: errorResponse("Webhook not found"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await webhooks.remove(c.req.valid("param").endpointId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/webhooks/{endpointId}/secret",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description:
              "Replaces the signing secret; the response holds the new one, shown once",
            content: json(webhookEndpointCreatedSchema),
          },
          404: errorResponse("Webhook not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await webhooks.rollSecret(c.req.valid("param").endpointId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/webhooks/{endpointId}/test",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description:
              "Sends a signed webhook.test event now and returns the logged delivery",
            content: json(webhookDeliverySchema),
          },
          404: errorResponse("Webhook not found"),
          409: errorResponse("The test is already being sent"),
          429: errorResponse("Sent to this webhook a moment ago"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await webhooks.test(c.req.valid("param").endpointId), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/webhooks/{endpointId}/deliveries",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description:
              "The endpoint's latest deliveries, newest first, each with every attempt",
            content: json(webhookDeliveryListSchema),
          },
          404: errorResponse("Webhook not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await webhooks.deliveries(
            c.req.valid("param").endpointId,
            privacyOf(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/webhooks/{endpointId}/deliveries/{deliveryId}/redeliver",
        tags,
        security: signedIn,
        request: {
          params: endpointParams.extend({ deliveryId: z.string().max(200) }),
        },
        responses: {
          200: {
            description: "Sends a delivery again now and logs the attempt",
            content: json(webhookDeliverySchema),
          },
          404: errorResponse("Delivery not found"),
          409: errorResponse(
            "Being sent right now, or redelivered as often as it allows",
          ),
          429: errorResponse("Sent to this webhook a moment ago"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { endpointId, deliveryId } = c.req.valid("param");
        return c.json(await webhooks.redeliver(endpointId, deliveryId), 200);
      },
    );
}
