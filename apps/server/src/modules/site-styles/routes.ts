/*
 * Site styles (PRD 77, part B): the page editor's Styles tab reads and
 * saves the draft, publishes or discards it, and adds Google fonts. Owners
 * and admins change them; the read-only demo sees them (requireAdmin
 * refuses its writes). A publish is an admin write, so the rendered pages
 * are cleared and the next visitor gets the new styles. A save names the
 * draft it was made on and is refused when the draft has moved on, and the
 * tab asks where a colour is used before removing it.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  googleFontInputSchema,
  siteFontSchema,
  siteStylesSaveSchema,
  siteStylesStateSchema,
  siteStylesUsageSchema,
} from "@repo/contracts";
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
import type { GoogleFonts } from "./google-fonts.js";
import type { SiteStylesStore } from "./service.js";
import type { StyleUsage } from "./usage.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site styles"];

export function siteStylesRoutes(
  auth: Auth,
  styles: SiteStylesStore,
  fonts: GoogleFonts,
  usage: StyleUsage,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/site/styles", requireAdmin(auth));
  app.use("/admin/site/styles/*", requireAdmin(auth));
  app.use("/admin/site/fonts/*", requireAdmin(auth));
  // Each family is a handful of downloads from Google.
  app.use(
    "/admin/site/fonts/google",
    rateLimit({ limit: 20, windowMs: 10 * 60_000 }),
  );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  const state = {
    content: json(siteStylesStateSchema),
  };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/styles",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's colour, text and link styles and fonts: the draft the editor shows and what visitors see",
            ...state,
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await styles.state(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/styles/usage",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Where each of the site's own colour styles is used: the pages (header, footer and overlays included, draft or published), components, forms and saved page templates with a layer that names it. A colour nothing uses isn't listed",
            content: json(siteStylesUsageSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await usage.colors(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/styles",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteStylesSaveSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the draft styles; the canvas shows them, visitors don't until they're published. With `baseUpdatedAt`, the draft's `updatedAt` the change was made on, a draft that has moved on since is kept and the save refused",
            ...state,
          },
          400: errorResponse("A style isn't valid"),
          409: errorResponse(
            "Someone else changed the draft styles since `baseUpdatedAt` (CONFLICT)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { baseUpdatedAt, ...input } = c.req.valid("json");
        c.set("auditDetails", {
          colors: input.colors.length,
          text: input.text.length,
          fonts: input.fonts.length,
        });
        return c.json(
          await styles.saveDraft(actor(c), input, baseUpdatedAt),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/site/styles/publish",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Publishes the draft styles: every page shows them on its next request",
            ...state,
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await styles.publish(actor(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/site/styles/discard",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Puts the draft styles back to what visitors see",
            ...state,
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await styles.discard(actor(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/site/fonts/google",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(googleFontInputSchema) },
        },
        responses: {
          201: {
            description:
              "Copies a Google Fonts family's files into the media library's Fonts folder and returns the font, to add to the draft styles. Neither the canvas nor the live site loads anything from Google",
            content: json(siteFontSchema),
          },
          400: errorResponse("The family's name isn't valid"),
          404: errorResponse("Google Fonts has no family by that name"),
          422: errorResponse("A file of the family is too large"),
          429: errorResponse("Too many fonts added in a short time"),
          502: errorResponse("Google Fonts didn't answer"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const font = await fonts.add(actor(c), input);
        c.set("auditDetails", {
          family: font.family,
          files: new Set(font.faces.map((face) => face.src)).size,
        });
        return c.json(font, 201);
      },
    );
}
