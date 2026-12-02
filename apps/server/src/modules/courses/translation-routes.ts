import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  courseTranslationListSchema,
  courseTranslationPublishSchema,
  courseTranslationSaveSchema,
  courseTranslationSchema,
  courseWordsSaveSchema,
  courseWordsSchema,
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
import type { CourseTranslations } from "./translations.js";

const tags = ["Courses"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const courseParams = z.object({ courseId: z.string().min(1).max(200) });
const translationParams = courseParams.extend({
  language: z.string().min(2).max(20),
});
const languageParams = z.object({ language: z.string().min(2).max(20) });

/**
 * A course's translations into the site's other languages, and the course
 * pages' fixed words in each (PRD 99, part C2), for Admin → Courses →
 * Translations. Agents save drafts through save_course_translation; people
 * publish them here.
 */
export function courseTranslationRoutes(
  auth: Auth,
  translations: CourseTranslations,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/courses/*", requireAdmin(auth));
  app.use("/admin/course-words/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/courses/{courseId}/translations",
        tags,
        security: signedIn,
        request: { params: courseParams },
        responses: {
          200: {
            description:
              "The course's translations, with the site's languages and the fields changed since each was translated",
            content: json(courseTranslationListSchema),
          },
          404: errorResponse("No such course"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await translations.list(c.req.valid("param").courseId), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/courses/{courseId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description:
              "The course's words beside their translation in the language (empty until one's saved)",
            content: json(courseTranslationSchema),
          },
          400: errorResponse("Not one of the site's languages"),
          404: errorResponse("No such course"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { courseId, language } = c.req.valid("param");
        return c.json(await translations.get(courseId, language), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/courses/{courseId}/translations/{language}",
        tags,
        security: signedIn,
        request: {
          params: translationParams,
          body: { required: true, content: json(courseTranslationSaveSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the translation's draft: the fields sent change, the rest stay",
            content: json(courseTranslationSchema),
          },
          400: errorResponse("A field isn't the course's, or is too long"),
          404: errorResponse("No such course"),
          409: errorResponse("It changed since baseUpdatedAt"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { courseId, language } = c.req.valid("param");
        const input = c.req.valid("json");
        c.set("auditDetails", {
          language,
          fields: Object.keys(input.fields).length,
        });
        return c.json(
          await translations.save(courseId, language, input, {
            actorId: actor(c),
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/courses/{courseId}/translations/{language}/publish",
        tags,
        security: signedIn,
        request: {
          params: translationParams,
          body: {
            required: false,
            content: json(courseTranslationPublishSchema),
          },
        },
        responses: {
          200: {
            description:
              "Publishes the draft: the course shows in the language at /<language>/courses/<slug>",
            content: json(courseTranslationSchema),
          },
          400: errorResponse("The title isn't translated"),
          404: errorResponse("No translation in that language"),
          409: errorResponse("It changed since baseUpdatedAt"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { courseId, language } = c.req.valid("param");
        const body = c.req.valid("json") ?? {};
        return c.json(
          await translations.publish(courseId, language, {
            actorId: actor(c),
            baseUpdatedAt: body.baseUpdatedAt,
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/courses/{courseId}/translations/{language}/unpublish",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description: "Takes the translation off the site; its draft stays",
            content: json(courseTranslationSchema),
          },
          404: errorResponse("No translation in that language"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { courseId, language } = c.req.valid("param");
        return c.json(
          await translations.unpublish(courseId, language, actor(c)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/courses/{courseId}/translations/{language}",
        tags,
        security: signedIn,
        request: { params: translationParams },
        responses: {
          200: {
            description: "Deletes the translation",
            content: json(
              z.object({ courseId: z.string(), language: z.string() }),
            ),
          },
          404: errorResponse("No translation in that language"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { courseId, language } = c.req.valid("param");
        return c.json(await translations.remove(courseId, language), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/course-words/{language}",
        tags,
        security: signedIn,
        request: { params: languageParams },
        responses: {
          200: {
            description:
              "The lesson player's and course pages' fixed words in the language, beside the English",
            content: json(courseWordsSchema),
          },
          400: errorResponse("Not one of the site's languages"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await translations.words(c.req.valid("param").language), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/course-words/{language}",
        tags,
        security: signedIn,
        request: {
          params: languageParams,
          body: { required: true, content: json(courseWordsSaveSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the words; they show at once on every course in the language. One left blank shows in English.",
            content: json(courseWordsSchema),
          },
          400: errorResponse("Not one of the site's languages"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { language } = c.req.valid("param");
        const { words } = c.req.valid("json");
        c.set("auditDetails", {
          language,
          words: Object.values(words).filter((text) => text.trim()).length,
        });
        return c.json(
          await translations.saveWords(language, words, actor(c)),
          200,
        );
      },
    );
}
