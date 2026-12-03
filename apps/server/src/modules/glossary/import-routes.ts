import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  glossaryImportInputSchema,
  glossaryImportLimits,
  glossaryImportResultSchema,
  glossaryImportTooLarge,
} from "@repo/contracts";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { GlossaryImports } from "./imports.js";

const tags = ["Glossary"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/**
 * The import POSTs carry a whole file, so they're spared the app's 1 MB
 * limit and take their own: the file's limit, with room for the JSON
 * around it and its escaped quotes. A file under that but over the limit
 * itself is refused with a 413 too, by the parser.
 */
const uploadPaths = [
  "/admin/glossary/import",
  "/admin/glossary/import/preview",
];
export const isGlossaryImportUpload = (method: string, path: string) =>
  method === "POST" && uploadPaths.some((upload) => path === `/api${upload}`);

const importBodies = bodyLimit({
  maxSize: glossaryImportLimits.bytes * 2,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: glossaryImportTooLarge,
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

const fileErrors = {
  400: errorResponse(
    "The file can't be read: no Name (or Title) column, no rows, or more than 2,000 terms",
  ),
  413: errorResponse(glossaryImportTooLarge),
};

/**
 * Glossary import and export (PRD 96, part B), for Admin → Glossary →
 * Import: a preview, the import itself, and every term as CSV. Mounted
 * before the glossary's own routes, so /export.csv isn't read as a term id.
 */
export function glossaryImportRoutes(auth: Auth, imports: GlossaryImports) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/glossary/import", requireAdmin(auth));
  app.use("/admin/glossary/import/*", requireAdmin(auth));
  app.use("/admin/glossary/export.csv", requireAdmin(auth));
  app.on("POST", uploadPaths, importBodies);
  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/glossary/import/preview",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(glossaryImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "What importing the file would do, row by row: add, update, unchanged or skip, with each skip's reason. Nothing is written.",
            content: json(glossaryImportResultSchema),
          },
          ...fileErrors,
          ...adminErrors,
        },
      }),
      async (c) => c.json(await imports.preview(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/glossary/import",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(glossaryImportInputSchema) },
        },
        responses: {
          200: {
            description:
              "Imports the file in one transaction. New terms are drafts unless `publish` is on and they have a short definition; an updated term keeps its address and status. Running the same file again changes nothing.",
            content: json(glossaryImportResultSchema),
          },
          ...fileErrors,
          409: errorResponse(
            "Another term took one of the file's names or addresses meanwhile: nothing was written",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const done = await imports.apply(c.get("session").user.id, input);
        // Counts only: never a row's contents.
        c.set("auditDetails", {
          source: input.source,
          publish: input.publish,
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
        path: "/admin/glossary/export.csv",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every term A–Z as CSV (Name, Slug, Aliases, Short definition, Body as Markdown, Topics, Status), the columns the CSV import reads. Values a spreadsheet would run as formulas start with '.",
            content: { "text/csv": { schema: z.string() } },
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const body = await imports.csv();
        const day = new Date().toISOString().slice(0, 10);
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          `attachment; filename="glossary-${day}.csv"`,
        );
        c.header("cache-control", "no-store");
        return c.body(body, 200);
      },
    );
}
