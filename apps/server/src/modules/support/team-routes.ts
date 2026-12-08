/*
 * Running support well's routes (PRD 143, part A): saved replies and who
 * gets new conversations under /api/admin/support (admins write, the
 * read-only demo reads, content editors are refused by requireAdmin), and
 * the customer's rating under /api/support. See team.ts for the rules.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  supportRatingInputSchema,
  supportRatingSchema,
  supportSavedRepliesSchema,
  supportSavedReplyInputSchema,
  supportSavedReplyPatchSchema,
  supportSavedReplySchema,
  supportTeamInputSchema,
  supportTeamSchema,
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
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import {
  adminOf,
  type CookieOptions,
  keyOf,
  spendFrom,
  whoOf,
} from "./routes.js";
import type { Support } from "./service.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];
const replyParams = z.object({ replyId: z.uuid() });

export function supportTeamRoutes(
  auth: Auth,
  support: Support,
  cookies: CookieOptions,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Only its own paths: supportRoutes guards the rest of /admin/support.
  const adminPaths = [
    "/admin/support/replies",
    "/admin/support/replies/*",
    "/admin/support/team",
  ];
  for (const path of ["/support/rating", ...adminPaths])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });
  for (const path of adminPaths) app.use(path, requireAdmin(auth));

  // A rating is one per conversation; this stops a script trying many.
  const ratings = fixedWindow({ limit: 10, windowMs: 60_000 });

  return (
    app
      // ---- The customer ----
      .openapi(
        createRoute({
          method: "post",
          path: "/support/rating",
          tags,
          request: {
            body: { required: true, content: json(supportRatingInputSchema) },
          },
          responses: {
            200: {
              description:
                "Their rating of a resolved conversation of theirs, kept once",
              content: json(supportRatingSchema),
            },
            404: errorResponse("No such conversation"),
            409: errorResponse("Not resolved yet, or rated already"),
            429: errorResponse("Too many at once"),
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          spendFrom(c, ratings, keyOf(c, who));
          return c.json(await support.rate(who, c.req.valid("json")), 200);
        },
      )

      // ---- Saved replies ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/replies",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description: "The team's saved replies, by title",
              content: json(supportSavedRepliesSchema),
            },
          },
        }),
        async (c) =>
          c.json({ replies: await support.savedReplies(privacyOf(c)) }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/support/replies",
          tags: adminTags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(supportSavedReplyInputSchema),
            },
          },
          responses: {
            201: {
              description: "Saved for the whole team",
              content: json(supportSavedReplySchema),
            },
            409: errorResponse("The team has as many as it may keep"),
          },
        }),
        async (c) =>
          c.json(
            await support.createSavedReply(
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/support/replies/{replyId}",
          tags: adminTags,
          security: signedIn,
          request: {
            params: replyParams,
            body: {
              required: true,
              content: json(supportSavedReplyPatchSchema),
            },
          },
          responses: {
            200: {
              description: "Its title or words, changed",
              content: json(supportSavedReplySchema),
            },
            404: errorResponse("No such saved reply"),
          },
        }),
        async (c) =>
          c.json(
            await support.updateSavedReply(
              c.req.valid("param").replyId,
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/support/replies/{replyId}",
          tags: adminTags,
          security: signedIn,
          request: { params: replyParams },
          responses: {
            204: { description: "Deleted for everyone" },
            404: errorResponse("No such saved reply"),
          },
        }),
        async (c) => {
          await support.deleteSavedReply(c.req.valid("param").replyId);
          return c.body(null, 204);
        },
      )

      // ---- Who gets new conversations ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/team",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description:
                "How new conversations are shared out, and who's available",
              content: json(supportTeamSchema),
            },
          },
        }),
        async (c) => c.json(await support.team(privacyOf(c)), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/support/team",
          tags: adminTags,
          security: signedIn,
          request: {
            body: { required: true, content: json(supportTeamInputSchema) },
          },
          responses: {
            200: {
              description: "Saved: only what was sent changes",
              content: json(supportTeamSchema),
            },
            400: errorResponse("Only admins take support conversations"),
          },
        }),
        async (c) =>
          c.json(
            await support.saveTeam(
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            200,
          ),
      )
  );
}
