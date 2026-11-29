import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  docPageSchema,
  docPath,
  docsCopy,
  docsIndexSchema,
  docsPath,
  docsSearchQuerySchema,
  docsSearchSchema,
  handbookSlugSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import type { SeoSource } from "../seo/files.js";
import type { PublicDocs } from "./service.js";

const tags = ["Docs"];
// The files change only with a deploy.
const cached = (c: Context) => c.header("Cache-Control", "public, max-age=300");

/** The public docs (PRD 40): no sign-in, the same for everyone. */
export function publicDocsRoutes(docs: PublicDocs) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/docs",
        tags,
        responses: {
          200: {
            description: "Every public doc, by section, in reading order",
            content: json(docsIndexSchema),
          },
        },
      }),
      async (c) => {
        cached(c);
        return c.json(await docs.index(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/docs/search",
        tags,
        request: { query: docsSearchQuerySchema },
        responses: {
          200: {
            description:
              "Docs that mention the search, best first, with the first matching line",
            content: json(docsSearchSchema),
          },
          400: errorResponse("The search is not valid"),
        },
      }),
      async (c) => {
        cached(c);
        return c.json(
          { results: await docs.search(c.req.valid("query").q) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/docs/{slug}",
        tags,
        request: { params: z.object({ slug: handbookSlugSchema }) },
        responses: {
          200: {
            description:
              "A doc as Markdown, with the sidebar and the docs either side",
            content: json(docPageSchema),
          },
          400: errorResponse("Not a doc slug"),
          404: errorResponse("No doc with that slug"),
        },
      }),
      async (c) => {
        const page = await docs.page(c.req.valid("param").slug);
        if (!page)
          throw new HTTPException(404, { message: "No doc with that slug" });
        cached(c);
        return c.json(page, 200);
      },
    );
}

/** The docs index and every doc, for the sitemap and llms files. */
export function docsSource(docs: PublicDocs): SeoSource {
  return {
    name: "docs",
    async entries() {
      const list = await docs.all();
      if (!list.length) return [];
      const latest = list.reduce(
        (max, doc) => (doc.updatedAt > max ? doc.updatedAt : max),
        list[0]?.updatedAt ?? "",
      );
      return [
        {
          path: docsPath,
          title: docsCopy.title,
          description: docsCopy.lead,
          lastmod: latest,
          text: list.map((doc) => `${doc.title}: ${doc.summary}`).join("\n"),
        },
        ...list.map((doc) => ({
          path: docPath(doc.slug),
          title: doc.title,
          description: doc.summary,
          lastmod: doc.updatedAt,
          text: doc.markdown,
        })),
      ];
    },
  };
}
