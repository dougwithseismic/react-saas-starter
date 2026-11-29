import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  importRedirectSchema,
  type MediaManifest,
  pageCreateSchema,
  pageListSchema,
  pageMovedSchema,
  pageSchema,
  pageSlugSchema,
  pageUpdateSchema,
  type SitePage,
  sitePageSchema,
  slugFromPath,
  splitLanguage,
  templateInstallSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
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
import type { SiteInfo } from "../seo/sources.js";
import type { Pages } from "./service.js";

const pageParams = z.object({ pageId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

export function pageRoutes(
  auth: Auth,
  pages: Pages,
  site?: Pick<SiteInfo, "publicSite">,
  redirects?: (path: string) => Promise<string | null>,
  {
    onTemplateInstall,
    media,
  }: {
    // Other content the template ships (the answers library) installs too.
    onTemplateInstall?: (actorId: string) => Promise<unknown>;
    // The library assets a page shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages", requireAdmin(auth));
  app.use("/admin/pages/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/pages",
          tags,
          request: {
            query: z.object({ path: z.string().max(300).default("/") }),
          },
          responses: {
            200: {
              description:
                "The published page at a public address, with the site's header and footer. Public.",
              content: json(sitePageSchema),
            },
            404: errorResponse("No published page at that address"),
          },
        }),
        async (c) => {
          // `/fr/pricing` is the French pricing page (PRD 54).
          const address = splitLanguage(
            c.req.valid("query").path,
            (await pages.languages()).languages,
          );
          const slug = pageSlugSchema.safeParse(slugFromPath(address.path));
          if (!slug.success)
            throw new HTTPException(404, {
              message: "That page doesn't exist",
            });
          const [page, info] = await Promise.all([
            pages.site(slug.data, { language: address.language }),
            site?.publicSite(),
          ]);
          const assets = media ? await media(page) : {};
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            {
              ...page,
              ...(info ? { site: info } : {}),
              ...(Object.keys(assets).length ? { media: assets } : {}),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/pages/moved",
          tags,
          request: {
            query: z.object({ path: z.string().max(300) }),
          },
          responses: {
            200: {
              description:
                "Where a renamed published page's old address now goes, or null, so the app can follow it like the server's 301. Public.",
              content: json(pageMovedSchema),
            },
          },
        }),
        async (c) => {
          const path = c.req.valid("query").path.replace(/\/+$/, "") || "/";
          c.header("Cache-Control", "public, max-age=60");
          return c.json({ to: (await redirects?.(path)) ?? null }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/template",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the site template's pages, published, skipping addresses already in use",
              content: json(templateInstallSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const installed = await pages.installTemplate(actor(c));
          // Both skip addresses in use, so after a failure here a retry is safe.
          await onTemplateInstall?.(actor(c));
          return c.json(installed, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description: "Every page, most recently edited first",
              content: json(pageListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ pages: await pages.list() }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(pageCreateSchema) },
          },
          responses: {
            201: {
              description: "A new draft page with a starter section",
              content: json(pageSchema),
            },
            400: errorResponse("The title or address is not valid"),
            409: errorResponse("Another page uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await pages.create(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description: "A page with its draft",
              content: json(pageSchema),
            },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) => c.json(await pages.get(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: {
            params: pageParams,
            body: { required: true, content: json(pageUpdateSchema) },
          },
          responses: {
            200: {
              description: "The page with its saved draft",
              content: json(pageSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such page"),
            409: errorResponse(
              "Another page uses that address, or the draft changed since baseUpdatedAt (CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.update(
              actor(c),
              c.req.valid("param").pageId,
              c.req.valid("json"),
              // A person's edit: "Drafted by an agent" no longer applies.
              { byPerson: true },
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/publish",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description: "Visitors now see the draft as it is",
              content: json(pageSchema),
            },
            404: errorResponse("No such page"),
            409: errorResponse(
              "A case study on the page isn't approved by its client yet",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.publish(actor(c), c.req.valid("param").pageId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/unpublish",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description: "The page is a draft again and visitors get a 404",
              content: json(pageSchema),
            },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.unpublish(actor(c), c.req.valid("param").pageId),
            200,
          ),
      )
      // Imported pages (PRD 66): the old site's address answers 301 here.
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/import-redirect",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description:
                "The address the page was imported from now redirects to it, once the page is published",
              content: json(importRedirectSchema),
            },
            400: errorResponse("The page wasn't imported"),
            404: errorResponse("No such page"),
            409: errorResponse(
              "The old address is the page's own, another page's or one the app uses",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await pages.redirectImport(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            204: { description: "The page is gone" },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await pages.remove(c.req.valid("param").pageId);
          return c.body(null, 204);
        },
      )
  );
}
