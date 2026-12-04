import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  docPageSchema,
  docPath,
  docsChangesCopy,
  docsChangesListed,
  docsChangesPath,
  docsChangesSchema,
  docsCopy,
  docsIndexSchema,
  docsPath,
  docsSearchQuerySchema,
  docsSearchSchema,
  handbookSlugSchema,
  hreflangLinks,
  isTranslation,
  type LinkTerm,
  localisedDocPath,
  withoutDocVideos,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import type { SeoSource } from "../seo/files.js";
import { latestOf, type PublicDocs } from "./service.js";

const tags = ["Docs"];
// The files change only with a deploy.
const cached = (c: Context) => c.header("Cache-Control", "public, max-age=300");

/** The public docs (PRD 40): no sign-in, the same for everyone. */
export function publicDocsRoutes(
  docs: PublicDocs,
  {
    terms,
  }: {
    // The glossary terms a doc mentions or links (PRD 96), for its term
    // links and their cards.
    terms?: (markdown: string, language: string | null) => Promise<LinkTerm[]>;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/docs",
        tags,
        responses: {
          200: {
            description: "Every public doc, by section, in reading order",
            content: json(docsIndexSchema),
          },
        },
      }),
      async (c) => {
        cached(c);
        return c.json(await docs.index(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/docs/search",
        tags,
        request: { query: docsSearchQuerySchema },
        responses: {
          200: {
            description:
              "Docs that mention the search, best first, with the first matching line",
            content: json(docsSearchSchema),
          },
          400: errorResponse("The search is not valid"),
        },
      }),
      async (c) => {
        cached(c);
        return c.json(
          { results: await docs.search(c.req.valid("query").q) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/docs/changes",
        tags,
        responses: {
          200: {
            description:
              "Every change to a doc on main, newest first, with the page, the date and a line saying what changed (PRD 117)",
            content: json(docsChangesSchema),
          },
        },
      }),
      async (c) => {
        cached(c);
        return c.json(await docs.changes(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/docs/{slug}",
        tags,
        request: {
          params: z.object({ slug: handbookSlugSchema }),
          query: z.object({
            language: z.string().trim().toLowerCase().max(20).optional(),
          }),
        },
        responses: {
          200: {
            description:
              "A doc as Markdown, with the sidebar and the docs either side, or with `language` its translation from `docs/public/<language>/` beside the other docs in that language (PRD 60)",
            content: json(docPageSchema),
          },
          400: errorResponse("Not a doc slug"),
          404: errorResponse(
            "No doc with that slug, or no translation into the language",
          ),
        },
      }),
      async (c) => {
        const page = await docs.page(c.req.valid("param").slug, {
          language: c.req.valid("query").language ?? null,
        });
        if (!page)
          throw new HTTPException(404, { message: "No doc with that slug" });
        // A translation links the terms translated into its language
        // (PRD 96, part B).
        const mentioned = terms
          ? await terms(
              page.doc.markdown,
              isTranslation(page) ? (page.language ?? null) : null,
            )
          : [];
        cached(c);
        return c.json(
          mentioned.length ? { ...page, terms: mentioned } : page,
          200,
        );
      },
    );
}

/**
 * The docs index and every doc, for the sitemap and llms files, with each
 * doc's translations into the languages the site offers (PRD 60) as
 * entries of their own, every language listing the others for hreflang.
 */
export function docsSource(docs: PublicDocs): SeoSource {
  return {
    name: "docs",
    async entries() {
      const [list, translated, { changes }] = await Promise.all([
        docs.all(),
        docs.translated(),
        docs.changes(),
      ]);
      const latest = latestOf(list);
      if (!latest) return [];
      const alternatesOf = (slug: string) => {
        const codes = translated.languagesOf(slug);
        if (codes.length === 0) return undefined;
        return hreflangLinks([
          {
            language: translated.defaultLanguage,
            path: docPath(slug),
            isDefault: true,
          },
          ...codes.map((language) => ({
            language,
            path: localisedDocPath(language, slug),
            isDefault: false,
          })),
        ]);
      };
      return [
        {
          path: docsPath,
          title: docsCopy.title,
          description: docsCopy.lead,
          lastmod: latest,
          text: list.map((doc) => `${doc.title}: ${doc.summary}`).join("\n"),
          hub: true,
        },
        // What changed (PRD 117), once the history has a change to list.
        ...(changes.length
          ? [
              {
                path: docsChangesPath,
                title: docsChangesCopy.title,
                description: docsChangesCopy.lead,
                lastmod: latest,
                text: changes
                  .slice(0, docsChangesListed)
                  .map(
                    (change) =>
                      `${change.date.slice(0, 10)} ${change.title}: ${change.line}`,
                  )
                  .join("\n"),
                // Its lines repeat the docs' titles, which the search finds.
                unsearched: true,
              },
            ]
          : []),
        ...list.map((doc) => ({
          path: docPath(doc.slug),
          title: doc.title,
          description: doc.summary,
          lastmod: doc.updatedAt,
          text: withoutDocVideos(doc.markdown),
          alternates: alternatesOf(doc.slug),
        })),
        ...translated.languages.flatMap(({ code, docs: copies }) =>
          copies.map((doc) => ({
            path: localisedDocPath(code, doc.slug),
            title: doc.title,
            description: doc.summary,
            lastmod: doc.updatedAt,
            text: withoutDocVideos(doc.markdown),
            alternates: alternatesOf(doc.slug),
          })),
        ),
      ];
    },
  };
}
