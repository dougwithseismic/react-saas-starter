import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  deviceClass,
  isSitePath,
  videoDetailQuerySchema,
  videoDetailSchema,
  videoKeySchema,
  videoListSchema,
  videoMarkerInputSchema,
  videoMarkerPatchSchema,
  videoMarkerSchema,
  videoQuerySchema,
  videoTimelineSchema,
  videoViewIngestSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { cleanPath } from "../analytics/store.js";
import type { Auth } from "../auth/auth.js";
import { ensureVisitor } from "../experiments/visitor.js";
import { VideoMarkersFull, type Videos } from "./service.js";

const tags = ["Video analytics"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

// A playing video sends its state every 15 seconds, and on pause, end and
// leaving: a few videos on one page stay well inside this.
export const viewLimit = { limit: 60, windowMs: 60_000 };

const keyParam = z.object({ key: videoKeySchema });
const markerParam = z.object({ id: z.string().min(1).max(100) });

export function videoRoutes(
  auth: Auth,
  videos: Videos,
  env: Pick<Environment, "NODE_ENV">,
  limits = viewLimit,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/videos/views", rateLimit(limits));
  app.use("/admin/videos", requireAdmin(auth));
  app.use("/admin/videos/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/videos/views",
        tags,
        request: {
          body: { required: true, content: json(videoViewIngestSchema) },
        },
        responses: {
          204: {
            description:
              "One view's state so far, kept by the visitor cookie alone (PRD 132); a later copy only adds to it, and a view another visitor started is left alone. Bots, visitors the cookie banner hasn't cleared, signed-in admins, impersonations and the app's own screens are not stored; a read-only account counts as a signed-out visitor. Sets the exp_vid cookie when missing. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const path = cleanPath(input.path);
        if (!path || !isSitePath(path)) return c.body(null, 204);
        const session = await requestSession(c, auth);
        // Admins and impersonations aren't counted; a read-only account's
        // session was dropped (isVisitorWrite), so it counts as a visitor.
        if (session?.user.role === "admin" || session?.session.impersonatedBy)
          return c.body(null, 204);
        const { id, bot } = ensureVisitor(c, env.NODE_ENV === "production");
        if (bot || !id) return c.body(null, 204);
        await videos.recordView(
          { ...input, path },
          {
            visitorId: id,
            device: deviceClass(c.req.header("user-agent")),
          },
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/videos/{key}/timeline",
        tags,
        request: { params: keyParam },
        responses: {
          200: {
            description:
              "A video's public markers, for visitors' timelines (PRD 132). Cached for five minutes. Public.",
            content: json(videoTimelineSchema),
          },
          400: errorResponse("Not a video key"),
        },
      }),
      async (c) => {
        const { key } = c.req.valid("param");
        c.header("Cache-Control", "public, max-age=300");
        return c.json(await videos.timeline(key), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/videos",
        tags,
        security: signedIn,
        request: { query: videoQuerySchema },
        responses: {
          200: {
            description:
              "Every video viewed in the last 7, 30 or 90 UTC days (from the start of the first day), most viewed first, up to 200: views, viewers, mean seconds watched, mean share seen, mean depth, completion and skip rate",
            content: json(videoListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(await videos.list(days), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/videos/{key}",
        tags,
        security: signedIn,
        request: { params: keyParam, query: videoDetailQuerySchema },
        responses: {
          200: {
            description:
              "One video over the window: its summary, the share of views that watched each hundredth (retention), rewatches of each hundredth per view (replays), the share that skipped over each, milestones, where views stop most (a skip isn't a stop), the most-replayed stretch, its pages and every marker. A video with no views answers with zeros. With a path, the numbers and curves are that page's views only.",
            content: json(videoDetailSchema),
          },
          400: errorResponse("Not a video key"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { key } = c.req.valid("param");
        const query = c.req.valid("query");
        const days = analyticsWindowSchema.parse(query.days);
        return c.json(await videos.detail(key, days, query.path ?? null), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/videos/{key}/markers",
        tags,
        security: signedIn,
        request: {
          params: keyParam,
          body: { required: true, content: json(videoMarkerInputSchema) },
        },
        responses: {
          201: {
            description:
              "The marker, pinned to a point on the video's timeline; public ones show on visitors' timelines too",
            content: json(videoMarkerSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
          409: errorResponse("The video already has 50 markers"),
        },
      }),
      async (c) => {
        const { key } = c.req.valid("param");
        try {
          const marker = await videos.markers.create(
            key,
            c.req.valid("json"),
            c.get("session")?.user.id ?? null,
          );
          return c.json(marker, 201);
        } catch (error) {
          if (error instanceof VideoMarkersFull)
            throw new HTTPException(409, { message: error.message });
          throw error;
        }
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/videos/markers/{id}",
        tags,
        security: signedIn,
        request: {
          params: markerParam,
          body: { required: true, content: json(videoMarkerPatchSchema) },
        },
        responses: {
          200: {
            description: "The marker, changed",
            content: json(videoMarkerSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
          404: errorResponse("No such marker"),
        },
      }),
      async (c) => {
        const marker = await videos.markers.update(
          c.req.valid("param").id,
          c.req.valid("json"),
        );
        if (!marker)
          throw new HTTPException(404, { message: "No such marker" });
        return c.json(marker, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/videos/markers/{id}",
        tags,
        security: signedIn,
        request: { params: markerParam },
        responses: {
          204: { description: "The marker is gone" },
          ...adminErrors,
          404: errorResponse("No such marker"),
        },
      }),
      async (c) => {
        if (!(await videos.markers.remove(c.req.valid("param").id)))
          throw new HTTPException(404, { message: "No such marker" });
        return c.body(null, 204);
      },
    );
}
