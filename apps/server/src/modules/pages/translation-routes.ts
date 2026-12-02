import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageTranslationCreateSchema,
  pageTranslationListSchema,
  pageTranslationPublishSchema,
  pageTranslationSchema,
  pageTranslationUpdateSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { PageTranslations } from "./translations.js";

const pageParams = z.object({ pageId: z.string().min(1).max(200) });
const translationParams = pageParams.extend({
  language: z.string().min(2).max(20),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/** A page's translations into the site's other languages (PRD 54). */
export function translationRoutes(auth: Auth, translations: PageTranslations) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/translations",
        tags,
        security: signedIn,
        request: { params: pageParams },
        responses: {
          200: {
            description: "The page's translations, by language",
            content: json(pageTranslationListSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          {
            translations: await translations.list(c.req.valid("param").pageId),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/translations",
        tags,
        security: signedIn,
        request: {
          params: pageParams,
          body: { required: true, content: json(pageTranslationCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A draft translation, starting as a copy of the page's draft",
            content: json(pageTranslationSchema),
          },
          400: errorResponse("The language isn't one of the site's languages"),
          404: errorResponse("No such page"),
          409: errorResponse("The page already has a translation into it"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await translations.create(
            actor(c),
            c.req.valid("param").pageId,
            c.req.valid("json").language,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description: "A translation with its draft",
            content: json(pageTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, language } = c.req.valid("param");
        return c.json(await translations.get(pageId, language), 200);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/pages/{pageId}/translations/{language}",
        tags,
        security: signedIn,
        request: {
          params: translationParams,
          body: { required: true, content: json(pageTranslationUpdateSchema) },
        },
        responses: {
          200: {
            description: "The translation with its saved draft",
            content: json(pageTranslationSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The draft changed since `baseUpdatedAt`, or it holds an instance of a component deleted for good since (both code CONFLICT)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, language } = c.req.valid("param");
        return c.json(
          await translations.update(
            actor(c),
            pageId,
            language,
            c.req.valid("json"),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/translations/{language}/publish",
        tags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: {
          params: translationParams,
          body: {
            required: false,
            content: json(pageTranslationPublishSchema),
          },
        },
        responses: {
          200: {
            description: "Visitors now see the translation's draft as it is",
            content: json(pageTranslationSchema),
          },
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The draft changed since `baseUpdatedAt`, or a case study on the translation isn't approved by its client yet",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, language } = c.req.valid("param");
        return c.json(
          await translations.publish(
            actor(c),
            pageId,
            language,
            c.req.valid("json") ?? {},
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/translations/{language}/unpublish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The translation is a draft again; its address answers 404",
            content: json(pageTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, language } = c.req.valid("param");
        return c.json(
          await translations.unpublish(actor(c), pageId, language),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/pages/{pageId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          204: { description: "The translation is gone" },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, language } = c.req.valid("param");
        await translations.remove(pageId, language);
        return c.body(null, 204);
      },
    );
}
