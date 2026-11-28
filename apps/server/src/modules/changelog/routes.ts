import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { changelogSchema } from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import { json } from "../../lib/openapi.js";
import type { ChangelogService } from "./service.js";

// Public: the site's changelog page and its "New" marker read it signed out.
export function changelogRoutes(changelog: ChangelogService) {
  return new OpenAPIHono<AppEnv>().openapi(
    createRoute({
      method: "get",
      path: "/changelog",
      tags: ["Site"],
      responses: {
        200: {
          description:
            "What has shipped, newest day first, from CHANGELOG.md. Public.",
          content: json(changelogSchema),
        },
      },
    }),
    async (c) => {
      c.header("Cache-Control", "public, max-age=300");
      return c.json(await changelog.get(), 200);
    },
  );
}
