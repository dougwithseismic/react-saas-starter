import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageVersionListSchema,
  pageVersionRestoreSchema,
  pageVersionSchema,
  restoredPageSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { PageVersions } from "./versions.js";

const versionParams = z.object({
  pageId: z.string().min(1).max(200),
  versionId: z.string().min(1).max(200),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/** Every publish of a page, to compare and restore (PRD 81, part A). */
export function pageVersionRoutes(auth: Auth, versions: PageVersions) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages/*", requireAdmin(auth));
  // Who published each version, masked for a read-only account (PRD 114).
  for (const path of [
    "/admin/pages/:pageId/versions",
    "/admin/pages/:pageId/versions/:versionId",
  ])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/versions",
        tags,
        security: signedIn,
        request: { params: versionParams.pick({ pageId: true }) },
        responses: {
          200: {
            description:
              "The page's versions, newest first, each with what changed since the one before. Content is left out; read one version for it.",
            content: json(pageVersionListSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await versions.list(c.req.valid("param").pageId), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/versions/{versionId}",
        tags,
        security: signedIn,
        request: { params: versionParams },
        responses: {
          200: {
            description:
              "One version with the content and settings visitors saw. `replacedSince` is how many of its library files were replaced everywhere after it was published: restoring it keeps what replaced them",
            content: json(pageVersionSchema),
          },
          404: errorResponse("No such page or version"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, versionId } = c.req.valid("param");
        return c.json(await versions.get(pageId, versionId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/versions/{versionId}/restore",
        tags,
        security: signedIn,
        request: {
          params: versionParams,
          body: { required: false, content: json(pageVersionRestoreSchema) },
        },
        responses: {
          200: {
            description:
              "The page with the version's content and settings in its draft. Its address stays; visitors see it once it's published. `media` says what became of the library files the version names: those replaced everywhere since (the draft has the file their uses went to), those brought back from the bin, and the addresses of any deleted since.",
            content: json(restoredPageSchema),
          },
          404: errorResponse("No such page or version"),
          409: errorResponse(
            "The draft changed since baseUpdatedAt (CONFLICT), or the version no longer passes the page's checks",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, versionId } = c.req.valid("param");
        const restored = await versions.restore(
          actor(c),
          pageId,
          versionId,
          c.req.valid("json") ?? {},
        );
        // What became of the version's files, when anything did.
        const { media } = restored;
        if (
          media &&
          media.replaced.length + media.unbinned.length + media.missing.length
        )
          c.set("auditDetails", {
            mediaReplaced: media.replaced.length,
            mediaUnbinned: media.unbinned.map((file) => file.id).slice(0, 100),
            mediaMissing: media.missing.length,
          });
        return c.json(restored, 200);
      },
    );
}
