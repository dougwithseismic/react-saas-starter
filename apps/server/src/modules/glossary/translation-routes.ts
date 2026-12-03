import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  glossaryTranslationCreateSchema,
  glossaryTranslationListSchema,
  glossaryTranslationSchema,
  glossaryTranslationUpdateSchema,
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
import { publishBase } from "../answers/publish-base.js";
import type { Auth } from "../auth/auth.js";
import type { GlossaryTranslations } from "./translations.js";

const termParams = z.object({ termId: z.string().min(1).max(200) });
const translationParams = termParams.extend({
  language: z.string().min(2).max(20),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Glossary"];

/**
 * A term's translations into the site's other languages (PRD 96, part B),
 * for Admin → Glossary. Agents write drafts through
 * save_glossary_term_translation; people edit, publish and remove them
 * here. Every write is audited (glossary.translation_*).
 */
export function glossaryTranslationRoutes(
  auth: Auth,
  translations: GlossaryTranslations,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/glossary/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/glossary/{termId}/translations",
        tags,
        security: signedIn,
        request: { params: termParams },
        responses: {
          200: {
            description:
              "The term's translations, with the site's languages and which of the original's fields changed since each was translated",
            content: json(glossaryTranslationListSchema),
          },
          404: errorResponse("No such term"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await translations.list(c.req.valid("param").termId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/glossary/{termId}/translations",
        tags,
        security: signedIn,
        request: {
          params: termParams,
          body: {
            required: true,
            content: json(glossaryTranslationCreateSchema),
          },
        },
        responses: {
          201: {
            description:
              "A draft translation, starting as a copy of the original's words",
            content: json(glossaryTranslationSchema),
          },
          400: errorResponse("The language isn't one of the site's languages"),
          404: errorResponse("No such term"),
          409: errorResponse(
            "The term already has a translation into it, or another term's translation has its name (NAME_TAKEN)",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await translations.create(
            actor(c),
            c.req.valid("param").termId,
            c.req.valid("json").language,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/glossary/{termId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "A translation with its draft, the words it was translated from and the original as it is now",
            content: json(glossaryTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { termId, language } = c.req.valid("param");
        return c.json(await translations.get(termId, language), 200);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/glossary/{termId}/translations/{language}",
        tags,
        security: signedIn,
        request: {
          params: translationParams,
          body: {
            required: true,
            content: json(glossaryTranslationUpdateSchema),
          },
        },
        responses: {
          200: {
            description:
              "The translation with its saved draft (live once published)",
            content: json(glossaryTranslationSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The translation changed since baseUpdatedAt (CONFLICT), or another term's translation has one of its names (NAME_TAKEN)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { termId, language } = c.req.valid("param");
        return c.json(
          await translations.update(
            actor(c),
            termId,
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
        path: "/admin/glossary/{termId}/translations/{language}/publish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The translation is live at /<language>/glossary/<slug>. Send `{ baseUpdatedAt }` to refuse when an agent saved since.",
            content: json(glossaryTranslationSchema),
          },
          400: errorResponse(
            "The translation needs a name and a short definition, and must read differently from the original",
          ),
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The term isn't published, or the translation changed since baseUpdatedAt (CONFLICT)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { termId, language } = c.req.valid("param");
        return c.json(
          await translations.publish(
            actor(c),
            termId,
            language,
            await publishBase(c),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/glossary/{termId}/translations/{language}/unpublish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The translation is a draft again; its address is a 404",
            content: json(glossaryTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { termId, language } = c.req.valid("param");
        return c.json(
          await translations.unpublish(actor(c), termId, language),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/glossary/{termId}/translations/{language}",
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
        const { termId, language } = c.req.valid("param");
        await translations.remove(termId, language);
        return c.body(null, 204);
      },
    );
}
