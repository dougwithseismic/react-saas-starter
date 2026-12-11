import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminGlossaryListQuerySchema,
  adminGlossaryListSchema,
  adminGlossaryTermSchema,
  answerSlugSchema,
  glossaryCreateSchema,
  glossaryIndexQuerySchema,
  glossaryIndexSchema,
  glossaryLinksSchema,
  glossaryMissingSchema,
  glossaryPagePreviewSchema,
  glossaryPageSlugs,
  glossaryResultsSchema,
  glossaryTermAddress,
  glossaryTermPageSchema,
  glossaryTermPath,
  glossaryUpdateSchema,
  type PageAlternate,
  type SiteTerm,
  siteLanguage,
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
import { publishBase } from "../answers/publish-base.js";
import type { Auth } from "../auth/auth.js";
import type { Pages } from "../pages/service.js";
import type { Glossary } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Glossary"];
const slugParams = z.object({ slug: z.string().min(1).max(200) });
const termParams = z.object({ termId: z.string().min(1).max(200) });

// Public reads are the same for everyone, so caches may keep them a minute.
function cached(c: Context) {
  c.header("Cache-Control", "public, max-age=60");
}
// A translation's language (part B). Anything but one of the languages we
// offer is a 404, like a language the site doesn't offer or a term that
// isn't translated into it.
const languageQuery = z.object({
  language: z.string().trim().toLowerCase().max(20).optional(),
});
function languageOr404(language: string | undefined) {
  if (!language) return null;
  const code = siteLanguage(language)?.code;
  if (!code)
    throw new HTTPException(404, {
      message: "The glossary isn't in that language",
    });
  return code;
}
/** A slug that can't exist is a 404, not a 400: it's an address. */
function slugOr404(slug: string) {
  const parsed = answerSlugSchema.safeParse(slug);
  if (!parsed.success)
    throw new HTTPException(404, { message: "That term doesn't exist" });
  return parsed.data;
}

/**
 * The pages API's hook (PRD 159, part A): `/glossary/<slug>` (and
 * `/<lang>/glossary/<slug>`) drawn from the published Glossary term system
 * page (`glossary/term`). Throws 404 until that system page is published,
 * or when no published term (or translation) exists at that address.
 */
export function glossaryPages(
  glossary: Pick<Glossary, "term">,
  pages: Pick<Pages, "isPublished">,
) {
  return async (
    path: string,
  ): Promise<{
    slug: string;
    path: string;
    language: string | null;
    alternates?: PageAlternate[];
    term: SiteTerm;
    private: boolean;
  } | null> => {
    const at = glossaryTermAddress(path);
    if (!at) return null;
    if (!(await pages.isPublished(glossaryPageSlugs.term)))
      throw new HTTPException(404, { message: "That page doesn't exist" });
    const page = await glossary.term(at.slug, at.language);
    const { alternates, ...rest } = page;
    return {
      slug: glossaryPageSlugs.term,
      path: glossaryTermPath(at.slug, at.language),
      language: at.language,
      ...(alternates ? { alternates } : {}),
      term: rest,
      private: false,
    };
  };
}

export function glossaryRoutes(auth: Auth, glossary: Glossary) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/glossary", requireAdmin(auth));
  app.use("/admin/glossary/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return (
    app
      /* Public ------------------------------------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/glossary-links",
          tags,
          request: { query: languageQuery },
          responses: {
            200: {
              description:
                "Every published term as the linker reads it (name, aliases, short definition, whether it links automatically), A–Z. Pages fetch it once to link mentions and show definition cards. With `language`, the terms published in that language, in its words (part B). Public.",
              content: json(glossaryLinksSchema),
            },
            404: errorResponse("Not a language the glossary can be in"),
          },
        }),
        async (c) => {
          const links = await glossary.links(
            languageOr404(c.req.valid("query").language),
          );
          cached(c);
          return c.json(links, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/glossary",
          tags,
          request: { query: glossaryIndexQuerySchema.merge(languageQuery) },
          responses: {
            200: {
              description:
                "Published terms A–Z with their short definitions and topics, every topic with its count, and how many terms there are. `q` searches names, aliases and definitions; `topic` keeps one topic's. With `language`, the terms published in that language, in its words, and `alternates` lists every language with translated terms (part B). Public.",
              content: json(glossaryIndexSchema),
            },
            404: errorResponse(
              "No term is published in that language, or the site doesn't offer it",
            ),
          },
        }),
        async (c) => {
          const { language, ...query } = c.req.valid("query");
          const index = await glossary.index(query, languageOr404(language));
          cached(c);
          return c.json(index, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/glossary/{slug}",
          tags,
          request: { params: slugParams, query: languageQuery },
          responses: {
            200: {
              description:
                "A published term with its explanation, author, sources, related terms and answers, next step, and the terms before and after it A–Z. With `language`, its published translation into one of the site's other languages, linking within that language (part B); `alternates` lists every language it's published in. Public.",
              content: json(glossaryTermPageSchema),
            },
            404: errorResponse(
              "No published term at that address, or no published translation into the language",
            ),
          },
        }),
        async (c) => {
          const page = await glossary.term(
            slugOr404(c.req.valid("param").slug),
            languageOr404(c.req.valid("query").language),
          );
          cached(c);
          return c.json(page, 200);
        },
      )
      /* Admin ------------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/glossary/page-preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              term: z.string().max(100).optional().openapi({
                description:
                  "The term's address (its slug); left out, the first published term.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Glossary term page with (PRD 159, part A): published terms (plus drafts for admins), and the one shown (null: none, so the sample). Read-only.",
              content: json(glossaryPagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const preview = await glossary.pagePreview(
            c.req.valid("query").term,
            {
              drafts: await seesDrafts(c, auth),
            },
          );
          const privacy = privacyOf(c);
          if (!privacy.masks) return c.json(preview, 200);
          const shownId = preview.items.find(
            (item) => item.slug === preview.shown?.term.slug,
          )?.id;
          return c.json(
            {
              items: preview.items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      name: privacy.text(item.name, item.id),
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
          path: "/admin/glossary",
          tags,
          security: signedIn,
          request: { query: adminGlossaryListQuerySchema },
          responses: {
            200: {
              description:
                "Every term A–Z, with counts and the letters in use before the filters",
              content: json(adminGlossaryListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await glossary.list(c.req.valid("query")), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/glossary/missing",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "What visitors searched the glossary for in the last 90 days and found nothing, most asked first; searches a published term now answers are left out",
              content: json(glossaryMissingSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await glossary.missing(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/glossary",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(glossaryCreateSchema) },
          },
          responses: {
            201: {
              description: "A new draft term",
              content: json(adminGlossaryTermSchema),
            },
            400: errorResponse("The name or address is not valid"),
            409: errorResponse(
              "Another term uses that address or has that name (the message names it)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await glossary.create(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/glossary/{termId}",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description: "A term, draft or published",
              content: json(adminGlossaryTermSchema),
            },
            404: errorResponse("No such term"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await glossary.get(c.req.valid("param").termId), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/glossary/{termId}/results",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description:
                "The term's views and the clicks its links earned in the last 30 days, and the published pages that link to it now",
              content: json(glossaryResultsSchema),
            },
            404: errorResponse("No such term"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await glossary.results(c.req.valid("param").termId), 200),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/glossary/{termId}",
          tags,
          security: signedIn,
          request: {
            params: termParams,
            body: { required: true, content: json(glossaryUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "The saved term. A published term changes for visitors at once; a new address keeps the old one as a redirect.",
              content: json(adminGlossaryTermSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such term"),
            409: errorResponse(
              "Another term uses that address or one of these names (the message names it), or the term changed since it was loaded (CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { termId } = c.req.valid("param");
          const { term, movedFrom } = await glossary.update(
            actor(c),
            termId,
            c.req.valid("json"),
          );
          // A published term's new address is its own entry in the log.
          if (movedFrom)
            c.set("auditAlso", [
              {
                action: "glossary.renamed",
                targetType: "glossary_term",
                targetId: term.id,
                targetLabel: glossaryTermPath(term.slug),
                details: { from: movedFrom, to: glossaryTermPath(term.slug) },
              },
            ]);
          return c.json(term, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/glossary/{termId}/publish",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description:
                "Visitors can read the term, and mentions link to it",
              content: json(adminGlossaryTermSchema),
            },
            400: errorResponse("The term needs a name and a short definition"),
            404: errorResponse("No such term"),
            409: errorResponse("The term changed since the editor loaded it"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await glossary.publish(
              actor(c),
              c.req.valid("param").termId,
              await publishBase(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/glossary/{termId}/unpublish",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description:
                "The term is a draft again: its address is a 404 and mentions stop linking to it",
              content: json(adminGlossaryTermSchema),
            },
            404: errorResponse("No such term"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await glossary.unpublish(actor(c), c.req.valid("param").termId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/glossary/{termId}/revision/publish",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description:
                "The agent's revision is live, and the term no longer carries it",
              content: json(adminGlossaryTermSchema),
            },
            400: errorResponse(
              "The revision needs a name and a short definition",
            ),
            404: errorResponse("No such term, or no revision waiting"),
            409: errorResponse(
              "The term changed after the agent read it, or a name clashes (CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await glossary.publishRevision(
              actor(c),
              c.req.valid("param").termId,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/glossary/{termId}/revision",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            200: {
              description: "The revision is gone; the live term is unchanged",
              content: json(adminGlossaryTermSchema),
            },
            404: errorResponse("No such term, or no revision waiting"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await glossary.discardRevision(c.req.valid("param").termId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/glossary/{termId}",
          tags,
          security: signedIn,
          request: { params: termParams },
          responses: {
            204: { description: "The term is gone" },
            404: errorResponse("No such term"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await glossary.remove(c.req.valid("param").termId);
          return c.body(null, 204);
        },
      )
  );
}
