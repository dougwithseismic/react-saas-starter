import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  handbookListSchema,
  handbookPageSchema,
  handbookSearchQuerySchema,
  handbookSearchSchema,
  handbookSlugSchema,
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
import type { Handbook } from "./service.js";

const tags = ["Handbook"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

// The handbook describes the product's internals, so only admins read it
// here. Coding agents read the same files in `docs/handbook`.
export function handbookRoutes(auth: Auth, handbook: Handbook) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/handbook", requireAdmin(auth));
  app.use("/admin/handbook.md", requireAdmin(auth));
  app.use("/admin/handbook/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/handbook",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "The handbook's pages, in reading order",
            content: json(handbookListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ pages: await handbook.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/handbook.md",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Every handbook page as one Markdown document",
            content: { "text/markdown": { schema: z.string() } },
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("content-type", "text/markdown; charset=utf-8");
        c.header("cache-control", "no-store");
        return c.body(await handbook.markdown(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/handbook/search",
        tags,
        security: signedIn,
        request: { query: handbookSearchQuerySchema },
        responses: {
          200: {
            description:
              "Pages that mention the search, best first, with the first matching line",
            content: json(handbookSearchSchema),
          },
          400: errorResponse("The search is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json({ results: await handbook.search(c.req.valid("query").q) }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/handbook/{slug}",
        tags,
        security: signedIn,
        request: { params: z.object({ slug: handbookSlugSchema }) },
        responses: {
          200: {
            description: "One handbook page as Markdown, with its headings",
            content: json(handbookPageSchema),
          },
          400: errorResponse("Not a page slug"),
          404: errorResponse("No page with that slug"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const page = await handbook.page(c.req.valid("param").slug);
        if (!page)
          throw new HTTPException(404, { message: "No page with that slug" });
        return c.json(page, 200);
      },
    );
}
