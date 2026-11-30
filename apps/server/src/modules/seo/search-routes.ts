import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  siteSearchQuerySchema,
  siteSearchResultsSchema,
} from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { publicLimit } from "../experiments/routes.js";
import type { SiteSearch } from "./search.js";

/** The site's own search (PRD 80, part F), for the Search block and ⌘K. */
export function siteSearchRoutes(search: SiteSearch) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/site/search", rateLimit(publicLimit));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/site/search",
      tags: ["Site"],
      request: { query: siteSearchQuerySchema },
      responses: {
        200: {
          description:
            "The site's published pages, answers, guides and tools that match every word of `q`, best first, in the language given (the site's default otherwise), with the matching words marked. Password-protected pages and pages left out of site search are never found. Public.",
          content: json(siteSearchResultsSchema),
        },
        429: errorResponse("Too many requests from this address"),
      },
    }),
    async (c) => {
      const { q, language, limit } = c.req.valid("query");
      // Not kept anywhere: a page that just went behind a password or out of
      // search must drop out at once. The server's index makes this cheap.
      c.header("Cache-Control", "no-store");
      return c.json(
        { query: q, results: await search.search(q, { language, limit }) },
        200,
      );
    },
  );
}
