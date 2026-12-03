import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { socialProofSchema } from "@repo/contracts";
import type { AppEnv } from "../../lib/context.js";
import { json } from "../../lib/openapi.js";
import type { SocialProofService } from "./service.js";

// Public: the Social proof block (PRD 95, part B) reads it signed out.
export function socialProofRoutes(proof: SocialProofService) {
  return new OpenAPIHono<AppEnv>().openapi(
    createRoute({
      method: "get",
      path: "/site/proof",
      tags: ["Site"],
      responses: {
        200: {
          description:
            "Verified sign-ups and paying customers for the Social proof block, rounded down to two figures, or null below their floors (100 and 10). Demo sample data never counts. Public.",
          content: json(socialProofSchema),
        },
      },
    }),
    async (c) => {
      c.header("Cache-Control", "public, max-age=300");
      return c.json(await proof.get(), 200);
    },
  );
}
