import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageCreateSchema,
  pageListSchema,
  pageSchema,
  pageSlugSchema,
  pageUpdateSchema,
  publicPageSchema,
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
import type { Pages } from "./service.js";

const pageParams = z.object({ pageId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

export function pageRoutes(auth: Auth, pages: Pages) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages", requireAdmin(auth));
  app.use("/admin/pages/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/pages/{slug}",
        tags,
        request: { params: z.object({ slug: pageSlugSchema }) },
        responses: {
          200: {
            description: "The published version of a page. Public.",
            content: json(publicPageSchema),
          },
          404: errorResponse("No published page at that address"),
        },
      }),
      async (c) => {
        const page = await pages.published(c.req.valid("param").slug);
        c.header("Cache-Control", "public, max-age=60");
        return c.json(page, 200);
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
        request: { body: { required: true, content: json(pageCreateSchema) } },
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
          409: errorResponse("Another page uses that address"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await pages.update(
            actor(c),
            c.req.valid("param").pageId,
            c.req.valid("json"),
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
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await pages.publish(actor(c), c.req.valid("param").pageId), 200),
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
    );
}
