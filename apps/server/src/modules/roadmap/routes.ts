import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  roadmapAdminBoardSchema,
  roadmapAdminCreateInputSchema,
  roadmapAdminItemSchema,
  roadmapAdminUpdateInputSchema,
  roadmapAdminUpdateResultSchema,
  roadmapCommentInputSchema,
  roadmapCommentSchema,
  roadmapItemDetailSchema,
  roadmapItemIdSchema,
  roadmapItemSchema,
  roadmapPublicListSchema,
  roadmapPublicQuerySchema,
  roadmapSubmitInputSchema,
  roadmapVoteResultSchema,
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
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { RoadmapService } from "./service.js";

const itemParams = z.object({ id: roadmapItemIdSchema });

const authErrors = {
  401: errorResponse("Sign in to continue"),
};

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/** Public roadmap & MRR-weighted feature voting routes (PRD 167). */
export function roadmapRoutes(auth: Auth, roadmap: RoadmapService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });

  app.use("/roadmap", async (c, next) => {
    if (c.req.method === "POST") return authenticated(auth)(c, next);
    return next();
  });
  app.use("/roadmap/:id/vote", authenticated(auth));
  app.use("/roadmap/:id/comments", authenticated(auth));
  app.use("/admin/roadmap", requireAdmin(auth));
  app.use("/admin/roadmap/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/roadmap",
        tags: ["Site"],
        request: { query: roadmapPublicQuerySchema },
        responses: {
          200: {
            description:
              "Public roadmap items (excluding private and declined items), with vote counts and votedByMe for signed-in users.",
            content: json(roadmapPublicListSchema),
          },
          400: errorResponse("The filter is not valid"),
        },
      }),
      async (c) => {
        const session = await requestSession(c, auth);
        return c.json(
          await roadmap.listPublic(
            c.req.valid("query"),
            session?.user.id ?? null,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/roadmap/{id}",
        tags: ["Site"],
        request: { params: itemParams },
        responses: {
          200: {
            description: "A roadmap item and its comments.",
            content: json(roadmapItemDetailSchema),
          },
          404: errorResponse("Roadmap item not found"),
        },
      }),
      async (c) => {
        const session = await requestSession(c, auth);
        return c.json(
          await roadmap.getPublic(c.req.valid("param").id, {
            userId: session?.user.id ?? null,
            isAdmin: session?.user.role === "admin",
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/roadmap",
        tags: ["Site"],
        security: signedIn,
        request: {
          body: { required: true, content: json(roadmapSubmitInputSchema) },
        },
        responses: {
          201: {
            description:
              "Submits a new feature request under review and adds the submitter's vote.",
            content: json(roadmapItemSchema),
          },
          400: errorResponse("The request isn't valid"),
          ...authErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        const created = await roadmap.submit(c.req.valid("json"), {
          userId: session.user.id,
          userName: session.user.name,
          activeOrganizationId: session.session.activeOrganizationId,
        });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/roadmap/{id}/vote",
        tags: ["Site"],
        security: signedIn,
        request: { params: itemParams },
        responses: {
          200: {
            description:
              "Toggles the current user's vote atomically and returns the updated vote count.",
            content: json(roadmapVoteResultSchema),
          },
          404: errorResponse("Roadmap item not found"),
          ...authErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        return c.json(
          await roadmap.toggleVote(c.req.valid("param").id, {
            userId: session.user.id,
            activeOrganizationId: session.session.activeOrganizationId,
            isAdmin: session.user.role === "admin",
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/roadmap/{id}/comments",
        tags: ["Site"],
        security: signedIn,
        request: {
          params: itemParams,
          body: { required: true, content: json(roadmapCommentInputSchema) },
        },
        responses: {
          201: {
            description:
              "Posts a comment on a roadmap item (marked official for admins).",
            content: json(roadmapCommentSchema),
          },
          400: errorResponse("The comment isn't valid"),
          404: errorResponse("Roadmap item not found"),
          ...authErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        const comment = await roadmap.addComment(
          c.req.valid("param").id,
          c.req.valid("json"),
          {
            userId: session.user.id,
            userName: session.user.name,
            isAdmin: session.user.role === "admin",
          },
        );
        return c.json(comment, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/roadmap",
        tags: ["Admin"],
        security: signedIn,
        responses: {
          200: {
            description:
              "All roadmap items (including declined and private) with automatic MRR weighting from paying voting organisations.",
            content: json(roadmapAdminBoardSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await roadmap.listAdmin(c.get("session").user.id, privacyOf(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/roadmap",
        tags: ["Admin"],
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(roadmapAdminCreateInputSchema),
          },
        },
        responses: {
          201: {
            description: "Creates an official roadmap item in any status.",
            content: json(roadmapAdminItemSchema),
          },
          400: errorResponse("The roadmap item isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        const created = await roadmap.adminCreate(c.req.valid("json"), {
          userId: session.user.id,
          userName: session.user.name,
        });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/roadmap/{id}",
        tags: ["Admin"],
        security: signedIn,
        request: {
          params: itemParams,
          body: {
            required: true,
            content: json(roadmapAdminUpdateInputSchema),
          },
        },
        responses: {
          200: {
            description:
              "Updates a roadmap item; sets shippedAt when shipped and best-effort notifies verified voters on status changes.",
            content: json(roadmapAdminUpdateResultSchema),
          },
          400: errorResponse("The update isn't valid"),
          404: errorResponse("Roadmap item not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await roadmap.adminUpdate(
            c.req.valid("param").id,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/roadmap/{id}",
        tags: ["Admin"],
        security: signedIn,
        request: { params: itemParams },
        responses: {
          204: { description: "Deletes a roadmap item." },
          404: errorResponse("Roadmap item not found"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await roadmap.adminDelete(c.req.valid("param").id);
        return c.body(null, 204);
      },
    );
}
