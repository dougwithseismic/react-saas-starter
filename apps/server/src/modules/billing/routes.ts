import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminPaymentProvidersOverviewSchema,
  adminRetentionReportSchema,
  billingPlansSchema,
  billingPortalInputSchema,
  billingRedirectSchema,
  billingSummarySchema,
  billingTaxProfileInputSchema,
  billingTaxProfileSchema,
  checkoutInputSchema,
  errorResponseSchema,
  invoiceListSchema,
  morWebhookProviderIdSchema,
  retentionActionInputSchema,
  retentionActionResultSchema,
  yearlySwitchSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { emptyBodyAsJson } from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "./service.js";

const params = z.object({ organizationId: z.string().min(1).max(200) });
const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const errors = {
  401: {
    description: "Authentication required",
    content: json(errorResponseSchema),
  },
  403: {
    description: "Not a member, or not an owner or admin",
    content: json(errorResponseSchema),
  },
  503: {
    description: "Billing is switched off",
    content: json(errorResponseSchema),
  },
};
const security = [{ sessionCookie: [] }];

export function billingRoutes(auth: Auth, billing: Billing) {
  const routes = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0];
        const isPlan = issue?.path?.[0] === "plan";
        return c.json(
          {
            error: {
              code: "INVALID_REQUEST",
              message: isPlan
                ? "Choose a valid plan"
                : (issue?.message ?? "Choose a valid plan"),
              requestId: c.get("requestId"),
            },
          },
          400,
        );
      }
    },
  });
  routes.use("/organizations/*", authenticated(auth));
  routes.use("/admin/subscriptions/retention", requireAdmin(auth));
  routes.use("/admin/subscriptions/providers", requireAdmin(auth));
  // Site pricing cards and paywalls ask which plans are sold yearly.
  routes.use("/billing/plans", rateLimit({ limit: 120, windowMs: 60_000 }));
  // Stripe calls this with a signed raw body; it is not a browser endpoint.
  routes.post("/billing/webhook", async (c) => {
    const signature = c.req.header("stripe-signature");
    if (!signature)
      return c.json(
        {
          error: {
            code: "REQUEST_ERROR",
            message: "Missing Stripe signature",
            requestId: c.get("requestId"),
          },
        },
        400,
      );
    const result = await billing.receiveWebhook(await c.req.text(), signature);
    return c.json({ received: true, duplicate: result.duplicate }, 200);
  });
  // Pluggable MoR webhook endpoints (Paddle, Lemon Squeezy, Whop, PRD 176–178).
  routes.post("/billing/webhooks/:provider", async (c) => {
    const parsed = morWebhookProviderIdSchema.safeParse(
      c.req.param("provider"),
    );
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "UNKNOWN_PROVIDER",
            message: "Unknown payment provider webhook",
            requestId: c.get("requestId"),
          },
        },
        404,
      );
    }
    const rawBody = await c.req.text();
    const result = await billing.providers.receiveWebhook(
      parsed.data,
      rawBody,
      c.req.raw.headers,
    );
    return c.json(result, 200);
  });
  return routes
    .openapi(
      createRoute({
        method: "get",
        path: "/billing/plans",
        tags: ["Billing"],
        responses: {
          200: {
            description:
              "The paid plans checkout sells (`sold`), and those it sells yearly (`yearly`, PRD 125): each has a yearly Stripe price and a yearly label. Both empty while billing is switched off. `samples` is true on the starter's demo (DEMO_EMAIL set), whose plans show how a buyer's product bills",
            content: json(billingPlansSchema),
          },
        },
      }),
      (c) => {
        c.header("Cache-Control", "public, max-age=300");
        return c.json(billing.plans(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/billing",
        tags: ["Billing"],
        security,
        request: { params },
        responses: {
          200: {
            description: "Plan, entitlements and subscription state",
            content: json(billingSummarySchema),
          },
          401: errors[401],
          403: errors[403],
        },
      }),
      async (c) =>
        c.json(
          await billing.summary(
            c.req.valid("param").organizationId,
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/billing/checkout",
        tags: ["Billing"],
        security,
        request: {
          params,
          body: { content: json(checkoutInputSchema), required: true },
        },
        responses: {
          200: {
            description: "Stripe Checkout URL",
            content: json(billingRedirectSchema),
          },
          ...errors,
          409: {
            description:
              "The organisation already has a subscription, or a prepaid term already gives the plan",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) => {
        const user = c.get("session").user;
        const { plan, interval, language } = c.req.valid("json");
        const url = await billing.startCheckout(
          c.req.valid("param").organizationId,
          { id: user.id, email: user.email },
          plan,
          { interval, language },
        );
        return c.json({ url }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/billing/yearly",
        tags: ["Billing"],
        security,
        summary: "Switch to yearly",
        description:
          "Asks Stripe to move the open monthly subscription to its plan's yearly price (PRD 125). Stripe's webhook writes the change; the billing summary shows it then.",
        request: { params },
        responses: {
          202: {
            description: "Asked of Stripe",
            content: json(yearlySwitchSchema),
          },
          ...errors,
          402: {
            description: "The card was declined; nothing changed",
            content: json(errorResponseSchema),
          },
          409: {
            description:
              "No monthly subscription that can switch: none, already yearly, set to end, a payment failing, or the plan isn't sold yearly",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) =>
        c.json(
          await billing.switchToYearly(
            c.req.valid("param").organizationId,
            c.get("session").user.id,
          ),
          202,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/billing/yearly-offers/{offerId}/dismiss",
        tags: ["Billing"],
        security,
        summary: "Dismiss the yearly offer",
        request: {
          params: params.extend({ offerId: z.string().min(1).max(200) }),
        },
        responses: {
          204: { description: "Billing stops showing it" },
          ...errors,
          404: {
            description: "No such offer for this organisation",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) => {
        const { organizationId, offerId } = c.req.valid("param");
        await billing.dismissYearlyOffer(
          organizationId,
          offerId,
          c.get("session").user.id,
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/billing/portal",
        tags: ["Billing"],
        security,
        middleware: [emptyBodyAsJson] as const,
        // Optional (PRD 101): members' home comes back to itself, and its
        // Cancel membership opens Stripe's cancel step.
        request: {
          params,
          body: { required: false, content: json(billingPortalInputSchema) },
        },
        responses: {
          200: {
            description: "Stripe Customer Portal URL",
            content: json(billingRedirectSchema),
          },
          ...errors,
          409: {
            description:
              "No billing account yet, or nothing to cancel with `flow: cancel`",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) => {
        const url = await billing.openPortal(
          c.req.valid("param").organizationId,
          c.get("session").user.id,
          c.req.valid("json") ?? {},
        );
        return c.json({ url }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/billing/invoices",
        tags: ["Billing"],
        security,
        request: { params },
        responses: {
          200: {
            description: "Recent invoices, newest first",
            content: json(invoiceListSchema),
          },
          ...errors,
        },
      }),
      async (c) =>
        c.json(
          {
            invoices: await billing.invoices(
              c.req.valid("param").organizationId,
              c.get("session").user.id,
            ),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/billing/retention",
        tags: ["Billing"],
        security,
        summary:
          "Submit cancel-save exit survey and apply pause, keep, or cancel",
        request: {
          params,
          body: { required: true, content: json(retentionActionInputSchema) },
        },
        responses: {
          200: {
            description: "Recorded exit survey and resulting retention action",
            content: json(retentionActionResultSchema),
          },
          ...errors,
          400: {
            description: "Invalid input or sample demo subscription",
            content: json(errorResponseSchema),
          },
          409: {
            description: "No active subscription to change",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) =>
        c.json(
          await billing.retention.recordAndAct(
            c.req.valid("param").organizationId,
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/billing/tax-profile",
        tags: ["Billing"],
        security,
        summary: "Get organisation B2B tax & VAT/GST profile (PRD 168)",
        request: { params },
        responses: {
          200: {
            description:
              "Organisation legal name, tax ID, address and Stripe tax flags",
            content: json(billingTaxProfileSchema),
          },
          401: errors[401],
          403: errors[403],
        },
      }),
      async (c) =>
        c.json(
          await billing.getTaxProfile(
            c.req.valid("param").organizationId,
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/organizations/{organizationId}/billing/tax-profile",
        tags: ["Billing"],
        security,
        summary: "Save organisation B2B tax & VAT/GST profile (PRD 168)",
        request: {
          params,
          body: { required: true, content: json(billingTaxProfileInputSchema) },
        },
        responses: {
          200: {
            description: "Saved tax profile",
            content: json(billingTaxProfileSchema),
          },
          400: {
            description: "Invalid tax ID or country code",
            content: json(errorResponseSchema),
          },
          401: errors[401],
          403: errors[403],
        },
      }),
      async (c) =>
        c.json(
          await billing.updateTaxProfile(
            c.req.valid("param").organizationId,
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/subscriptions/retention",
        tags: ["Admin"],
        security,
        summary: "Admin retention and dunning report (PRD 165)",
        responses: {
          200: {
            description:
              "Exit survey breakdown, save rate, saved monthly value, and active/recent dunning notices",
            content: json(adminRetentionReportSchema),
          },
          401: errors[401],
          403: errors[403],
        },
      }),
      async (c) => c.json(await billing.retention.adminReport(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/subscriptions/providers",
        tags: ["Admin"],
        security,
        summary:
          "Payment providers & Merchant of Record overview (PRD 154, PRD 176)",
        responses: {
          200: {
            description:
              "Active payment provider, MoR status, configuration checklist for all 5 providers, and recent webhook events",
            content: json(adminPaymentProvidersOverviewSchema),
          },
          401: errors[401],
          403: errors[403],
        },
      }),
      async (c) => c.json(await billing.providers.adminOverview(), 200),
    );
}
