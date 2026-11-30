import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  consentAskSchema,
  consentChoices,
  consentCookie,
  consentCookieDays,
} from "@repo/contracts";
import { deleteCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { publicLimit } from "../experiments/routes.js";
import { visitorCookie } from "../experiments/visitor.js";
import type { ConsentGate } from "./gate.js";

const tags = ["Site"];

/** The cookie banner's public side (PRD 80, part D). */
export function consentRoutes(gate: ConsentGate, secure: boolean) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/site/consent", rateLimit(publicLimit));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/site/consent",
        tags,
        responses: {
          200: {
            description:
              "The cookie banner's mode, and whether it asks this visitor: from the site's settings and, when it asks only where the law expects it, their country. Public.",
            content: json(consentAskSchema),
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await gate.ask(c), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/site/consent",
        tags,
        request: {
          body: {
            required: true,
            content: json(z.object({ choice: z.enum(consentChoices) })),
          },
        },
        responses: {
          204: {
            description: `Keeps the visitor's answer (yes, no, or seen for a notice) in the ${consentCookie} cookie for ${consentCookieDays} days. A no also drops the visitor id, so nothing earlier follows them. Public.`,
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const { choice } = c.req.valid("json");
        setCookie(c, consentCookie, choice, {
          // The browser reads it too, to hold back analytics and code.
          httpOnly: false,
          sameSite: "Lax",
          secure,
          path: "/",
          maxAge: consentCookieDays * 86_400,
        });
        if (choice === "no") deleteCookie(c, visitorCookie, { path: "/" });
        c.header("Cache-Control", "no-store");
        return c.body(null, 204);
      },
    );
}
