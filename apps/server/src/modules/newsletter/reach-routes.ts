import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminRecommendationListSchema,
  adminRecommendationSchema,
  archiveQuerySchema,
  archiveSchema,
  inLanguage,
  newsletterAlternates,
  okSchema,
  type PageAlternate,
  postTranslationListSchema,
  postTranslationPublishSchema,
  postTranslationSaveSchema,
  postTranslationSchema,
  publicRecommendationListSchema,
  recommendationInputSchema,
  recommendationOrderSchema,
  type SiteNewsletter,
  type SitePaywall,
  splitLanguage,
  translatedArchiveParamsSchema,
  translatePost,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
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
import { isBot } from "../experiments/visitor.js";
import type { Recommendations } from "./recommendations.js";
import type { NewsletterPosts } from "./service.js";
import type { PostTranslations } from "./translations.js";

const tags = ["Newsletter"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const postParams = z.object({ postId: z.string().min(1).max(200) });
const translationParams = postParams.extend({
  language: z.string().min(2).max(20),
});
const recommendationParams = z.object({ id: z.string().min(1).max(200) });

type NewsletterPage = {
  slug: string;
  path: string;
  private: boolean;
  newsletter: SiteNewsletter;
  paywalled?: boolean;
  signedIn?: boolean;
  paywalls?: SitePaywall[];
  language?: string | null;
  alternates?: PageAlternate[];
};

/**
 * The newsletter's page hook in the site's other languages (PRD 100, part
 * C2), around the default's: /<language>/newsletter is the archive with
 * each translated post's card in that language, and
 * /<language>/newsletter/<slug> a post published in it (404 otherwise),
 * with its paywall break sealed exactly as the default's is. Every post
 * address carries the post's languages, for hreflang and the switcher.
 */
export function translatedNewsletterPages(
  pages: (path: string, c: Context<AppEnv>) => Promise<NewsletterPage | null>,
  {
    translations,
    languages,
  }: {
    translations: Pick<
      PostTranslations,
      "publishedLanguages" | "published" | "cardsIn"
    >;
    languages: () => Promise<{
      defaultLanguage: string;
      languages: readonly string[];
    }>;
  },
) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<NewsletterPage | null> => {
    const site = await languages();
    const split = splitLanguage(path, site.languages);
    const found = await pages(split.path, c);
    if (!found) return null;
    const language = split.language;
    const own = found.path;
    const alternatesIn = (codes: readonly string[]) =>
      newsletterAlternates(own, site.defaultLanguage, codes);
    if (found.newsletter.kind === "archive") {
      // The archive is in every language the site has.
      const alternates = alternatesIn(
        site.languages.filter((code) => code !== site.defaultLanguage),
      );
      if (!language) return { ...found, alternates };
      const { archive } = found.newsletter;
      return {
        ...found,
        path: inLanguage(language, own),
        language,
        newsletter: {
          kind: "archive",
          archive: {
            ...archive,
            posts: await translations.cardsIn(archive.posts, language),
          },
        },
        alternates,
      };
    }
    const { post } = found.newsletter;
    const [others, fields] = await Promise.all([
      translations.publishedLanguages(post.id),
      language ? translations.published(post.id, language) : null,
    ]);
    const alternates = alternatesIn(others);
    if (!language) return { ...found, alternates };
    if (!others.includes(language) || !fields) return null;
    return {
      ...found,
      path: inLanguage(language, own),
      language,
      newsletter: {
        ...found.newsletter,
        post: translatePost(post, fields, language),
      },
      alternates,
    };
  };
}

/**
 * Translated posts and recommendations (PRD 100, part C2): a post's
 * translations for Admin → Newsletter → the post's Translations tab (agents
 * save drafts through save_post_translation; people publish them here),
 * the archive's Load more in a language, and the newsletters it
 * recommends, kept in Admin → Newsletter → Grow and shown to readers
 * through a counting link.
 */
export function newsletterReachRoutes(
  auth: Auth,
  {
    translations,
    recommendations,
    posts,
    languages,
  }: {
    translations: PostTranslations;
    recommendations: Recommendations;
    posts: Pick<NewsletterPosts, "archiveOf">;
    languages: () => Promise<{ languages: readonly string[] }>;
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/newsletter/posts/:postId/translations", requireAdmin(auth));
  app.use("/admin/newsletter/posts/:postId/translations/*", requireAdmin(auth));
  app.use("/admin/newsletter/recommendations", requireAdmin(auth));
  app.use("/admin/newsletter/recommendations/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return (
    app
      /* Translations ---------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}/translations",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "The post's translations, with the site's languages and the fields changed since each was translated",
              content: json(postTranslationListSchema),
            },
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await translations.list(c.req.valid("param").postId), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}/translations/{language}",
          tags,
          security: signedIn,
          request: { params: translationParams },
          responses: {
            200: {
              description:
                "The post's words beside their translation in the language (empty until one's saved)",
              content: json(postTranslationSchema),
            },
            400: errorResponse("Not one of the site's languages"),
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { postId, language } = c.req.valid("param");
          return c.json(await translations.get(postId, language), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/posts/{postId}/translations/{language}",
          tags,
          security: signedIn,
          request: {
            params: translationParams,
            body: { required: true, content: json(postTranslationSaveSchema) },
          },
          responses: {
            200: {
              description:
                "Saves the translation's draft: the fields sent change, the rest stay",
              content: json(postTranslationSchema),
            },
            400: errorResponse(
              "A field isn't the post's, is too long, or links somewhere unsafe",
            ),
            404: errorResponse("No such post"),
            409: errorResponse("It changed since baseUpdatedAt"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { postId, language } = c.req.valid("param");
          const input = c.req.valid("json");
          c.set("auditDetails", {
            language,
            fields: Object.keys(input.fields).length,
          });
          return c.json(
            await translations.save(postId, language, input, {
              actorId: actor(c),
            }),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/translations/{language}/publish",
          tags,
          security: signedIn,
          request: {
            params: translationParams,
            body: {
              required: false,
              content: json(postTranslationPublishSchema),
            },
          },
          responses: {
            200: {
              description:
                "Publishes the draft: the post shows in the language at /<language>/newsletter/<slug> once the post itself is published",
              content: json(postTranslationSchema),
            },
            400: errorResponse("The title isn't translated"),
            404: errorResponse("No translation in that language"),
            409: errorResponse("It changed since baseUpdatedAt"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { postId, language } = c.req.valid("param");
          const body = c.req.valid("json") ?? {};
          return c.json(
            await translations.publish(postId, language, {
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
          path: "/admin/newsletter/posts/{postId}/translations/{language}/unpublish",
          tags,
          security: signedIn,
          request: { params: translationParams },
          responses: {
            200: {
              description:
                "Takes the translation off the site; its draft stays",
              content: json(postTranslationSchema),
            },
            404: errorResponse("No translation in that language"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { postId, language } = c.req.valid("param");
          return c.json(
            await translations.unpublish(postId, language, actor(c)),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/newsletter/posts/{postId}/translations/{language}",
          tags,
          security: signedIn,
          request: { params: translationParams },
          responses: {
            200: {
              description: "Deletes the translation",
              content: json(
                z.object({ postId: z.string(), language: z.string() }),
              ),
            },
            404: errorResponse("No translation in that language"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { postId, language } = c.req.valid("param");
          return c.json(await translations.remove(postId, language), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/archive/{language}",
          tags,
          request: {
            params: translatedArchiveParamsSchema,
            query: archiveQuerySchema,
          },
          responses: {
            200: {
              description:
                "The archive's Load more in one of the site's other languages: translated posts' cards in it, the rest as they are. Public.",
              content: json(archiveSchema),
            },
            404: errorResponse("Not one of the site's languages"),
          },
        }),
        async (c) => {
          const { language } = c.req.valid("param");
          if (!(await languages()).languages.includes(language))
            throw new HTTPException(404, {
              message: "That isn't one of the site's languages",
            });
          const page = await posts.archiveOf(c.req.valid("query"));
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            {
              ...page,
              posts: await translations.cardsIn(page.posts, language),
            },
            200,
          );
        },
      )
      /* Recommendations ------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/recommendations",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The newsletters this one recommends, in order, with readers' clicks",
              content: json(adminRecommendationListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await recommendations.list(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/recommendations",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(recommendationInputSchema) },
          },
          responses: {
            201: {
              description: "Adds a recommendation at the end of the list",
              content: json(adminRecommendationSchema),
            },
            400: errorResponse("Already a dozen, or the address isn't https"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await recommendations.create(c.req.valid("json"), actor(c)),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/recommendations/order",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(recommendationOrderSchema) },
          },
          responses: {
            200: {
              description: "Puts the recommendations in this order",
              content: json(adminRecommendationListSchema),
            },
            409: errorResponse("The list changed since it was read"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await recommendations.reorder(c.req.valid("json").ids), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/recommendations/{id}",
          tags,
          security: signedIn,
          request: {
            params: recommendationParams,
            body: { required: true, content: json(recommendationInputSchema) },
          },
          responses: {
            200: {
              description: "Changes a recommendation; its clicks stay",
              content: json(adminRecommendationSchema),
            },
            404: errorResponse("No such recommendation"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await recommendations.update(
              c.req.valid("param").id,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/newsletter/recommendations/{id}",
          tags,
          security: signedIn,
          request: { params: recommendationParams },
          responses: {
            200: {
              description: "Removes a recommendation",
              content: json(okSchema),
            },
            404: errorResponse("No such recommendation"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await recommendations.remove(c.req.valid("param").id), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/recommendations",
          tags,
          responses: {
            200: {
              description:
                "The newsletters this one recommends, in order, each linked through this site. Public.",
              content: json(publicRecommendationListSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            { recommendations: await recommendations.publicList() },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/recommendations/{id}/go",
          tags,
          request: { params: recommendationParams },
          responses: {
            302: {
              description:
                "Counts a reader's click (not a link scanner's or a preview's) and goes on to the newsletter",
            },
            404: errorResponse("No such recommendation"),
          },
        }),
        async (c) => {
          // Crawlers, link previews and scripts aren't readers (the site's
          // own rule for counting visits), and nor is a browser's prefetch.
          const prefetch = /prefetch|prerender/i.test(
            `${c.req.header("purpose") ?? ""} ${c.req.header("sec-purpose") ?? ""}`,
          );
          const url = await recommendations.go(c.req.valid("param").id, {
            count: !isBot(c.req.header("user-agent")) && !prefetch,
          });
          if (!url)
            throw new HTTPException(404, {
              message: "That recommendation doesn't exist",
            });
          c.header("Cache-Control", "private, no-store");
          return c.redirect(url, 302);
        },
      )
  );
}
