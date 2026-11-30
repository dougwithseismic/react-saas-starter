import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  cleanFilePath,
  siteFileInputSchema,
  siteFileListSchema,
  siteFileSchema,
  siteHeadersInputSchema,
  siteHeadersSchema,
} from "@repo/contracts";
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
import type { SiteSettingsStore, StoredSettings } from "./settings.js";
import type { SiteFiles } from "./site-files.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site settings"];
const at = z.object({
  path: z.string().min(1).max(320).transform(cleanFilePath),
});

/** Admin → Site settings → Headers and Files (PRD 80, part E). */
export function siteFilesRoutes(
  auth: Auth,
  settings: SiteSettingsStore,
  files: SiteFiles,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/site/headers", requireAdmin(auth));
  app.use("/admin/site/files", requireAdmin(auth));
  app.use("/admin/site/files/*", requireAdmin(auth));
  const headers = (saved: StoredSettings) => ({
    headers: saved.headers,
    updatedAt: saved.updatedAt?.toISOString() ?? null,
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/headers",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Response headers added to the site's pages and files, by address",
            content: json(siteHeadersSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(headers(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/headers",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteHeadersInputSchema) },
        },
        responses: {
          200: {
            description:
              "Replaces the header rules. Pages send them within ten seconds; a rule for a header the site already sends replaces it.",
            content: json(siteHeadersSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          headers(
            await settings.saveHeaders(
              c.get("session").user.id,
              c.req.valid("json").headers,
            ),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/files",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Files served at fixed addresses (/ads.txt, /.well-known/…), newest change first",
            content: json(siteFileListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ files: await files.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/files/one",
        tags,
        security: signedIn,
        request: { query: at },
        responses: {
          200: {
            description: "One file, with its contents",
            content: json(siteFileSchema),
          },
          404: errorResponse("There's no file at that address"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await files.get(c.req.valid("query").path), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/files",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteFileInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves a file, live at once. A new file needs a free address; to edit one, send its address as previousPath too, or another address to move it there.",
            content: json(siteFileSchema),
          },
          404: errorResponse("There's no file at previousPath"),
          409: errorResponse(
            "Another file is at that address, or the site has as many files as it can hold",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const saved = await files.save(c.get("session").user.id, {
          ...input,
          previousPath:
            input.previousPath === undefined
              ? undefined
              : cleanFilePath(input.previousPath),
        });
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/site/files",
        tags,
        security: signedIn,
        request: { query: at },
        responses: {
          204: { description: "The address answers 404 from now on" },
          404: errorResponse("There's no file at that address"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await files.remove(c.req.valid("query").path);
        return c.body(null, 204);
      },
    );
}
