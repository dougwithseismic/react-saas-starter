import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsContentSchema,
  analyticsConversionQuerySchema,
  analyticsConversionSchema,
  analyticsIngestSchema,
  analyticsOverviewSchema,
  analyticsWindowSchema,
  contentQuerySchema,
  firstTouchQuerySchema,
  firstTouchResponseSchema,
  opensAdmin,
} from "@repo/contracts";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { ensureVisitor } from "../experiments/visitor.js";
import type { Attribution } from "./attribution.js";
import type { Metrics } from "./metrics.js";
import { clientEvents, type EventStore } from "./store.js";

const tags = ["Analytics"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

// A browser flushes every few seconds while a page is open.
export const ingestLimit = { limit: 120, windowMs: 60_000 };

export function analyticsRoutes(
  auth: Auth,
  store: EventStore,
  metrics: Metrics,
  env: Pick<Environment, "NODE_ENV" | "APP_ORIGIN">,
  attribution: Pick<Attribution, "forUser" | "forOrganization">,
  limits = ingestLimit,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/events", rateLimit(limits));
  app.use("/admin/analytics/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/events",
        tags,
        request: {
          body: { required: true, content: json(analyticsIngestSchema) },
        },
        responses: {
          204: {
            description:
              "Stored in the background. Unregistered events and properties are dropped; bots, signed-in admins and impersonations are not stored. Sets the exp_vid cookie when missing. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const { id, bot } = ensureVisitor(c, env.NODE_ENV === "production");
        if (bot || !id || !input.events.length) return c.body(null, 204);
        const headers = c.req.raw.headers;
        const session = /session_token/.test(headers.get("cookie") ?? "")
          ? await auth.api.getSession({ headers })
          : null;
        // Admins, and admins acting as someone, aren't customers.
        if (opensAdmin(session?.user.role) || session?.session.impersonatedBy)
          return c.body(null, 204);
        void store.enqueue(
          clientEvents(
            input,
            { visitorId: id, userId: session?.user.id ?? null },
            env.APP_ORIGIN,
          ),
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/overview",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
          }),
        },
        responses: {
          200: {
            description:
              "Visitors, sessions, page views and bounces over the last 7, 30 or 90 UTC days, by day, by page and by referrer, and every registered event with its count",
            content: json(analyticsOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(await metrics.overview(days), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/analytics/conversion",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(analyticsConversionQuerySchema),
          },
        },
        responses: {
          200: {
            description:
              "Of the visitors who viewed the page in the window, how many then reached the goal: the measured baseline for an experiment. Reads only.",
            content: json(analyticsConversionSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await metrics.conversion(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/content",
        tags,
        security: signedIn,
        request: { query: contentQuerySchema },
        responses: {
          200: {
            description:
              "The content report: per page, new visitors who first landed on it, sessions that viewed it, went on from it or left from it, and the sign-ups and paying organisations whose first page it was, with stale pages flagged; and the funnel from first visit through a tool or download to sign-up and payment, optionally for one landing page",
            content: json(analyticsContentSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const days = analyticsWindowSchema.parse(query.days);
        return c.json(await metrics.content({ days, page: query.page }), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/first-touch",
        tags,
        security: signedIn,
        request: { query: firstTouchQuerySchema },
        responses: {
          200: {
            description:
              "Where an account or organisation first came from: landing page, referring site and campaign tags. Null when it arrived before first touch was kept, or without a stored visit.",
            content: json(firstTouchResponseSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { userId, organizationId } = c.req.valid("query");
        const firstTouch = userId
          ? await attribution.forUser(userId)
          : await attribution.forOrganization(organizationId ?? "");
        return c.json({ firstTouch }, 200);
      },
    );
}
