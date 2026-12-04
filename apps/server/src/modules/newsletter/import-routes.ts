import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  newsletterImportCheckSchema,
  newsletterImportDoneSchema,
  newsletterImportInputSchema,
  newsletterImportLimits,
  newsletterImportListSchema,
  newsletterImportTooLarge,
} from "@repo/contracts";
import { bodyLimit } from "hono/body-limit";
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
import type { NewsletterImports } from "./imports.js";

const tags = ["Newsletter"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/**
 * The import POSTs carry a whole export, so they're spared the app's 1 MB
 * limit and take their own: the files' limit, with room for the JSON
 * around them and their escaped quotes.
 */
const uploadPaths = [
  "/admin/newsletter/imports",
  "/admin/newsletter/imports/check",
];
export const isNewsletterImportUpload = (method: string, path: string) =>
  method === "POST" && uploadPaths.some((upload) => path === `/api${upload}`);

const importBodies = bodyLimit({
  maxSize: newsletterImportLimits.bytes * 2,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: newsletterImportTooLarge,
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

const fileErrors = {
  400: errorResponse(
    "The files aren't the platform's export, or subscribers were sent without the admin's word that they subscribed there",
  ),
  413: errorResponse(newsletterImportTooLarge),
};

/**
 * Newsletter import from Substack, beehiiv, Ghost and Kit (PRD 100, part
 * C1), for Admin → Newsletter → Import: a dry run, the import itself, and
 * the earlier imports.
 */
export function newsletterImportRoutes(auth: Auth, imports: NewsletterImports) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/newsletter/imports", requireAdmin(auth));
  app.use("/admin/newsletter/imports/*", requireAdmin(auth));
  app.on("POST", uploadPaths, importBodies);
  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/newsletter/imports/check",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(newsletterImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "The dry run: what importing the export would add, with every row it can't use. Nothing is written.",
            content: json(newsletterImportCheckSchema),
          },
          ...fileErrors,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await imports.check(c.req.valid("json"), privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/newsletter/imports",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(newsletterImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "Imports the export. Posts arrive published (web only, with their own dates) or as drafts; subscribers join the list without an email. Running it again adds only what's missing.",
            content: json(newsletterImportDoneSchema),
          },
          ...fileErrors,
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
          rows: done.rows,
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
        path: "/admin/newsletter/imports",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "The latest imports, newest first",
            content: json(newsletterImportListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await imports.list(), 200),
    );
}
