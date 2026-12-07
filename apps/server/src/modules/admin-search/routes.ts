import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminSearchKinds,
  adminSearchQuerySchema,
  adminSearchResultSchema,
  contentEditorSearchKinds,
  isContentEditor,
} from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { requestScope } from "../community/routes.js";
import type { Community } from "../community/service.js";
import type { AdminSearch } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

export function adminSearchRoutes(
  auth: Auth,
  search: AdminSearch,
  community: Pick<Community, "scopeFor">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/search", requireAdmin(auth));
  return app.openapi(
    createRoute({
      method: "get",
      path: "/admin/search",
      tags: ["Admin"],
      security: signedIn,
      summary: "Find records across the admin",
      description:
        "What the command bar (⌘K) finds: pages, newsletter posts, products, courses, community posts, people, affiliates, orders, forms and experiments, up to five of each, grouped by kind. A read-only account's search on people matches the demo's rows only, as the lists do. A content editor's search finds pages only.",
      request: { query: adminSearchQuerySchema },
      responses: {
        200: {
          description: "Matching records, grouped by kind",
          content: json(adminSearchResultSchema),
        },
        400: errorResponse("The search is too short or too long"),
        ...adminErrors,
      },
    }),
    async (c) => {
      const { q } = c.req.valid("query");
      const kinds = isContentEditor(c.get("session").user.role)
        ? contentEditorSearchKinds
        : adminSearchKinds;
      const result = await search.search(
        q,
        {
          privacy: privacyOf(c),
          communityScope: () => requestScope(c, auth, community),
        },
        kinds,
      );
      return c.json(result, 200);
    },
  );
}
