/*
 * Admin → Emails as one list (PRD 146, part B): every email the product
 * sends with who it goes to, whether it's on and when it last went, and
 * each drawn as it sends. Both only read, so the demo login sees them too,
 * with nobody's details in them.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { emailListSchema, emailRenderedSchema } from "@repo/contracts";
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
import type { EmailListService } from "./list.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Email"];
const idParams = z.object({ id: z.string().min(1).max(300) });

export function emailListRoutes(auth: Auth, emails: EmailListService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/email/list", requireAdmin(auth));
  app.use("/admin/email/list/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/list",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every email the product sends, by stream (account mail, newsletter posts and welcome emails, campaigns, automation emails and reports, templates): who it goes to, whether it's on and when it last went",
            content: json(emailListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await emails.list(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/list/{id}/preview",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          200: {
            description:
              "The email drawn as it sends, filled as a test is with you as its reader, and its size against Gmail's clip",
            content: json(emailRenderedSchema),
          },
          404: errorResponse("No email in the list has that id"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { id, email, name } = c.get("session").user;
        return c.json(
          await emails.preview(c.req.valid("param").id, { id, email, name }),
          200,
        );
      },
    );
}
