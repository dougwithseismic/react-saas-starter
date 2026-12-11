import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminAnswerListQuerySchema,
  adminAnswerListSchema,
  adminAnswerSchema,
  adminAuthorListSchema,
  adminAuthorSchema,
  adminTopicListSchema,
  adminTopicSchema,
  answerAddress,
  answerCreateSchema,
  answerLibraryQuerySchema,
  answerLibrarySchema,
  answerPagePreviewSchema,
  answerPageSchema,
  answerPageSlugs,
  answerSlugSchema,
  answerUpdateSchema,
  authorInputSchema,
  authorPageSchema,
  authorUpdateSchema,
  isTranslation,
  type LinkTerm,
  localisedAnswerPath,
  type MediaManifest,
  type PageAlternate,
  type PageMeter,
  type SiteAnswer,
  type SitePaywall,
  topicInputSchema,
  topicPageSchema,
  topicUpdateSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { seesDrafts } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Pages } from "../pages/service.js";
import { publishBase } from "./publish-base.js";
import type { AnswerReader, Answers } from "./service.js";
import { answerTranslationRoutes } from "./translation-routes.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Answers"];
const slugParams = z.object({ slug: z.string().min(1).max(200) });
const answerParams = z.object({ answerId: z.string().min(1).max(200) });
const authorParams = z.object({ authorId: z.string().min(1).max(200) });
const topicParams = z.object({ topicId: z.string().min(1).max(200) });
// A language code; one the site doesn't offer is a 404, as an address.
const languageQuery = z.object({
  language: z.string().trim().toLowerCase().max(20).optional(),
});

// Public reads are the same for everyone, so caches may keep them a minute.
function cached(c: Context) {
  c.header("Cache-Control", "public, max-age=60");
}
/** A slug that can't exist is a 404, not a 400: it's an address. */
function slugOr404(slug: string, what: string) {
  const parsed = answerSlugSchema.safeParse(slug);
  if (!parsed.success)
    throw new HTTPException(404, { message: `That ${what} doesn't exist` });
  return parsed.data;
}

/**
 * The pages API's hook (PRD 159, part A): `/answers/<slug>` (and
 * `/<lang>/answers/<slug>`) drawn from the published Answer system page
 * (`answers/answer`). Throws 404 until that system page is published, or
 * when no published answer (or translation) exists at that address.
 */
export function answerPages(
  answers: Pick<Answers, "answer">,
  pages: Pick<Pages, "isPublished">,
  {
    reader,
  }: {
    reader?: (c: Context<AppEnv>) => AnswerReader;
  } = {},
) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    path: string;
    language: string | null;
    alternates?: PageAlternate[];
    answer: SiteAnswer;
    private: boolean;
    paywalled?: boolean;
    signedIn?: boolean;
    paywalls?: SitePaywall[];
    meter?: PageMeter;
    media?: MediaManifest;
  } | null> => {
    const at = answerAddress(path);
    if (!at) return null;
    if (!(await pages.isPublished(answerPageSlugs.answer)))
      throw new HTTPException(404, { message: "That page doesn't exist" });
    const page = await answers.answer(at.slug, {
      language: at.language,
      reader: reader?.(c),
    });
    const { alternates, paywalls, media, ...rest } = page;
    return {
      slug: answerPageSlugs.answer,
      path: page.path ?? localisedAnswerPath(at.language, at.slug),
      language: at.language,
      ...(alternates ? { alternates } : {}),
      answer: rest,
      private: false,
      ...(page.paywalled ? { paywalled: true } : {}),
      ...(page.signedIn !== undefined ? { signedIn: page.signedIn } : {}),
      ...(paywalls ? { paywalls } : {}),
      ...(page.meter ? { meter: page.meter } : {}),
      ...(media ? { media } : {}),
    };
  };
}

export function answerRoutes(
  auth: Auth,
  answers: Answers,
  {
    terms,
    reader,
    personal,
  }: {
    // The glossary terms an answer's explanation mentions or links (PRD 96),
    // for its term links and their cards.
    terms?: (markdown: string, language: string | null) => Promise<LinkTerm[]>;
    // Who's reading a locked answer (PRD 94, part B): their access, free
    // reads and the paywall. Without it, a locked answer is sealed for all.
    reader?: (c: Context<AppEnv>) => AnswerReader;
    // Whether the request carries a reader of its own (a session, a free
    // reads or email cookie), so a locked answer's reply is theirs alone.
    personal?: (c: Context<AppEnv>) => Promise<boolean>;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of ["answers", "authors", "topics"]) {
    app.use(`/admin/${path}`, requireAdmin(auth));
    app.use(`/admin/${path}/*`, requireAdmin(auth));
  }
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return (
    app
      /* Public ---------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/answers",
          tags,
          request: { query: answerLibraryQuerySchema },
          responses: {
            200: {
              description:
                "Published answers, newest first (best match first when searching), with every topic and its count. Public.",
              content: json(answerLibrarySchema),
            },
          },
        }),
        async (c) => {
          const library = await answers.library(c.req.valid("query"));
          cached(c);
          return c.json(library, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/answers/{slug}",
          tags,
          request: { params: slugParams, query: languageQuery },
          responses: {
            200: {
              description:
                "A published answer with its author, topics, related answers and next step, or with `language` its published translation into one of the site's other languages (PRD 60). Public.",
              content: json(answerPageSchema),
            },
            404: errorResponse(
              "No published answer at that address, or no published translation into the language",
            ),
          },
        }),
        async (c) => {
          const language = c.req.valid("query").language ?? null;
          const page = await answers.answer(
            slugOr404(c.req.valid("param").slug, "answer"),
            { language, reader: reader?.(c) },
          );
          // A translation links the terms translated into its language
          // (PRD 96, part B).
          const mentioned =
            terms && page.answer.body
              ? await terms(
                  page.answer.body,
                  isTranslation(page) ? (page.language ?? null) : null,
                )
              : [];
          // A locked answer (PRD 94, part B) differs by visitor: a reader's
          // own is kept by no one, and the sealed one everyone signed out
          // gets is checked again each time, varying by cookie.
          if (page.paywalled) {
            c.header("Vary", "Cookie", { append: true });
            c.header(
              "Cache-Control",
              page.signedIn || page.meter || (await personal?.(c))
                ? "private, no-store"
                : "public, max-age=0, must-revalidate",
            );
          } else cached(c);
          return c.json(
            mentioned.length ? { ...page, terms: mentioned } : page,
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/topics/{slug}",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "A topic with its published answers and the other topics. Public.",
              content: json(topicPageSchema),
            },
            404: errorResponse("No topic with published answers there"),
          },
        }),
        async (c) => {
          const page = await answers.topic(
            slugOr404(c.req.valid("param").slug, "topic"),
          );
          cached(c);
          return c.json(page, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/authors/{slug}",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description: "An author with their published answers. Public.",
              content: json(authorPageSchema),
            },
            404: errorResponse("No author with published answers there"),
          },
        }),
        async (c) => {
          const page = await answers.author(
            slugOr404(c.req.valid("param").slug, "author"),
          );
          cached(c);
          return c.json(page, 200);
        },
      )
      /* Admin: answers -------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/answers/page-preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              answer: z.string().max(100).optional().openapi({
                description:
                  "The answer's address (its slug); left out, the newest published answer.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Answer page with (PRD 159, part A): published answers (plus drafts for admins), and the one shown (null: none, so the sample). Read-only.",
              content: json(answerPagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const preview = await answers.pagePreview(
            c.req.valid("query").answer,
            {
              drafts: await seesDrafts(c, auth),
            },
          );
          const privacy = privacyOf(c);
          if (!privacy.masks) return c.json(preview, 200);
          const shownId = preview.items.find(
            (item) => item.slug === preview.shown?.answer.slug,
          )?.id;
          return c.json(
            {
              items: preview.items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      question: privacy.text(item.question, item.id),
                    },
              ),
              shown: shownId && privacy.shows(shownId) ? preview.shown : null,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/answers",
          tags,
          security: signedIn,
          request: { query: adminAnswerListQuerySchema },
          responses: {
            200: {
              description: "Every answer, most recently edited first",
              content: json(adminAnswerListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await answers.list(c.req.valid("query")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/answers",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(answerCreateSchema) },
          },
          responses: {
            201: {
              description: "A new draft answer",
              content: json(adminAnswerSchema),
            },
            400: errorResponse("The question or address is not valid"),
            409: errorResponse("Another answer uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await answers.create(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/answers/{answerId}",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            200: {
              description: "An answer, draft or published",
              content: json(adminAnswerSchema),
            },
            404: errorResponse("No such answer"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await answers.get(c.req.valid("param").answerId), 200),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/answers/{answerId}",
          tags,
          security: signedIn,
          request: {
            params: answerParams,
            body: { required: true, content: json(answerUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "The saved answer. A published answer changes for visitors at once.",
              content: json(adminAnswerSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such answer"),
            409: errorResponse("Another answer uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.update(
              actor(c),
              c.req.valid("param").answerId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/answers/{answerId}/publish",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            200: {
              description: "Visitors can read the answer",
              content: json(adminAnswerSchema),
            },
            400: errorResponse(
              "The answer needs a question and a short answer",
            ),
            404: errorResponse("No such answer"),
            409: errorResponse("The answer changed since the editor loaded it"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.publish(
              actor(c),
              c.req.valid("param").answerId,
              await publishBase(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/answers/{answerId}/unpublish",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            200: {
              description: "The answer is a draft again; its address is a 404",
              content: json(adminAnswerSchema),
            },
            404: errorResponse("No such answer"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.unpublish(actor(c), c.req.valid("param").answerId),
            200,
          ),
      )
      // An agent's revision of a live answer (PRD 59): a person publishes
      // it or throws it away.
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/answers/{answerId}/revision/publish",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            200: {
              description:
                "The agent's revision is live, and the answer no longer carries it",
              content: json(adminAnswerSchema),
            },
            400: errorResponse(
              "The revision needs a question and a short answer",
            ),
            404: errorResponse("No such answer, or no revision waiting"),
            409: errorResponse(
              "The answer changed after the agent read it (CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.publishRevision(
              actor(c),
              c.req.valid("param").answerId,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/answers/{answerId}/revision",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            200: {
              description: "The revision is gone; the live answer is unchanged",
              content: json(adminAnswerSchema),
            },
            404: errorResponse("No such answer, or no revision waiting"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.discardRevision(c.req.valid("param").answerId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/answers/{answerId}",
          tags,
          security: signedIn,
          request: { params: answerParams },
          responses: {
            204: { description: "The answer is gone" },
            404: errorResponse("No such answer"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await answers.remove(c.req.valid("param").answerId);
          return c.body(null, 204);
        },
      )
      /* Admin: authors -------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/authors",
          tags,
          security: signedIn,
          responses: {
            200: {
              description: "Every author, by name, with their answer counts",
              content: json(adminAuthorListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ authors: await answers.authors() }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/authors",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(authorInputSchema) },
          },
          responses: {
            201: {
              description: "A new author",
              content: json(adminAuthorSchema),
            },
            400: errorResponse("The author is not valid"),
            409: errorResponse("Another author uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await answers.createAuthor(c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/authors/{authorId}",
          tags,
          security: signedIn,
          request: {
            params: authorParams,
            body: { required: true, content: json(authorUpdateSchema) },
          },
          responses: {
            200: {
              description: "The saved author",
              content: json(adminAuthorSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such author"),
            409: errorResponse("Another author uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.updateAuthor(
              c.req.valid("param").authorId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/authors/{authorId}",
          tags,
          security: signedIn,
          request: { params: authorParams },
          responses: {
            204: {
              description: "The author is gone; their answers keep no byline",
            },
            404: errorResponse("No such author"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await answers.removeAuthor(c.req.valid("param").authorId);
          return c.body(null, 204);
        },
      )
      /* Admin: topics --------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/topics",
          tags,
          security: signedIn,
          responses: {
            200: {
              description: "Every topic, by name, with its answer counts",
              content: json(adminTopicListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ topics: await answers.topics() }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/topics",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(topicInputSchema) },
          },
          responses: {
            201: {
              description: "A new topic",
              content: json(adminTopicSchema),
            },
            400: errorResponse("The topic is not valid"),
            409: errorResponse("Another topic uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await answers.createTopic(c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/topics/{topicId}",
          tags,
          security: signedIn,
          request: {
            params: topicParams,
            body: { required: true, content: json(topicUpdateSchema) },
          },
          responses: {
            200: {
              description: "The saved topic",
              content: json(adminTopicSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such topic"),
            409: errorResponse("Another topic uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await answers.updateTopic(
              c.req.valid("param").topicId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/topics/{topicId}",
          tags,
          security: signedIn,
          request: { params: topicParams },
          responses: {
            204: { description: "The topic is gone from every answer" },
            404: errorResponse("No such topic"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await answers.removeTopic(c.req.valid("param").topicId);
          return c.body(null, 204);
        },
      )
      // Translations into the site's other languages (PRD 60).
      .route("/", answerTranslationRoutes(auth, answers.translations))
  );
}
