import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageRedirectListSchema,
  siteSettingsInputSchema,
  siteSettingsSchema,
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
import type { Pages } from "../pages/service.js";
import type { SiteSettingsStore, StoredSettings } from "./settings.js";
import type { SiteInfo } from "./sources.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site settings"];

export function siteSettingsRoutes(
  auth: Auth,
  settings: SiteSettingsStore,
  site: Pick<SiteInfo, "defaults">,
  pages: Pick<Pages, "redirects" | "removeRedirect">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/site/*", requireAdmin(auth));
  const answer = async ({ updatedAt, ...saved }: StoredSettings) => ({
    ...saved,
    updatedAt: updatedAt?.toISOString() ?? null,
    defaults: await site.defaults(),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/settings",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's name, summary, default share image, extra robots lines and Search Console token, with the defaults empty fields fall back to",
            content: json(siteSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await answer(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/settings",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteSettingsInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the site settings; public pages show them at once",
            content: json(siteSettingsSchema),
          },
          400: errorResponse("A setting is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await answer(
            await settings.save(c.get("session").user.id, c.req.valid("json")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/redirects",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Old addresses of renamed pages, newest first, each answering 301 to the page's current address",
            content: json(pageRedirectListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await pages.redirects(), 200),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/site/redirects",
        tags,
        security: signedIn,
        request: { query: z.object({ from: z.string().min(1).max(300) }) },
        responses: {
          204: { description: "The old address no longer redirects" },
          404: errorResponse("No redirect from that address"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await pages.removeRedirect(c.req.valid("query").from);
        return c.body(null, 204);
      },
    );
}
