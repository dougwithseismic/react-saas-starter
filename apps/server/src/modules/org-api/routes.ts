import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  hasFeature,
  managesOrganization,
  orgApiKeyCreatedSchema,
  orgApiKeyCreateSchema,
  orgApiKeyListSchema,
  orgApiKeyRevokeSchema,
  orgWebhookDeleteSchema,
  orgWebhookDeliveryListSchema,
  orgWebhookDeliverySchema,
  orgWebhookEndpointCreatedSchema,
  orgWebhookEndpointCreateSchema,
  orgWebhookEndpointListSchema,
  orgWebhookEndpointSchema,
  orgWebhookEndpointUpdateSchema,
  orgWebhookSecretSchema,
  upgradeRequiredCode,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "../billing/service.js";
import type { OrgApiKeys } from "./keys.js";
import type { OrgWebhooks } from "./webhooks.js";

const tags = ["Organisations"];
const orgParams = z.object({ organizationId: z.string().min(1).max(200) });
const keyParams = orgParams.extend({ keyId: z.string().min(1).max(200) });
const endpointParams = orgParams.extend({
  endpointId: z.string().min(1).max(200),
});
const deliveryParams = endpointParams.extend({
  deliveryId: z.string().min(1).max(200),
});

const authErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Not an owner or admin of this organisation, or the plan lacks API access (UPGRADE_REQUIRED)",
  ),
};

/**
 * Organisation-scoped API keys and self-serve org webhooks (PRD 164).
 *
 * Every route is authorized server-side for organisation owners and admins
 * only. Read endpoints return `entitled: boolean` so the UI shows a clean
 * upgrade nudge without console errors; create/mutate endpoints require the
 * `apiAccess` plan entitlement (403 `UPGRADE_REQUIRED`). Revoking a key or
 * deleting an endpoint stays allowed even after a plan downgrade.
 */
export function orgApiRoutes(
  db: Database,
  auth: Auth,
  billing: Pick<Billing, "entitlements">,
  keys: OrgApiKeys,
  webhooks: OrgWebhooks,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/organizations/:organizationId/api-keys", authenticated(auth));
  app.use("/organizations/:organizationId/api-keys/*", authenticated(auth));
  app.use("/organizations/:organizationId/webhooks", authenticated(auth));
  app.use("/organizations/:organizationId/webhooks/*", authenticated(auth));

  async function requireOrgManager(
    c: Context<AppEnv>,
    organizationId: string,
  ): Promise<{ userId: string }> {
    const userId = c.get("session").user.id;
    const [membership] = await db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, organizationId),
          eq(schema.member.userId, userId),
        ),
      )
      .limit(1);
    if (!membership)
      throw new HTTPException(403, {
        message: "You're not a member of this organisation",
      });
    if (!managesOrganization(membership.role))
      throw new HTTPException(403, {
        message:
          "Only organisation owners and admins can manage API keys and webhooks",
      });
    return { userId };
  }

  async function isEntitled(organizationId: string): Promise<boolean> {
    const entitlements = await billing.entitlements(organizationId);
    return hasFeature(entitlements, "apiAccess");
  }

  async function requireApiAccess(organizationId: string): Promise<void> {
    if (!(await isEntitled(organizationId)))
      throw new HTTPException(403, {
        message:
          "API keys and webhooks aren't part of this organisation's plan. Upgrade in Billing to enable API access.",
        cause: { code: upgradeRequiredCode },
      });
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/api-keys",
        tags,
        security: signedIn,
        request: { params: orgParams },
        responses: {
          200: {
            description:
              "Organisation API keys (without hashes or plaintext tokens)",
            content: json(orgApiKeyListSchema),
          },
          ...authErrors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        const [listed, entitled] = await Promise.all([
          keys.list(organizationId),
          isEntitled(organizationId),
        ]);
        return c.json({ keys: listed, entitled }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/api-keys",
        tags,
        security: signedIn,
        request: {
          params: orgParams,
          body: { content: json(orgApiKeyCreateSchema), required: true },
        },
        responses: {
          201: {
            description:
              "The newly created API key with its plaintext token (shown once)",
            content: json(orgApiKeyCreatedSchema),
          },
          400: errorResponse("Check the API key details"),
          ...authErrors,
          409: errorResponse("Maximum number of active API keys reached"),
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const { userId } = await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        const created = await keys.create(
          organizationId,
          userId,
          c.req.valid("json"),
        );
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/organizations/{organizationId}/api-keys/{keyId}",
        tags,
        security: signedIn,
        request: { params: keyParams },
        responses: {
          200: {
            description: "The revoked API key",
            content: json(orgApiKeyRevokeSchema),
          },
          ...authErrors,
          404: errorResponse("API key not found"),
        },
      }),
      async (c) => {
        const { organizationId, keyId } = c.req.valid("param");
        const { userId } = await requireOrgManager(c, organizationId);
        const key = await keys.revoke(organizationId, keyId, userId);
        return c.json({ key }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/webhooks",
        tags,
        security: signedIn,
        request: { params: orgParams },
        responses: {
          200: {
            description:
              "Organisation webhook endpoints (without signing secrets)",
            content: json(orgWebhookEndpointListSchema),
          },
          ...authErrors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        const [listed, entitled] = await Promise.all([
          webhooks.listEndpoints(organizationId),
          isEntitled(organizationId),
        ]);
        return c.json({ endpoints: listed, entitled }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/webhooks/deliveries",
        tags,
        security: signedIn,
        request: { params: orgParams },
        responses: {
          200: {
            description: "Recent webhook deliveries for this organisation",
            content: json(orgWebhookDeliveryListSchema),
          },
          ...authErrors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        const deliveries = await webhooks.listDeliveries(organizationId);
        return c.json({ deliveries }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/webhooks",
        tags,
        security: signedIn,
        request: {
          params: orgParams,
          body: {
            content: json(orgWebhookEndpointCreateSchema),
            required: true,
          },
        },
        responses: {
          201: {
            description:
              "The newly created webhook endpoint with its signing secret (shown once)",
            content: json(orgWebhookEndpointCreatedSchema),
          },
          400: errorResponse(
            "Invalid webhook details or address refused by SSRF guard",
          ),
          ...authErrors,
          409: errorResponse("Maximum number of webhook endpoints reached"),
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const { userId } = await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        const created = await webhooks.createEndpoint(
          organizationId,
          userId,
          c.req.valid("json"),
        );
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/organizations/{organizationId}/webhooks/{endpointId}",
        tags,
        security: signedIn,
        request: {
          params: endpointParams,
          body: {
            content: json(orgWebhookEndpointUpdateSchema),
            required: true,
          },
        },
        responses: {
          200: {
            description: "The updated webhook endpoint",
            content: json(orgWebhookEndpointSchema),
          },
          400: errorResponse(
            "Invalid webhook details or address refused by SSRF guard",
          ),
          ...authErrors,
          404: errorResponse("Webhook endpoint not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        const updated = await webhooks.updateEndpoint(
          organizationId,
          endpointId,
          c.req.valid("json"),
        );
        return c.json(updated, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/organizations/{organizationId}/webhooks/{endpointId}",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description: "Webhook endpoint deleted",
            content: json(orgWebhookDeleteSchema),
          },
          ...authErrors,
          404: errorResponse("Webhook endpoint not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        return c.json(
          await webhooks.deleteEndpoint(organizationId, endpointId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/webhooks/{endpointId}/rotate-secret",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description: "The new signing secret (shown once)",
            content: json(orgWebhookSecretSchema),
          },
          ...authErrors,
          404: errorResponse("Webhook endpoint not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        return c.json(
          await webhooks.rotateSecret(organizationId, endpointId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/webhooks/{endpointId}/test",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description: "The test ping delivery result",
            content: json(orgWebhookDeliverySchema),
          },
          ...authErrors,
          404: errorResponse("Webhook endpoint not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        return c.json(await webhooks.test(organizationId, endpointId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/webhooks/{endpointId}/deliveries",
        tags,
        security: signedIn,
        request: { params: endpointParams },
        responses: {
          200: {
            description: "Recent deliveries for this webhook endpoint",
            content: json(orgWebhookDeliveryListSchema),
          },
          ...authErrors,
          404: errorResponse("Webhook endpoint not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        const deliveries = await webhooks.listDeliveries(
          organizationId,
          endpointId,
        );
        return c.json({ deliveries }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/webhooks/{endpointId}/deliveries/{deliveryId}/retry",
        tags,
        security: signedIn,
        request: { params: deliveryParams },
        responses: {
          200: {
            description: "The retried delivery result",
            content: json(orgWebhookDeliverySchema),
          },
          ...authErrors,
          404: errorResponse("Webhook delivery not found"),
        },
      }),
      async (c) => {
        const { organizationId, endpointId, deliveryId } = c.req.valid("param");
        await requireOrgManager(c, organizationId);
        await requireApiAccess(organizationId);
        return c.json(
          await webhooks.retryDelivery(organizationId, deliveryId, endpointId),
          200,
        );
      },
    );
}
