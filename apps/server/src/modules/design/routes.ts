import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  designDraftSchema,
  designManifestSchema,
  designPagesResponseSchema,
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
import type { Design } from "./service.js";

const tags = ["Design"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

// Admin → Design (PRD 107). Admins read it, and the read-only demo account
// (role viewer) can look; everyone else is refused by requireAdmin. The
// manifest names files and lines, never their contents.
export function designRoutes(auth: Auth, design: Design) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/design/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/manifest",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every app route, site block and UI kit component, with its file, line and props",
            content: json(designManifestSchema),
          },
          ...adminErrors,
          503: errorResponse("The design manifest hasn't been built"),
        },
      }),
      async (c) => {
        const manifest = await design.manifest();
        if (!manifest)
          throw new HTTPException(503, {
            message:
              "The design manifest hasn't been built. Run pnpm design:manifest.",
          });
        c.header("cache-control", "no-store");
        return c.json(manifest, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/pages",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's pages with their state and the blocks each one uses",
            content: json(designPagesResponseSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ pages: await design.pages() }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/pages/{pageId}/draft",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "A page's draft between the header's and footer's drafts, with the library images they show, for the live previews and the page map. Never cached.",
            content: json(designDraftSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const draft = await design.draft(c.req.valid("param").pageId);
        c.header("cache-control", "private, no-store");
        return c.json(draft, 200);
      },
    );
}
