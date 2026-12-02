import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  comparePageSideDataSchema,
  comparePageSideSchema,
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
import type { Compare } from "./service.js";

const tags = ["Compare"];

// Compare (PRD 110, part A) follows what's compared: a page's draft and its
// versions are for those who can open the page editor. requireAdmin lets
// admins read, and the read-only demo account (role viewer) look; everyone
// else is refused, signed out with 401 and a member with 403.
export function compareRoutes(auth: Auth, compare: Compare) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/compare/*", requireAdmin(auth));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/admin/compare/pages/{pageId}/{side}",
      tags,
      security: signedIn,
      request: {
        params: z.object({
          pageId: z.string().min(1).max(200),
          side: comparePageSideSchema,
        }),
      },
      responses: {
        200: {
          description:
            "One side of a page for the compare view: its draft, its live copy or a saved version (`v.<id>`), between the header and footer it shows with, in the site styles it shows with. Never cached.",
          content: json(comparePageSideDataSchema),
        },
        404: errorResponse(
          "No such page or version, or the page isn't published",
        ),
        401: errorResponse("Sign in to continue"),
        403: errorResponse("Only admins can open the admin panel"),
      },
    }),
    async (c) => {
      const { pageId, side } = c.req.valid("param");
      const data = await compare.pageSide(pageId, side);
      c.header("cache-control", "private, no-store");
      return c.json(data, 200);
    },
  );
}
