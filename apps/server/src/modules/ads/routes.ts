/*
 * Analytics → Ads (PRD 103, part B): the report for admins and viewers,
 * and "Import now" for admins, which reads Meta at once instead of waiting
 * for the day's import.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adImportResultSchema,
  adReturnsQuerySchema,
  adReturnsReportSchema,
  analyticsWindowSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { MetaGraphError } from "../feeds/meta.js";
import { type Ads, AdsNotConnected, failureMessage } from "./service.js";

const tags = ["Analytics"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

export function adsRoutes(auth: Auth, ads: Ads) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/analytics/ads", requireAdmin(auth));
  app.use("/admin/analytics/ads/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/ads",
        tags,
        security: signedIn,
        request: { query: adReturnsQuerySchema },
        responses: {
          200: {
            description:
              "Meta ad spend over the last 7, 30 or 90 UTC days beside the Stripe revenue credited to Meta visits (paid store orders and invoices, less refunds), return on ad spend from that revenue, and Meta's own reported purchases for comparison, in total, each day and by campaign and ad, in the store's currency. Counts and sums only.",
            content: json(adReturnsReportSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(await ads.report({ days }), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/analytics/ads/import",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Read the last 28 days of spend from Meta now, replacing them",
            content: json(adImportResultSchema),
          },
          ...adminErrors,
          409: errorResponse("Meta isn't connected"),
          502: errorResponse("Meta refused or didn't answer"),
        },
      }),
      async (c) => {
        try {
          return c.json(await ads.importSpend(), 200);
        } catch (error) {
          if (error instanceof AdsNotConnected)
            throw new HTTPException(409, { message: error.message });
          if (error instanceof MetaGraphError)
            throw new HTTPException(502, { message: failureMessage(error) });
          throw error;
        }
      },
    );
}
