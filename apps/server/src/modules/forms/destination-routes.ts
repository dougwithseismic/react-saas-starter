import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  formConnectSchema,
  formDeliveryListSchema,
  formDestinationCreateSchema,
  formDestinationSchema,
  formDestinationTestSchema,
  formDestinationUpdateSchema,
  formWebhookCreateSchema,
  okSchema,
  webhookDeliverySchema,
  webhookEndpointCreatedSchema,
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
import type { Destinations } from "./destinations.js";

// Form destinations (PRD 74): the form's Connect tab and where each answer
// went. Admins only, checked here on the server.
const tags = ["Forms admin"];
const errors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
  404: errorResponse("Form or destination not found"),
};
const id = z.string().min(1).max(200);
const formParam = z.object({ formId: id });
const destinationParam = formParam.extend({ destinationId: id });
const webhookParam = formParam.extend({ endpointId: id });
const submissionParam = formParam.extend({ submissionId: id });
const deliveryParam = submissionParam.extend({ deliveryId: id });

export function formDestinationRoutes(auth: Auth, destinations: Destinations) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/forms/*", requireAdmin(auth));
  const route = <P extends string>(
    method: "get" | "post" | "patch" | "delete",
    path: P,
  ) => ({ method, path, tags, security: signedIn }) as const;

  return app
    .openapi(
      createRoute({
        ...route("get", "/admin/forms/{formId}/connect"),
        request: { params: formParam },
        responses: {
          200: {
            description:
              "The form's destinations, the webhooks that hear it, and what the server can send right now. Viewers get webhook addresses masked.",
            content: json(formConnectSchema),
          },
          ...errors,
        },
      }),
      async (c) =>
        c.json(
          // Who it emails and what failed can name people (PRD 114).
          privacyOf(c).people(
            await destinations.connect(c.req.valid("param").formId, {
              full: c.get("session").user.role === "admin",
            }),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        ...route("post", "/admin/forms/{formId}/destinations"),
        request: {
          params: formParam,
          body: { required: true, content: json(formDestinationCreateSchema) },
        },
        responses: {
          201: {
            description: "Adds an email, Slack, auto-reply or newsletter step",
            content: json(formDestinationSchema),
          },
          400: errorResponse("The settings aren't valid"),
          409: errorResponse("The form has as many destinations as it can"),
          ...errors,
        },
      }),
      async (c) =>
        c.json(
          await destinations.create(
            c.req.valid("param").formId,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        ...route("patch", "/admin/forms/{formId}/destinations/{destinationId}"),
        request: {
          params: destinationParam,
          body: { required: true, content: json(formDestinationUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Changes a destination's settings, or turns it on or off",
            content: json(formDestinationSchema),
          },
          400: errorResponse("The settings aren't valid"),
          ...errors,
        },
      }),
      async (c) => {
        const { formId, destinationId } = c.req.valid("param");
        return c.json(
          await destinations.update(formId, destinationId, c.req.valid("json")),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        ...route(
          "delete",
          "/admin/forms/{formId}/destinations/{destinationId}",
        ),
        request: { params: destinationParam },
        responses: {
          200: {
            description: "Removes a destination",
            content: json(okSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { formId, destinationId } = c.req.valid("param");
        await destinations.remove(formId, destinationId);
        return c.json({ ok: true as const }, 200);
      },
    )
    .openapi(
      createRoute({
        ...route(
          "post",
          "/admin/forms/{formId}/destinations/{destinationId}/test",
        ),
        request: { params: destinationParam },
        responses: {
          200: {
            description:
              "Sends the latest answer (or a made-up one) now. An auto-reply's test goes to you.",
            content: json(formDestinationTestSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { formId, destinationId } = c.req.valid("param");
        return c.json(
          await destinations.test(
            formId,
            destinationId,
            c.get("session").user.email,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        ...route("post", "/admin/forms/{formId}/webhooks"),
        request: {
          params: formParam,
          body: { required: true, content: json(formWebhookCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A webhook for this form only. The secret is shown once.",
            content: json(webhookEndpointCreatedSchema),
          },
          400: errorResponse("The address isn't valid or can't be reached"),
          409: errorResponse("There are as many webhooks as there can be"),
          ...errors,
        },
      }),
      async (c) =>
        c.json(
          await destinations.addWebhook(
            c.req.valid("param").formId,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        ...route("post", "/admin/forms/{formId}/webhooks/{endpointId}/sample"),
        request: { params: webhookParam },
        responses: {
          200: {
            description:
              "Sends a sample form.submitted (marked test) to the webhook now, so Zapier or Make can learn the fields.",
            content: json(webhookDeliverySchema),
          },
          409: errorResponse("Wait a moment before sending another"),
          ...errors,
        },
      }),
      async (c) => {
        const { formId, endpointId } = c.req.valid("param");
        return c.json(
          await destinations.sampleWebhook(formId, endpointId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        ...route(
          "get",
          "/admin/forms/{formId}/submissions/{submissionId}/deliveries",
        ),
        request: { params: submissionParam },
        responses: {
          200: {
            description: "Where one answer went, destination by destination",
            content: json(formDeliveryListSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { formId, submissionId } = c.req.valid("param");
        return c.json(
          privacyOf(c).people(
            await destinations.forSubmission(formId, submissionId),
            submissionId,
            formId,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        ...route(
          "post",
          "/admin/forms/{formId}/submissions/{submissionId}/deliveries/{deliveryId}/retry",
        ),
        request: { params: deliveryParam },
        responses: {
          200: {
            description: "Sends a failed or skipped destination again, now",
            content: json(formDeliveryListSchema),
          },
          409: errorResponse("It isn't waiting to be sent again"),
          ...errors,
        },
      }),
      async (c) => {
        const { formId, submissionId, deliveryId } = c.req.valid("param");
        return c.json(
          await destinations.retry(formId, submissionId, deliveryId),
          200,
        );
      },
    );
}
