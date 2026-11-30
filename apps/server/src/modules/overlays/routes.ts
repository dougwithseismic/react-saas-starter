import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  overlayChecksSchema,
  overlayCreateSchema,
  overlayListSchema,
  overlayOrderInputSchema,
  overlayRulesSchema,
  overlaySiteRulesInputSchema,
  overlaySummarySchema,
  siteOverlaySchema,
  siteVisitorSchema,
  visitorCountrySchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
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
            description:
              "Every overlay in priority order: the order set in Admin → Overlays, then the rest, oldest first",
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
        path: "/admin/overlays/rules",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The rules every overlay follows (PRD 88, part B): quiet time, the site's time zone (set in Site settings → General) and the priority order, every overlay's id highest first",
            content: json(overlayRulesSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await overlays.rules(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/overlays/rules",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(overlaySiteRulesInputSchema) },
        },
        responses: {
          200: {
            description:
              "Quiet time saved: off, one overlay that opens by itself per visit, or one every few minutes. Links always open theirs.",
            content: json(overlayRulesSchema),
          },
          400: errorResponse("The quiet time isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await overlays.saveRules(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/overlays/order",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(overlayOrderInputSchema) },
        },
        responses: {
          200: {
            description:
              "The priority order saved: when several overlays would open at once, the first goes first. Overlays left out follow, oldest first.",
            content: json(overlayRulesSchema),
          },
          400: errorResponse("The list names an overlay that doesn't exist"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await overlays.saveOrder(
            c.get("session").user.id,
            c.req.valid("json").order,
          ),
          200,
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
              "What publishing an overlay's draft should warn about: whether a published page links to it, the pages it names that are gone, its forms' states, and whether the site reads a country header",
            content: json(overlayChecksSchema),
          },
          404: errorResponse("No such overlay"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        const [checks, header] = await Promise.all([
          overlays.checks(c.req.valid("param").pageId),
          countryHeader?.().catch(() => "") ?? Promise.resolve(""),
        ]);
        return c.json({ ...checks, countryHeader: !!header }, 200);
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
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/visitor",
        tags,
        responses: {
          200: {
            description:
              "What only the server knows about the visitor, for overlay rules (PRD 88, part B): their country from the proxy's header, whether the site reads one, whether they're signed in, and their organisation's plan and trial. Flags only, never who they are. Asked only when a rule needs one. Public.",
            content: json(siteVisitorSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        const [country, header, account] = await Promise.all([
          visitorCountry(c.req.raw.headers, countryHeader),
          countryHeader?.().catch(() => "") ?? Promise.resolve(""),
          requestSession(c, auth)
            .catch(() => null)
            .then((session) => overlays.account(session)),
        ]);
        return c.json({ country, countryHeader: !!header, ...account }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/overlays/{name}",
        tags,
        request: {
          params: z.object({ name: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "A published overlay by name, for a link to it (`#overlay-name` or `?overlay=name`) on a page that doesn't carry it (PRD 88, part B). Public; cached for a minute.",
            content: json(siteOverlaySchema),
          },
          404: errorResponse("No published overlay has that name"),
        },
      }),
      async (c) => {
        const overlay = await overlays.published(c.req.valid("param").name);
        if (!overlay)
          throw new HTTPException(404, {
            message: "No published overlay has that name",
          });
        c.header("Cache-Control", "public, max-age=60");
        return c.json(overlay, 200);
      },
    );
}
