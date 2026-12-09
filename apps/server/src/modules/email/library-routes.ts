/*
 * Email templates (PRD 145, part B): the starting templates and the ones
 * admins saved, which the post editor and automations both start from, and
 * Admin → Emails → Templates. Viewers (the demo login) read and preview;
 * only admins save, change or delete, and every write is in the audit log.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  emailRenderedSchema,
  emailSavedTemplateIdSchema,
  emailSavedTemplateInputSchema,
  emailSavedTemplateSchema,
  emailStarterKeys,
  emailTemplateLibrarySchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { EmailLibrary } from "./library.js";
import type { EmailHistory } from "./versions.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Email"];
const idParams = z.object({ templateId: emailSavedTemplateIdSchema });
const previewParams = z.object({
  templateId: z.union([z.enum(emailStarterKeys), emailSavedTemplateIdSchema]),
});

export function emailLibraryRoutes(
  auth: Auth,
  library: EmailLibrary,
  // Each template's history (PRD 146, part C), noted as it saves.
  history?: EmailHistory,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/email/library", requireAdmin(auth));
  app.use("/admin/email/library/*", requireAdmin(auth));
  // Who saved each template, by their initials to a read-only account
  // (PRD 114), as on a page's history.
  for (const path of [
    "/admin/email/library",
    "/admin/email/library/:templateId",
  ])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/library",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "What a post or an automation email can start from: the six starting templates, drawn from what the site has, and the templates admins saved, newest first",
            content: json(emailTemplateLibrarySchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await library.list(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/library",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(emailSavedTemplateInputSchema),
          },
        },
        responses: {
          201: {
            description: "Saved as a template, for posts and automations",
            content: json(emailSavedTemplateSchema),
          },
          409: errorResponse(
            "There are as many saved templates as there can be",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await library.create(c.get("session").user.id, c.req.valid("json")),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/email/library/{templateId}",
        tags,
        security: signedIn,
        request: {
          params: idParams,
          body: {
            required: true,
            content: json(emailSavedTemplateInputSchema),
          },
        },
        responses: {
          200: {
            description:
              "Changed. Posts and emails already started from it keep their own words.",
            content: json(emailSavedTemplateSchema),
          },
          404: errorResponse("No saved template has that id"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { id } = c.get("session").user;
        const saved = await library.update(
          id,
          c.req.valid("param").templateId,
          c.req.valid("json"),
        );
        await history?.template(saved, id);
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/email/library/{templateId}",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          204: {
            description:
              "Deleted. Posts and emails started from it keep their words.",
          },
          404: errorResponse("No saved template has that id"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await library.remove(c.req.valid("param").templateId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/library/{templateId}/preview",
        tags,
        security: signedIn,
        request: { params: previewParams },
        responses: {
          200: {
            description:
              "A starting template (by its key) or a saved one (by its id) drawn as a post in the brand, and its size against Gmail's clip",
            content: json(emailRenderedSchema),
          },
          404: errorResponse("No template has that key or id"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await library.preview(c.req.valid("param").templateId), 200),
    );
}
