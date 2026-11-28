import type { Hook } from "@hono/zod-openapi";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminAffiliateDetailSchema,
  adminAffiliateListSchema,
  adminAffiliateSchema,
  adminCommissionListSchema,
  affiliateApplicationSchema,
  affiliateDashboardSchema,
  affiliateDecisionSchema,
  affiliateFlagSchema,
  affiliateOverviewSchema,
  applicationListSchema,
  commissionQuerySchema,
  errorResponseSchema,
  flagActionSchema,
  flagListSchema,
  flagQuerySchema,
  monthSchema,
  notificationSettingsSchema,
  payoutDetailsSchema,
  payoutListSchema,
  payoutQuerySchema,
  payoutSchema,
  payoutSettingsSchema,
  programOverviewSchema,
  recordPayoutSchema,
  referralVisitResultSchema,
  referralVisitSchema,
  setRateSchema,
  statementSchema,
} from "@repo/contracts";
import { setCookie } from "hono/cookie";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import { type AdminActor, type AdminEnv, adminAccess } from "./access.js";
import { referralCookie } from "./referrals.js";
import type { Affiliates } from "./service.js";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const error = (description: string) => ({
  description,
  content: json(errorResponseSchema),
});
type Security = Record<string, string[]>[];
const signedIn: Security = [{ sessionCookie: [] }];
const adminOrToken: Security = [
  { sessionCookie: [] },
  { affiliatesReadToken: [] },
];
const affiliateParams = z.object({ affiliateId: z.string().min(1).max(200) });
const monthParams = z.object({ month: monthSchema });
const flagParams = z.object({ flagId: z.string().min(1).max(200) });

// Answers a request that fails validation with the first problem found.
function invalid<E extends { Variables: { requestId: string } }>(): Hook<
  unknown,
  E,
  string,
  unknown
> {
  return (result, c) => {
    if (!result.success)
      return c.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: result.error.issues[0]?.message ?? "Check the request",
            requestId: c.get("requestId"),
          },
        },
        400,
      );
  };
}

function adminId(actor: AdminActor) {
  // Write routes refuse the token before the handler runs.
  if (actor.kind !== "admin") throw new Error("An admin is required");
  return actor.userId;
}

export function affiliateRoutes(
  auth: Auth,
  affiliates: Affiliates,
  env: Environment,
) {
  const reader = adminAccess(auth, env.AFFILIATES_READ_TOKEN, {
    allowReadToken: true,
  });
  const admin = adminAccess(auth, env.AFFILIATES_READ_TOKEN, {
    allowReadToken: false,
  });
  const adminErrors = {
    401: error("Sign in, or send a valid read token"),
    403: error("Not an admin, or the read token on a route that changes data"),
  };

  const own = new OpenAPIHono<AppEnv>({ defaultHook: invalid<AppEnv>() });
  own.use("/affiliates/me", authenticated(auth));
  own.use("/affiliates/me/*", authenticated(auth));
  const ownRoutes = own
    // Called by the web app when a page opens with ?ref=<code>. Public.
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/visits",
        tags: ["Affiliates"],
        request: {
          body: { content: json(referralVisitSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Whether the code is a live affiliate's. When it is, and no live referral cookie is set, the response sets one.",
            content: json(referralVisitResultSchema),
          },
        },
      }),
      async (c) => {
        const { code, via } = c.req.valid("json");
        const result = await affiliates.recordVisit(
          code,
          via,
          c.req.header("cookie"),
        );
        if (result.cookie)
          setCookie(c, referralCookie, result.cookie, {
            path: "/",
            httpOnly: true,
            sameSite: "Lax",
            secure: env.NODE_ENV === "production",
            maxAge: affiliates.terms.cookieDays * 86_400,
          });
        return c.json({ accepted: result.accepted }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The program's terms and, once applied, the affiliate's link, numbers and latest commissions",
            content: json(affiliateOverviewSchema),
          },
          401: error("Authentication required"),
        },
      }),
      async (c) =>
        c.json(await affiliates.overview(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/me",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(affiliateApplicationSchema), required: true },
        },
        responses: {
          201: {
            description: "Applied; an admin decides",
            content: json(affiliateOverviewSchema),
          },
          400: error("The application is incomplete"),
          401: error("Authentication required"),
          409: error("Already applied"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.apply(c.get("session").user.id, c.req.valid("json")),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/payout",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(payoutSettingsSchema), required: true },
        },
        responses: {
          200: {
            description: "Payout method and details saved",
            content: json(affiliateOverviewSchema),
          },
          400: error("The details are incomplete"),
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updatePayout(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me/dashboard",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The last 30 days by day, conversion, balances and the next payout, the rate, campaign tags, the site pages to link to and email settings",
            content: json(affiliateDashboardSchema),
          },
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(await affiliates.dashboard(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/notifications",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(notificationSettingsSchema), required: true },
        },
        responses: {
          200: {
            description: "Which program emails the affiliate gets",
            content: json(notificationSettingsSchema),
          },
          400: error("The settings are incomplete"),
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateNotifications(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    );

  const adminRoutes = new OpenAPIHono<AdminEnv>({
    defaultHook: invalid<AdminEnv>(),
  })
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        responses: {
          200: {
            description:
              "Affiliates who have been decided on, with their numbers",
            content: json(adminAffiliateListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ affiliates: await affiliates.affiliates() }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/overview",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        responses: {
          200: {
            description:
              "The program over the last 30 days: visits, referred sign-ups, referred revenue and commissions by day, the top affiliates, applications waiting and open flags",
            content: json(programOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await affiliates.programOverview(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/flags",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: flagQuerySchema },
        responses: {
          200: {
            description: "Self-referral and fraud flags, newest first",
            content: json(flagListSchema),
          },
          400: error("Not a flag status"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json({ flags: await affiliates.flags(c.req.valid("query")) }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/flags/{flagId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: flagParams,
          body: { content: json(flagActionSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Dismissed, or reversed: the referral's unpaid commissions are reversed and its later invoices earn nothing",
            content: json(affiliateFlagSchema),
          },
          ...adminErrors,
          404: error("No such flag"),
          409: error("Already resolved, or a flag that can't be reversed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.resolveFlag(
            c.req.valid("param").flagId,
            c.req.valid("json").action,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/applications",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        responses: {
          200: {
            description: "Applications waiting for a decision, newest first",
            content: json(applicationListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json({ applications: await affiliates.applications() }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/statements/{month}",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { params: monthParams },
        responses: {
          200: {
            description:
              "Commissions owed, paid and pending for a month (YYYY-MM, UTC), per affiliate and currency",
            content: json(statementSchema),
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await affiliates.statement(c.req.valid("param").month), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/statements/{month}/export",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { params: monthParams },
        responses: {
          200: {
            description:
              "The month's statement as CSV, one line per commission owed or paid",
            content: { "text/csv": { schema: z.string() } },
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { month } = c.req.valid("param");
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          `attachment; filename="affiliate-statement-${month}.csv"`,
        );
        c.header("cache-control", "no-store");
        return c.body(await affiliates.statementCsv(month), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/commissions",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: commissionQuerySchema },
        responses: {
          200: {
            description: "The latest 200 commissions, newest first",
            content: json(adminCommissionListSchema),
          },
          400: error("Not a commission status"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          { commissions: await affiliates.commissions(c.req.valid("query")) },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/payouts",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: payoutQuerySchema },
        responses: {
          200: {
            description: "Recorded payouts, newest first",
            content: json(payoutListSchema),
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          { payouts: await affiliates.payouts(c.req.valid("query").month) },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/payouts",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          body: { content: json(recordPayoutSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Recorded; the commissions it covers are marked paid, with who and when",
            content: json(payoutSchema),
          },
          400: error("The payout is incomplete, or the month hasn't started"),
          ...adminErrors,
          404: error("No such affiliate"),
          409: error("The amount doesn't match what is owed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.recordPayout(
            c.req.valid("json"),
            adminId(c.get("actor")),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/{affiliateId}/decision",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(affiliateDecisionSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Approved (with a code and link), rejected, suspended or reinstated",
            content: json(adminAffiliateSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
          409: error("The decision doesn't fit the affiliate's status"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.decide(
            c.req.valid("param").affiliateId,
            c.req.valid("json").decision,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}/payout-details",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description: "Where to send the affiliate's payouts",
            content: json(payoutDetailsSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) => {
        c.header("cache-control", "no-store");
        return c.json(
          await affiliates.payoutDetails(c.req.valid("param").affiliateId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/affiliates/{affiliateId}/rate",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(setRateSchema), required: true },
        },
        responses: {
          200: {
            description:
              "The affiliate's own rate, used for invoices paid from now on; null goes back to the program's terms. Recorded with who and when.",
            content: json(adminAffiliateDetailSchema),
          },
          400: error("Not a rate"),
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.setRate(
            c.req.valid("param").affiliateId,
            c.req.valid("json").rate,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    // Last, so the fixed paths above aren't read as an affiliate id.
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description:
              "One affiliate with their rate and its history, flags and campaign tags",
            content: json(adminAffiliateDetailSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.affiliateDetail(c.req.valid("param").affiliateId),
          200,
        ),
    );

  return new OpenAPIHono<AppEnv>()
    .route("/", ownRoutes)
    .route("/", adminRoutes);
}
