import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageTemplateCreateSchema,
  pageTemplateListSchema,
  pageTemplateSchema,
  pageTemplateUpdateSchema,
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
import type { PageTemplates } from "./templates.js";

const templateParams = z.object({ templateId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/** Pages saved to start new pages from (PRD 80, part H). */
export function pageTemplateRoutes(auth: Auth, templates: PageTemplates) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/page-templates", requireAdmin(auth));
  app.use("/admin/page-templates/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/page-templates",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Every page template, newest first",
            content: json(pageTemplateListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ templates: await templates.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/page-templates",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(pageTemplateCreateSchema) },
        },
        responses: {
          201: {
            description:
              "Saves the page's draft as a template: its content, head code, noindex and site search, never its address or password",
            content: json(pageTemplateSchema),
          },
          400: errorResponse(
            "The name is too long, or it's the header, footer or not-found page",
          ),
          404: errorResponse("No such page"),
          409: errorResponse("There are already as many templates as allowed"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await templates.save(actor(c), c.req.valid("json")), 201),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/page-templates/{templateId}",
        tags,
        security: signedIn,
        request: {
          params: templateParams,
          body: { required: true, content: json(pageTemplateUpdateSchema) },
        },
        responses: {
          200: {
            description: "The template, renamed or described",
            content: json(pageTemplateSchema),
          },
          400: errorResponse("The name or description isn't valid"),
          404: errorResponse("No such template"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await templates.update(
            c.req.valid("param").templateId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/page-templates/{templateId}",
        tags,
        security: signedIn,
        request: { params: templateParams },
        responses: {
          204: {
            description:
              "The template is gone; pages started from it are unchanged",
          },
          404: errorResponse("No such template"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await templates.remove(c.req.valid("param").templateId);
        return c.body(null, 204);
      },
    );
}
