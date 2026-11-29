import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  answerTranslationCreateSchema,
  answerTranslationListSchema,
  answerTranslationSchema,
  answerTranslationUpdateSchema,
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
import { publishBase } from "./publish-base.js";
import type { AnswerTranslations } from "./translations.js";

const answerParams = z.object({ answerId: z.string().min(1).max(200) });
const translationParams = answerParams.extend({
  language: z.string().min(2).max(20),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Answers"];

/**
 * An answer's translations into the site's other languages (PRD 60), for
 * Admin → Answers. Agents write drafts through save_answer_translation;
 * people edit, publish and remove them here.
 */
export function answerTranslationRoutes(
  auth: Auth,
  translations: AnswerTranslations,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/answers/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/answers/{answerId}/translations",
        tags,
        security: signedIn,
        request: { params: answerParams },
        responses: {
          200: {
            description:
              "The answer's translations, with the site's languages and which of the original's fields changed since each was translated",
            content: json(answerTranslationListSchema),
          },
          404: errorResponse("No such answer"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await translations.list(c.req.valid("param").answerId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/answers/{answerId}/translations",
        tags,
        security: signedIn,
        request: {
          params: answerParams,
          body: {
            required: true,
            content: json(answerTranslationCreateSchema),
          },
        },
        responses: {
          201: {
            description:
              "A draft translation, starting as a copy of the original's words",
            content: json(answerTranslationSchema),
          },
          400: errorResponse("The language isn't one of the site's languages"),
          404: errorResponse("No such answer"),
          409: errorResponse("The answer already has a translation into it"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await translations.create(
            actor(c),
            c.req.valid("param").answerId,
            c.req.valid("json").language,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/answers/{answerId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "A translation with its draft and the words it was translated from",
            content: json(answerTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { answerId, language } = c.req.valid("param");
        return c.json(await translations.get(answerId, language), 200);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/answers/{answerId}/translations/{language}",
        tags,
        security: signedIn,
        request: {
          params: translationParams,
          body: {
            required: true,
            content: json(answerTranslationUpdateSchema),
          },
        },
        responses: {
          200: {
            description:
              "The translation with its saved draft (live once published)",
            content: json(answerTranslationSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The translation changed since baseUpdatedAt (CONFLICT)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { answerId, language } = c.req.valid("param");
        return c.json(
          await translations.update(
            actor(c),
            answerId,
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
        path: "/admin/answers/{answerId}/translations/{language}/publish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The translation is live at /<language>/answers/<slug>. Send `{ baseUpdatedAt }` to refuse when an agent saved since.",
            content: json(answerTranslationSchema),
          },
          400: errorResponse(
            "The translation needs a question and a short answer",
          ),
          404: errorResponse("No such translation"),
          409: errorResponse(
            "The answer isn't published, or the translation changed since baseUpdatedAt (CONFLICT)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { answerId, language } = c.req.valid("param");
        return c.json(
          await translations.publish(
            actor(c),
            answerId,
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
        path: "/admin/answers/{answerId}/translations/{language}/unpublish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The translation is a draft again; its address is a 404",
            content: json(answerTranslationSchema),
          },
          404: errorResponse("No such translation"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { answerId, language } = c.req.valid("param");
        return c.json(
          await translations.unpublish(actor(c), answerId, language),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/answers/{answerId}/translations/{language}",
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
        const { answerId, language } = c.req.valid("param");
        await translations.remove(answerId, language);
        return c.body(null, 204);
      },
    );
}
