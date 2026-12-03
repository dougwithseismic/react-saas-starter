import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  compareComponentIdSchema,
  compareComponentSideSchema,
  compareLinkCreatedSchema,
  compareLinkCreateSchema,
  comparePageSideDataSchema,
  comparePageSideSchema,
  compareShareSchema,
  compareShareSlotSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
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
import type { PreviewLinks } from "../pages/preview-links.js";
import { previewAnswers } from "../pages/preview-routes.js";
import type { Compare, SideBody } from "./service.js";

const tags = ["Compare"];
const pageId = z.string().min(1).max(200);
const token = z.string().max(200);
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const closedErrors = {
  404: errorResponse("No such link (PREVIEW_NOT_FOUND)"),
  410: errorResponse(
    "The link was revoked (PREVIEW_REVOKED) or has expired (PREVIEW_EXPIRED)",
  ),
  429: errorResponse("Too many requests from this address"),
};

// Compare (PRD 110) follows what's compared: a page's draft, its versions,
// an agent's suggested edits and its experiments' variants are for those
// who can open the page editor and the experiments. requireAdmin lets
// admins read, and the read-only demo account (role viewer) look; everyone
// else is refused, signed out with 401 and a member with 403. Making a
// share link is a write, which the read-only account is refused.
//
// A share link (part B) is a preview link (PRD 81) that names a page and
// two of its sides. Whoever has it sees those two sides and nothing else:
// the sides are read from the link, never from the address, and its frames
// ask for a slot (before or after), not a side.
export function compareRoutes(
  auth: Auth,
  compare: Compare,
  {
    links,
    seal,
  }: {
    links: PreviewLinks;
    // Members-only content (PRD 94), sealed as a preview link seals it.
    seal: <T extends SideBody>(c: Context<AppEnv>, side: T) => Promise<T>;
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/preview/compare/*", previewAnswers, rateLimit(publicLimit));
  app.use("/admin/compare/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/compare/pages/{pageId}/{side}",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId, side: comparePageSideSchema }),
        },
        responses: {
          200: {
            description:
              "One side of a page for the compare view: its draft, its live copy, a saved version (`v.<id>`), an agent's suggested edit on the draft (`e.<id>`) or an experiment's variant (`x.<experimentId>.<key>`), between the header and footer it shows with, in the site styles it shows with. Never cached.",
            content: json(comparePageSideDataSchema),
          },
          404: errorResponse(
            "No such page, version, waiting edit or variant on this page, or the page isn't published",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, side } = c.req.valid("param");
        const data = await compare.pageSide(pageId, side);
        c.header("cache-control", "private, no-store");
        return c.json(data, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/compare/components/{componentId}/{side}",
        tags,
        security: signedIn,
        request: {
          params: z.object({
            componentId: compareComponentIdSchema,
            side: compareComponentSideSchema,
          }),
        },
        responses: {
          200: {
            description:
              "One side of a reusable component for the compare view (PRD 111, part A): its main as the draft has it (`main`) or one of its variants on that main (`c.<variantId>`), as a page whose content is the component, in the draft styles; or (`live`, for Ship's review boards, PRD 112) its published main in the published styles, as visitors see it. Admins and the read-only account only; no share link names one. Never cached.",
            content: json(comparePageSideDataSchema),
          },
          404: errorResponse(
            "No such component, no such variant on it, or (`live`) it was never published",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { componentId, side } = c.req.valid("param");
        const data = await compare.componentSide(componentId, side);
        c.header("cache-control", "private, no-store");
        return c.json(data, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/compare/pages/{pageId}/links",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId }),
          body: { required: true, content: json(compareLinkCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A new link to two sides of the page, open to anyone who has it until it expires: a preview link (listed and revoked with the page's others). Its token is sent this once.",
            content: json(compareLinkCreatedSchema),
          },
          404: errorResponse("No such page, or a side it can't draw"),
          409: errorResponse("The page has as many live links as it may"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId } = c.req.valid("param");
        const { before, after, expiresInDays } = c.req.valid("json");
        // Both sides must draw now, as the admin saw them.
        await Promise.all([
          compare.describe(pageId, before),
          compare.describe(pageId, after),
        ]);
        const made = await links.create(
          c.get("session").user.id,
          pageId,
          { expiresInDays },
          { before, after },
        );
        return c.json(made, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/preview/compare/{token}",
        tags,
        request: { params: z.object({ token }) },
        responses: {
          200: {
            description:
              "What a compare share link shows: the page's title, what its two sides are called and when it expires. Public; never cached or indexed.",
            content: json(compareShareSchema),
          },
          ...closedErrors,
        },
      }),
      async (c) => {
        const opened = await links.openCompare(c.req.valid("param").token);
        return c.json(await compare.share(opened), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/preview/compare/{token}/{slot}",
        tags,
        request: {
          params: z.object({ token, slot: compareShareSlotSchema }),
        },
        responses: {
          200: {
            description:
              "One of a compare share link's two sides, as the admin's compare draws it, with members-only content sealed. Public; never cached or indexed.",
            content: json(comparePageSideDataSchema),
          },
          ...closedErrors,
          404: errorResponse(
            "No such link (PREVIEW_NOT_FOUND), or the side no longer draws",
          ),
        },
      }),
      async (c) => {
        const { token, slot } = c.req.valid("param");
        const opened = await links.openCompare(token);
        const data = await compare.pageSide(
          opened.pageId,
          opened[slot],
          async (side) => {
            // Locked as the page is locked now, whatever a version was
            // called then.
            const sealed = await seal(c, {
              ...side,
              page: { ...side.page, slug: opened.slug },
            });
            return {
              ...sealed,
              page: { ...sealed.page, slug: side.page.slug },
            };
          },
        );
        return c.json(data, 200);
      },
    );
}
