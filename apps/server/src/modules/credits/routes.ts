import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminCreditAdjustInputSchema,
  adminCreditAdjustResponseSchema,
  adminCreditsOverviewSchema,
  creditLedgerPageSchema,
  creditSummarySchema,
  creditTopUpCheckoutInputSchema,
  creditTopUpCheckoutResponseSchema,
  errorResponseSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { invalidRequest } from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { Credits } from "./service.js";

const orgParams = z.object({ organizationId: z.string().min(1).max(200) });
const ledgerQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const security = [{ sessionCookie: [] }];
const errors = {
  401: {
    description: "Authentication required",
    content: json(errorResponseSchema),
  },
  403: {
    description: "Not permitted for this organisation or role",
    content: json(errorResponseSchema),
  },
};

export function creditsRoutes(auth: Auth, credits: Credits) {
  const routes = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  routes.use("/organizations/*", authenticated(auth));
  routes.use("/admin/credits", requireAdmin(auth));
  routes.use("/admin/credits/*", requireAdmin(auth));

  return routes
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/credits",
        tags: ["Credits"],
        summary: "Get organisation credit wallet summary",
        description:
          "Returns the organisation's current credit balance, monthly plan allowance, available GBP top-up packs, and recent ledger entries. Idempotently grants the monthly Free allowance when due (PRD 169).",
        security,
        request: { params: orgParams },
        responses: {
          200: {
            description: "Organisation credit wallet summary",
            content: json(creditSummarySchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const userId = c.get("session").user.id;
        return c.json(await credits.getSummary(organizationId, userId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/credits/ledger",
        tags: ["Credits"],
        summary: "List organisation credit ledger entries",
        security,
        request: { params: orgParams, query: ledgerQuery },
        responses: {
          200: {
            description: "Paginated credit ledger entries",
            content: json(creditLedgerPageSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const { limit, offset } = c.req.valid("query");
        const userId = c.get("session").user.id;
        await credits.assertMember(organizationId, userId);
        return c.json(
          await credits.listLedger(organizationId, { limit, offset }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/credits/topup",
        tags: ["Credits"],
        summary: "Start Stripe Checkout for a prepaid credit top-up pack",
        security,
        request: {
          params: orgParams,
          body: {
            content: json(creditTopUpCheckoutInputSchema),
            required: true,
          },
        },
        responses: {
          200: {
            description: "Stripe Checkout redirect URL",
            content: json(creditTopUpCheckoutResponseSchema),
          },
          ...errors,
          503: {
            description: "Stripe checkout is not configured",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const { packId, returnPath } = c.req.valid("json");
        const user = c.get("session").user;
        const result = await credits.createTopUpCheckout({
          organizationId,
          packId,
          userId: user.id,
          email: user.email,
          returnPath,
        });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/credits",
        tags: ["Admin"],
        summary: "Admin overview of organisation credit wallets and ledger",
        security,
        responses: {
          200: {
            description: "Credit wallet KPIs, workspace balances, and ledger",
            content: json(adminCreditsOverviewSchema),
          },
          ...errors,
        },
      }),
      async (c) => c.json(await credits.adminOverview(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/credits/adjust",
        tags: ["Admin"],
        summary: "Manually adjust an organisation's credit balance",
        security,
        request: {
          body: {
            content: json(adminCreditAdjustInputSchema),
            required: true,
          },
        },
        responses: {
          200: {
            description: "Updated credit balance and adjustment ledger entry",
            content: json(adminCreditAdjustResponseSchema),
          },
          400: {
            description: "Invalid adjustment or would drop balance below zero",
            content: json(errorResponseSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { organizationId, delta, reason } = c.req.valid("json");
        const actorUserId = c.get("session").user.id;
        const result = await credits.adjustCredits({
          organizationId,
          delta,
          reason,
          actorUserId,
        });
        return c.json(result, 200);
      },
    );
}
