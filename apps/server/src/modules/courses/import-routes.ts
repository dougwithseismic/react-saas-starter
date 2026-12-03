import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  courseImportCheckSchema,
  courseImportInputSchema,
  courseImportLimits,
  courseImportListSchema,
  courseImportSchema,
  courseImportTooLarge,
} from "@repo/contracts";
import { bodyLimit } from "hono/body-limit";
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
import type { CourseImports } from "./imports.js";

const tags = ["Courses"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const importParams = z.object({ importId: z.string().min(1).max(200) });

/**
 * The import POSTs carry a whole export file, so they're spared the app's
 * 1 MB limit and take their own: the file's limit, with room for the JSON
 * around it and its escaped quotes.
 */
const uploadPaths = ["/admin/course-imports", "/admin/course-imports/check"];
export const isCourseImportUpload = (method: string, path: string) =>
  method === "POST" && uploadPaths.some((upload) => path === `/api${upload}`);

const importBodies = bodyLimit({
  maxSize: courseImportLimits.bytes * 2,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: courseImportTooLarge,
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

/**
 * Course import from Kajabi and Teachable (PRD 99, part C2), for Admin →
 * Courses → Import: a dry run, the import itself, and its report.
 */
export function courseImportRoutes(auth: Auth, imports: CourseImports) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/course-imports", requireAdmin(auth));
  app.use("/admin/course-imports/*", requireAdmin(auth));
  app.on("POST", uploadPaths, importBodies);
  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/course-imports/check",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(courseImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "The dry run: what importing the file would create, with every row it can't use. Nothing is written.",
            content: json(courseImportCheckSchema),
          },
          400: errorResponse(
            "The file can't be read, or invitations can't be sent",
          ),
          404: errorResponse("No such course"),
          413: errorResponse(courseImportTooLarge),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await imports.check(c.req.valid("json"), privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/course-imports",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(courseImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "Imports the file. A course, and a small student file, are done when this answers; a larger one answers queued and carries on in the background (poll GET /api/admin/course-imports/{importId}). Running it again adds only what's missing.",
            content: json(courseImportSchema),
          },
          400: errorResponse(
            "The file can't be read, or invitations can't be sent",
          ),
          404: errorResponse("No such course"),
          413: errorResponse(courseImportTooLarge),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const done = await imports.apply(input, c.get("session").user.id);
        // Counts only: never a row's contents.
        c.set("auditDetails", {
          platform: input.platform,
          kind: input.kind,
          invite: input.invite,
          rows: done.total,
          ...Object.fromEntries(
            Object.entries(done.counts).filter(([, value]) => value > 0),
          ),
        });
        return c.json(done, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/course-imports",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "The latest imports, newest first",
            content: json(courseImportListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await imports.list(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/course-imports/{importId}",
        tags,
        security: signedIn,
        request: { params: importParams },
        responses: {
          200: {
            description:
              "An import's progress and its report: every row skipped or failed, by line, and why",
            content: json(courseImportSchema),
          },
          404: errorResponse("No such import"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await imports.get(c.req.valid("param").importId), 200),
    );
}
