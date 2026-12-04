/*
 * Belonging's routes (PRD 102, part C): the member directory and the levels
 * page for members; Admin → Community → Levels for admins (levels, points
 * and corrections) and the reaction-ring flags in moderation. Admin writes
 * are recorded by the audit middleware (audit/actions.ts); a read-only
 * account reads people masked and can't write (middleware/read-only.ts).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminMemberPointsSchema,
  adminPointsSearchSchema,
  communityDirectoryQuerySchema,
  communityDirectorySchema,
  communityLevelsSchema,
  communityLevelsViewSchema,
  leaderboardWindowSchema,
  okSchema,
  pointAdjustmentInputSchema,
  pointFlagDismissSchema,
  pointFlagsSchema,
} from "@repo/contracts";
import type { Context } from "hono";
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
import type { CommunityBelonging } from "./belong.js";
import { requestScope } from "./routes.js";
import type { Community } from "./service.js";

const tags = ["Community"];
const userParams = z.object({ userId: z.string().min(1).max(100) });
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Banned from the community"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

export function communityBelongRoutes(
  auth: Auth,
  community: Pick<Community, "scopeFor">,
  belonging: CommunityBelonging,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of [
    "/admin/community/levels",
    "/admin/community/points",
    "/admin/community/points/*",
    "/admin/community/point-flags",
    "/admin/community/point-flags/*",
  ])
    app.use(path, requireAdmin(auth));

  const scopeOf = (c: Context<AppEnv>) => requestScope(c, auth, community);
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/community/directory",
        tags,
        security: signedIn,
        request: { query: communityDirectoryQuerySchema },
        responses: {
          200: {
            description:
              "Members whose profile shows to members, most points first, 24 a page: search (name, handle, bio), location, a level and up, and when they joined. Each card has their newest posts in spaces this member can read.",
            content: json(communityDirectorySchema),
          },
          ...memberErrors,
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        return c.json(
          await belonging.directory(scope, c.req.valid("query"), privacyOf(c)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/community/levels",
        tags,
        security: signedIn,
        request: {
          query: z.object({ window: leaderboardWindowSchema.default("month") }),
        },
        responses: {
          200: {
            description:
              "The nine levels with what each unlocks, what earns points, this member's points and level, and the leaderboard for 7 days, 30 days or all time (null when the owner turned it off).",
            content: json(communityLevelsViewSchema),
          },
          ...memberErrors,
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        return c.json(
          await belonging.levels(
            scope,
            c.req.valid("query").window,
            privacyOf(c),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/levels",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The levels' names and thresholds, what earns points, the daily reaction cap and whether the leaderboard shows.",
            content: json(communityLevelsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await belonging.adminLevels(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/community/levels",
        tags,
        security: signedIn,
        request: {
          body: { content: json(communityLevelsSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Saves the levels. Points are counted from what happened, so new values apply to everything already earned.",
            content: json(communityLevelsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await belonging.saveLevels(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/points",
        tags,
        security: signedIn,
        request: { query: z.object({ q: z.string().max(200).default("") }) },
        responses: {
          200: {
            description:
              "Members by name or email with their points and level (20 at most); without a search, the 20 with the most points.",
            content: json(adminPointsSearchSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await belonging.searchPoints(c.req.valid("query").q, privacyOf(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/points/{userId}",
        tags,
        security: signedIn,
        request: { params: userParams },
        responses: {
          200: {
            description:
              "One member's points by kind, their level and the last 50 corrections.",
            content: json(adminMemberPointsSchema),
          },
          ...adminErrors,
          404: errorResponse("That member isn't here any more"),
        },
      }),
      async (c) =>
        c.json(
          await belonging.memberPoints(
            c.req.valid("param").userId,
            privacyOf(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/community/points/{userId}",
        tags,
        security: signedIn,
        request: {
          params: userParams,
          body: { content: json(pointAdjustmentInputSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Adds or takes away points with a reason, kept beside what they earned and recorded in the audit log.",
            content: json(adminMemberPointsSchema),
          },
          ...adminErrors,
          404: errorResponse("That member isn't here any more"),
        },
      }),
      async (c) =>
        c.json(
          await belonging.adjust(
            actor(c),
            c.req.valid("param").userId,
            c.req.valid("json"),
            privacyOf(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/point-flags",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Pairs of members who reacted to each other's posts 10 or more times each way in the last 7 days: a possible reaction ring, for the moderation page.",
            content: json(pointFlagsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await belonging.flags(privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/community/point-flags/dismiss",
        tags,
        security: signedIn,
        request: {
          body: { content: json(pointFlagDismissSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Marks a flagged pair as looked at: it stays off the list for 7 days.",
            content: json(okSchema),
          },
          ...adminErrors,
          404: errorResponse("Those members aren't here any more"),
        },
      }),
      async (c) => {
        await belonging.dismissFlag(actor(c), c.req.valid("json"));
        return c.json({ ok: true as const }, 200);
      },
    );
}
