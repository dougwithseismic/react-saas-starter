import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  overlayChecksSchema,
  overlayCreateSchema,
  overlayListSchema,
  overlaySummarySchema,
  siteOverlaySchema,
  visitorCountrySchema,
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
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import type { Overlays } from "./service.js";

const tags = ["Overlays"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

export function overlayRoutes(
  auth: Auth,
  overlays: Overlays,
  { countryHeader }: { countryHeader?: CountryHeader } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/overlays", requireAdmin(auth));
  app.use("/admin/overlays/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/overlays",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Every overlay, most recently edited first",
            content: json(overlayListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ overlays: await overlays.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/overlays",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(overlayCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A new draft overlay from a gallery starter, named after it (numbered when that's taken). A starter with a form gets the one chosen, or a new draft form named after the overlay.",
            content: json(overlaySummarySchema),
          },
          400: errorResponse(
            "The starter or name isn't valid, the body has a field it doesn't take (the old `kind`), or the form is gone",
          ),
          409: errorResponse("Another overlay took that name just now"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await overlays.create(c.get("session").user.id, c.req.valid("json"), {
            // The draft form made for it is in the form's own history too.
            madeForm: (form) =>
              c.set("auditAlso", [
                {
                  action: "form.created",
                  targetType: "form",
                  targetId: form.id,
                  targetLabel: form.name,
                  details: { name: form.name, for: "overlay" },
                },
              ]),
          }),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/overlays/{pageId}/preview",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "An overlay's draft as a page would carry it, for Preview on page",
            content: json(siteOverlaySchema),
          },
          404: errorResponse("No such overlay"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await overlays.preview(c.req.valid("param").pageId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/overlays/{pageId}/checks",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "What publishing an overlay's draft should warn about: whether a published page links to it, the pages it names that are gone, and its forms' states",
            content: json(overlayChecksSchema),
          },
          404: errorResponse("No such overlay"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await overlays.checks(c.req.valid("param").pageId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/country",
        tags,
        responses: {
          200: {
            description:
              "The visitor's country from the proxy's header (PRD 61), or null when it's unknown, for overlays shown only in some countries. Public.",
            content: json(visitorCountrySchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(
          { country: await visitorCountry(c.req.raw.headers, countryHeader) },
          200,
        );
      },
    );
}
