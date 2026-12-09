import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type LinkTerm,
  type MediaManifest,
  type PageContent,
  type PagePreview,
  pagePreviewLinkCreatedSchema,
  pagePreviewLinkCreateSchema,
  pagePreviewLinkListSchema,
  pagePreviewSchema,
  type SitePage,
  type SiteStyles,
} from "@repo/contracts";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { publicLimit } from "../experiments/routes.js";
import type { PreviewLinks } from "./preview-links.js";

const linkParams = z.object({
  pageId: z.string().min(1).max(200),
  linkId: z.string().min(1).max(200),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/**
 * What every preview answer carries, opened or not: kept by no one, and
 * never indexed. The page itself has no referrer to leak the token by.
 */
export const previewHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

/**
 * Puts `previewHeaders` on a link's answer, errors too. Use it first: a
 * 404, 410 or 429 is no more for keeping than what the link opens.
 */
export const previewAnswers = createMiddleware(async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(previewHeaders))
    c.res.headers.set(name, value);
});

/** Links to a page's draft (PRD 81, part B), and what one opens. */
export function previewRoutes(
  auth: Auth,
  links: PreviewLinks,
  {
    media,
    seal,
    terms,
    styles,
  }: {
    // The library assets the draft shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
    // Members-only content (PRD 94): the draft as a visitor without access
    // sees it, unless an admin picks a Viewing as.
    seal?: (c: Context<AppEnv>, preview: PagePreview) => Promise<PagePreview>;
    // The glossary terms the draft mentions or links (PRD 96).
    terms?: (content: PageContent) => Promise<LinkTerm[]>;
    // The draft site styles (PRD 77), or null while they're the
    // template's: a preview shows the draft's look, not the live one.
    styles?: () => Promise<SiteStyles | null>;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/preview/*", previewAnswers, rateLimit(publicLimit));
  app.use("/admin/pages/*", requireAdmin(auth));
  app.use(
    "/admin/pages/:pageId/preview-links",
    maskedJson((body, privacy) => privacy.who(body)),
  );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/preview/{token}",
        tags,
        request: { params: z.object({ token: z.string().max(200) }) },
        responses: {
          200: {
            description:
              "A page's draft, with the header's and footer's and the draft site styles, for a preview link. Public; never cached or indexed.",
            content: json(pagePreviewSchema),
          },
          404: errorResponse("No such link (PREVIEW_NOT_FOUND)"),
          410: errorResponse(
            "The link was revoked (PREVIEW_REVOKED) or has expired (PREVIEW_EXPIRED)",
          ),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const opened = await links.open(c.req.valid("param").token);
        const preview = seal ? await seal(c, opened) : opened;
        const [assets, mentioned, look] = await Promise.all([
          media
            ? media({
                page: preview.page,
                header: preview.header,
                footer: preview.footer,
              })
            : {},
          terms ? terms(preview.page.content) : undefined,
          styles ? styles() : null,
        ]);
        return c.json(
          {
            ...preview,
            ...(Object.keys(assets).length ? { media: assets } : {}),
            ...(mentioned?.length ? { terms: mentioned } : {}),
            ...(look ? { styles: look } : {}),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/preview-links",
        tags,
        security: signedIn,
        request: { params: linkParams.pick({ pageId: true }) },
        responses: {
          200: {
            description:
              "The page's live preview links, newest first: when each expires and who made it. Their addresses are never shown again.",
            content: json(pagePreviewLinkListSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await links.list(c.req.valid("param").pageId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/preview-links",
        tags,
        security: signedIn,
        request: {
          params: linkParams.pick({ pageId: true }),
          body: { required: false, content: json(pagePreviewLinkCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A new link to the page's draft, open to anyone who has it until it expires. Its token is sent this once.",
            content: json(pagePreviewLinkCreatedSchema),
          },
          400: errorResponse("The header, footer and overlays have no preview"),
          404: errorResponse("No such page"),
          409: errorResponse("The page has as many live links as it may"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.create(
            actor(c),
            c.req.valid("param").pageId,
            c.req.valid("json") ?? {},
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/pages/{pageId}/preview-links/{linkId}",
        tags,
        security: signedIn,
        request: { params: linkParams },
        responses: {
          204: { description: "The link no longer opens (410)" },
          404: errorResponse("No such link"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, linkId } = c.req.valid("param");
        await links.revoke(pageId, linkId);
        return c.body(null, 204);
      },
    );
}
