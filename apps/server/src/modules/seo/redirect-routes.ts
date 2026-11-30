import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  redirectBulkDeleteResultSchema,
  redirectBulkDeleteSchema,
  redirectImportResultSchema,
  redirectImportSchema,
  siteRedirectInputSchema,
  siteRedirectListSchema,
  siteRedirectSchema,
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
import type { SiteRedirects } from "./redirects.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site settings"];
const base = "/admin/site/redirect-rules";
const params = z.object({ id: z.string().min(1).max(200) });

/** Admin → Site settings → Redirects (PRD 80). */
export function redirectRoutes(auth: Auth, redirects: SiteRedirects) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use(base, requireAdmin(auth));
  app.use(`${base}/*`, requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: base,
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Redirects admins added, newest first, with how often each has been followed",
            content: json(siteRedirectListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ redirects: await redirects.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: base,
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteRedirectInputSchema) },
        },
        responses: {
          201: {
            description:
              "Adds a redirect. An old address ending in /* covers everything under it.",
            content: json(siteRedirectSchema),
          },
          400: errorResponse("Not an address that can redirect"),
          409: errorResponse("Already redirected, or a published page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await redirects.add(actor(c), c.req.valid("json")), 201),
    )
    .openapi(
      createRoute({
        method: "post",
        path: `${base}/import`,
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(redirectImportSchema) },
        },
        responses: {
          200: {
            description:
              "Adds or updates the redirects in a CSV of from,to[,status] lines. Lines it can't use are listed with why; the rest still go in.",
            content: json(redirectImportResultSchema),
          },
          400: errorResponse("Too many lines"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await redirects.import(actor(c), c.req.valid("json").csv), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: `${base}/delete`,
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(redirectBulkDeleteSchema) },
        },
        responses: {
          200: {
            description:
              "Deletes the chosen redirects at once; ids already gone are skipped",
            content: json(redirectBulkDeleteResultSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          { deleted: await redirects.removeMany(c.req.valid("json").ids) },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: `${base}/{id}`,
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(siteRedirectInputSchema) },
        },
        responses: {
          200: {
            description: "Changes a redirect; its hits are kept",
            content: json(siteRedirectSchema),
          },
          400: errorResponse("Not an address that can redirect"),
          404: errorResponse("No such redirect"),
          409: errorResponse("Already redirected, or a published page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await redirects.update(c.req.valid("param").id, c.req.valid("json")),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: `${base}/{id}`,
        tags,
        security: signedIn,
        request: { params },
        responses: {
          204: { description: "The old address no longer redirects" },
          404: errorResponse("No such redirect"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await redirects.remove(c.req.valid("param").id);
        return c.body(null, 204);
      },
    );
}
