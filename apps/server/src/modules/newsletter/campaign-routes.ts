/*
 * Admin → Emails → Campaigns (PRD 145, part C): the list, a new campaign
 * (from a template's words when one is picked) and its reach. Everything
 * else (saving, the pre-send check, a test, sending now or at a time, and
 * the results) is the newsletter post routes, since a campaign is a post.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminPostSchema,
  campaignCreateSchema,
  campaignListSchema,
  campaignReachSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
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
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Campaigns } from "./campaigns.js";

const tags = ["Newsletter"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const campaignParams = z.object({ campaignId: z.string().min(1).max(200) });

/**
 * Each reach reads the whole list twice, and the demo login can ask too:
 * so many a minute for each person (the editor asks as a pick settles).
 */
export const reachLimit = { limit: 20, windowMs: 60_000 };

export function campaignRoutes(auth: Auth, campaigns: Campaigns) {
  const reaches = fixedWindow(reachLimit);
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/newsletter/campaigns", requireAdmin(auth));
  app.use("/admin/newsletter/campaigns/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/newsletter/campaigns",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Campaigns, last edited first, with the segment each goes to, its send, opens, clickers and unsubscribes",
            content: json(campaignListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await campaigns.list(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/newsletter/campaigns",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(campaignCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A new draft campaign: email only, to the segment given (or one picked later), starting from a template's subject, preview line and words when given. Edit, test, send and schedule it with the post routes.",
            content: json(adminPostSchema),
          },
          400: errorResponse("That segment doesn't exist any more"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const created = await campaigns.create(c.get("session").user.id, input);
        c.set("auditDetails", { title: created.title });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/newsletter/campaigns/{campaignId}/reach",
        tags,
        security: signedIn,
        request: {
          params: campaignParams,
          query: z.object({
            /** The segment being picked, before it's saved. */
            segmentId: z.string().min(1).max(200).optional(),
          }),
        },
        responses: {
          200: {
            description:
              "Who it goes to now: how many (exactly the send's recipients, the confirmed newsletter subscribers in its segment), the first few by address, and how many in the segment it leaves out and why (no agreement to marketing email, unconfirmed, unsubscribed, suppressed)",
            content: json(campaignReachSchema),
          },
          404: errorResponse("No such campaign"),
          429: errorResponse("Counted too often in a minute"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const taken = reaches.take(c.get("session").user.id);
        if (!taken.ok) {
          c.header("Retry-After", String(taken.retryAfter));
          throw new HTTPException(429, {
            message: "That's counted a lot in a minute. Try again shortly.",
          });
        }
        return c.json(
          await campaigns.reach(
            c.req.valid("param").campaignId,
            c.req.valid("query").segmentId,
            privacyOf(c),
          ),
          200,
        );
      },
    );
}
