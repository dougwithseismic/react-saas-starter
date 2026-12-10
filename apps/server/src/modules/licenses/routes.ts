import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminLicenseChangeSchema,
  adminLicenseListQuerySchema,
  adminLicenseListSchema,
  adminLicenseSchema,
  adminOrderLicensesSchema,
  buyerLicenseListSchema,
  licenseActivateInputSchema,
  licenseAnswerSchema,
  licenseDeactivateInputSchema,
  licenseErrorCodes,
  licensePlanInputSchema,
  licensePlanListSchema,
  licensePlanSavedSchema,
  licenseSettingInputSchema,
  licenseSettingSchema,
  licenseValidateInputSchema,
  normaliseLicenseKey,
  paidPlanIdSchema,
  workspaceLicenseAnswerSchema,
  workspaceLicenseChangeSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { addressBlock, CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import {
  licenseRowShown,
  licenseShown,
  workspaceLicenseShown,
} from "./privacy.js";
import type { Licenses } from "./service.js";

const tags = ["Licenses"];
const noStore = "private, no-store";

/**
 * How often the public calls answer: per address (an IPv6 /64 as one), all
 * three together, and per key. An unknown key costs a guess from the
 * address's allowance like any other, so guessing a 125-bit key is useless.
 */
export const licenseRateLimits = {
  perAddress: { limit: 120, windowMs: 60_000 },
  perKey: { limit: 30, windowMs: 60_000 },
};
export type LicenseRateLimits = typeof licenseRateLimits;

const licenseParams = z.object({ licenseId: z.string().min(1).max(100) });
const orderParams = z.object({ orderId: z.string().min(1).max(100) });
const productParams = z.object({ productId: z.string().min(1).max(100) });
const planParams = z.object({ planId: paidPlanIdSchema });
const workspaceParams = z.object({
  organizationId: z.string().min(1).max(100),
});
const workspaceErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("You are not a member of this organisation"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change keys",
  ),
  404: errorResponse("That license doesn't exist"),
};
const publicErrors = {
  400: errorResponse("The request isn't valid: a field is missing or too long"),
  404: errorResponse(
    "No license has that key (`LICENSE_NOT_FOUND`), or the instance isn't this key's (`INSTANCE_NOT_FOUND`)",
  ),
  429: errorResponse(
    "Too many calls from this address or about this key (`RATE_LIMITED`); wait for `Retry-After` seconds",
  ),
};

function tooMany(c: Context<AppEnv>, retryAfter: number): never {
  c.header("Retry-After", String(retryAfter));
  throw new HTTPException(429, {
    message: "Too many license checks; try again shortly",
    cause: { code: licenseErrorCodes.rateLimited },
  });
}

/**
 * License keys (PRD 150, part A): the three public calls a seller's app
 * makes, open to any origin with no sign-in (the CORS that allows it is in
 * app.ts); Admin → Store → Licenses and a product's setting; and the
 * buyer's own keys. Part B: plans' settings, and a workspace's plan key in
 * Account → Billing. Keys are made by the store's order writer and
 * billing's listeners, and for the workspaces already on a plan when an
 * admin ticks it.
 */
export function licenseRoutes(
  auth: Auth,
  licenses: Licenses,
  limits: LicenseRateLimits = licenseRateLimits,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  const perAddress = fixedWindow(limits.perAddress);
  const perKey = fixedWindow(limits.perKey);
  // Every public call, before its body is read: the address's allowance.
  app.use("/licenses/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const taken = perAddress.take(
      addressBlock(c.req.header(CLIENT_IP_HEADER) ?? "unknown"),
    );
    if (!taken.ok) tooMany(c, taken.retryAfter);
    await next();
  });
  /** The key's allowance, as written however it was typed. */
  const limitKey = (c: Context<AppEnv>, key: string) => {
    const taken = perKey.take(normaliseLicenseKey(key) ?? key.trim());
    if (!taken.ok) tooMany(c, taken.retryAfter);
  };
  app.use("/admin/store/licenses", requireAdmin(auth));
  app.use("/admin/store/licenses/*", requireAdmin(auth));
  app.use("/admin/store/orders/:orderId/licenses", requireAdmin(auth));
  app.use("/admin/store/products/:productId/license", requireAdmin(auth));
  app.use("/admin/store/license-plans", requireAdmin(auth));
  app.use("/admin/store/license-plans/*", requireAdmin(auth));
  app.use("/account/orders/:orderId/licenses", authenticated(auth));
  app.use(
    "/organizations/:organizationId/billing/license",
    authenticated(auth),
  );
  app.use(
    "/organizations/:organizationId/billing/license/*",
    authenticated(auth),
  );
  const change = (description: string) => ({
    200: { description, content: json(adminLicenseChangeSchema) },
    ...adminErrors,
    409: errorResponse("The key's order was refunded, so it stays off"),
  });

  return (
    app
      // --- The public calls -------------------------------------------
      .openapi(
        createRoute({
          method: "post",
          path: "/licenses/validate",
          tags,
          request: {
            body: { required: true, content: json(licenseValidateInputSchema) },
          },
          responses: {
            200: {
              description:
                "What the key is: its status (`active`, `expired`, `disabled` or `refunded`), its product, its expiry and its activations. `valid` is true when it's active and, with an `instance`, that instance is still active on it. Never who bought it. No sign-in: the key is the secret, and any origin may call it",
              content: json(licenseAnswerSchema),
            },
            ...publicErrors,
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          limitKey(c, input.key);
          return c.json(await licenses.validate(input), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/licenses/activate",
          tags,
          request: {
            body: { required: true, content: json(licenseActivateInputSchema) },
          },
          responses: {
            200: {
              description:
                "The key activated on a new instance, named by your app (a device, an install). Keep `instance.id` to validate and deactivate it",
              content: json(licenseAnswerSchema),
            },
            ...publicErrors,
            403: errorResponse(
              "The key has expired (`LICENSE_EXPIRED`), been disabled (`LICENSE_DISABLED`) or its order refunded (`LICENSE_REFUNDED`)",
            ),
            409: errorResponse(
              "The key is active on as many instances as it allows (`ACTIVATION_LIMIT_REACHED`); the message names the limit",
            ),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          limitKey(c, input.key);
          return c.json(await licenses.activate(input), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/licenses/deactivate",
          tags,
          request: {
            body: {
              required: true,
              content: json(licenseDeactivateInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "The instance deactivated, freeing one activation. Deactivating one already gone answers the same",
              content: json(licenseAnswerSchema),
            },
            ...publicErrors,
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          limitKey(c, input.key);
          return c.json(await licenses.deactivate(input), 200);
        },
      )
      // --- Admin → Store → Licenses ------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/licenses",
          tags,
          security: signedIn,
          request: { query: adminLicenseListQuerySchema },
          responses: {
            200: {
              description:
                "License keys, newest first, 25 a page, with how many each status holds. `q` matches the key (any case, with or without dashes), the product, the order number or the buyer's name or email; `status` is active, expired, disabled or refunded; `product` is one product's id",
              content: json(adminLicenseListSchema),
            },
            401: adminErrors[401],
            403: adminErrors[403],
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const query = c.req.valid("query");
          const list = await licenses.list({
            ...query,
            sampleOnly: privacy.limitsSearch(query.q),
          });
          c.header("Cache-Control", noStore);
          return c.json(
            {
              ...list,
              items: list.items.map((row) => licenseRowShown(row, privacy)),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/licenses/{licenseId}",
          tags,
          security: signedIn,
          request: { params: licenseParams },
          responses: {
            200: {
              description:
                "A key: its status, product, order, buyer and its activations (the active ones and the last 50 that ended)",
              content: json(adminLicenseSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(
            licenseShown(
              await licenses.get(c.req.valid("param").licenseId),
              privacyOf(c),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/licenses/{licenseId}/disable",
          tags,
          security: signedIn,
          request: { params: licenseParams },
          responses: change(
            "The key disabled: the public calls answer `disabled` and it can't be activated until it's turned back on",
          ),
        }),
        async (c) =>
          c.json(
            await licenses.disable(
              c.req.valid("param").licenseId,
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/licenses/{licenseId}/enable",
          tags,
          security: signedIn,
          request: { params: licenseParams },
          responses: change("The key turned back on"),
        }),
        async (c) =>
          c.json(await licenses.enable(c.req.valid("param").licenseId), 200),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/store/licenses/{licenseId}/activations/{activationId}",
          tags,
          security: signedIn,
          request: {
            params: licenseParams.extend({
              activationId: z.string().min(1).max(100),
            }),
          },
          responses: {
            200: {
              description:
                "One activation removed, freeing it: the app's next validate of that instance says it isn't active",
              content: json(adminLicenseChangeSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { licenseId, activationId } = c.req.valid("param");
          return c.json(
            await licenses.removeActivation(
              licenseId,
              activationId,
              c.get("session").user.id,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/orders/{orderId}/licenses",
          tags,
          security: signedIn,
          request: { params: orderParams },
          responses: {
            200: {
              description: "The order's license keys, in its lines' order",
              content: json(adminOrderLicensesSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const rows = await licenses.forOrder(c.req.valid("param").orderId);
          c.header("Cache-Control", noStore);
          return c.json(
            { licenses: rows.map((row) => licenseRowShown(row, privacy)) },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/products/{productId}/license",
          tags,
          security: signedIn,
          request: { params: productParams },
          responses: {
            200: {
              description:
                "Whether a product issues a license key with each unit sold, its activation limit (null: unlimited), how many days a key lasts (null: forever) and how many it has issued",
              content: json(licenseSettingSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await licenses.settingOf(c.req.valid("param").productId), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/products/{productId}/license",
          tags,
          security: signedIn,
          request: {
            params: productParams,
            body: { required: true, content: json(licenseSettingInputSchema) },
          },
          responses: {
            200: {
              description:
                "The setting saved. It applies to orders paid from now on; keys already issued keep their limit and expiry",
              content: json(licenseSettingSchema),
            },
            400: errorResponse(
              "Only downloads and bundles issue keys, or a number is out of range",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await licenses.saveSetting(
              c.req.valid("param").productId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      // --- Plans' keys (part B) ----------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/license-plans",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Each paid plan: whether a workspace subscribed to it gets a license key, the activations that key allows (null: unlimited), how many workspaces' keys it gives now and how many workspaces are on it",
              content: json(licensePlanListSchema),
            },
            401: adminErrors[401],
            403: adminErrors[403],
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json({ plans: await licenses.planSettings() }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/license-plans/{planId}",
          tags,
          security: signedIn,
          request: {
            params: planParams,
            body: { required: true, content: json(licensePlanInputSchema) },
          },
          responses: {
            200: {
              description:
                "The plan's setting saved. Ticking it gives a key to every workspace on the plan without one; unticking it stops their keys, each sending `license.revoked`. The activation limit applies to the plan's keys at once",
              content: json(licensePlanSavedSchema),
            },
            400: errorResponse(
              "Not a paid plan, or the activation limit is out of range",
            ),
            401: adminErrors[401],
            403: adminErrors[403],
          },
        }),
        async (c) => {
          const { planId } = c.req.valid("param");
          const input = c.req.valid("json");
          const { made, stopped, ...saved } = await licenses.savePlan(
            planId,
            input,
          );
          c.set("auditDetails", {
            plan: planId,
            enabled: input.enabled,
            activationLimit: input.activationLimit,
            made,
            stopped,
          });
          return c.json(saved, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/organizations/{organizationId}/billing/license",
          tags,
          security: signedIn,
          request: { params: workspaceParams },
          responses: {
            200: {
              description:
                "The workspace's license key for its plan, for any member: its status, the plan giving it, when it ends, its activations and the instances active on it. Null until the workspace subscribes to a plan that gives one; `plans` names the plans that do, and `canManage` whether this member can deactivate an instance",
              content: json(workspaceLicenseAnswerSchema),
            },
            ...workspaceErrors,
          },
        }),
        async (c) => {
          const { organizationId } = c.req.valid("param");
          const answer = await licenses.forWorkspace(
            organizationId,
            c.get("session").user.id,
          );
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          return c.json(
            workspaceLicenseShown(answer, privacyOf(c), organizationId),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/organizations/{organizationId}/billing/license/activations/{activationId}",
          tags,
          security: signedIn,
          request: {
            params: workspaceParams.extend({
              activationId: z.string().min(1).max(100),
            }),
          },
          responses: {
            200: {
              description:
                "One instance deactivated by an owner or admin, freeing its activation: the app's next validate of it says it isn't active. Sends `license.deactivated`",
              content: json(workspaceLicenseChangeSchema),
            },
            401: workspaceErrors[401],
            403: errorResponse(
              "Not a member, or only owners and admins can deactivate",
            ),
            404: errorResponse(
              "The workspace has no key, or that instance isn't active on it",
            ),
          },
        }),
        async (c) => {
          const { organizationId, activationId } = c.req.valid("param");
          return c.json(
            await licenses.removeWorkspaceActivation(
              organizationId,
              activationId,
              c.get("session").user.id,
            ),
            200,
          );
        },
      )
      // --- The buyer ---------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/account/orders/{orderId}/licenses",
          tags,
          security: signedIn,
          request: { params: orderParams },
          responses: {
            200: {
              description:
                "The license keys of one of the signed-in buyer's own orders",
              content: json(buyerLicenseListSchema),
            },
            401: errorResponse("Sign in to continue"),
            404: errorResponse("Not one of your orders"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          return c.json(
            {
              licenses: await licenses.mine(
                c.get("session").user.id,
                c.req.valid("param").orderId,
              ),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/orders/session/{sessionId}/licenses",
          tags,
          request: {
            params: z.object({ sessionId: z.string().min(1).max(300) }),
          },
          responses: {
            200: {
              description:
                "The license keys of the order a Stripe checkout session paid for, for the completion page: none until Stripe's webhook says it's paid. The session id, from Stripe's redirect, is what lets you see them",
              content: json(buyerLicenseListSchema),
            },
            404: errorResponse("No order has that session"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          return c.json(
            {
              licenses: await licenses.bySession(
                c.req.valid("param").sessionId,
              ),
            },
            200,
          );
        },
      )
  );
}
