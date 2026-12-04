import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  overlayChecksSchema,
  overlayCreateSchema,
  overlayLinkersSchema,
  overlayListSchema,
  overlayOrderInputSchema,
  overlayPauseInputSchema,
  overlayRenameInputSchema,
  overlayRenameResultSchema,
  overlayResultsCsv,
  overlayResultsSchema,
  overlayRulesSchema,
  overlaySiteRulesInputSchema,
  overlaySummarySchema,
  overlayTestResultSchema,
  siteInPlaceSchema,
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
import { expandDrafts, expandLive } from "../components/live.js";
import type { Components } from "../components/service.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import type { Overlays } from "./service.js";

const tags = ["Overlays"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const pageParam = z.object({ pageId: z.string().min(1).max(200) });
const notFound = { 404: errorResponse("No such overlay") };
const windowQuery = z.object({
  days: z.string().optional().openapi({ example: "30" }),
});

export function overlayRoutes(
  auth: Auth,
  overlays: Overlays,
  {
    countryHeader,
    components,
  }: {
    countryHeader?: CountryHeader;
    /**
     * Reusable components (PRD 78): an overlay's instances go out as plain
     * layers, the published ones by link and the drafts in a preview.
     */
    components?: Pick<Components, "live" | "drafts">;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/overlays", requireAdmin(auth));
  app.use("/admin/overlays/*", requireAdmin(auth));
  return (
    app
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
            await overlays.create(
              c.get("session").user.id,
              c.req.valid("json"),
              {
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
              },
            ),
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
            body: {
              required: true,
              content: json(overlaySiteRulesInputSchema),
            },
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
                "An overlay's draft as a page would carry it, for Preview on page, with its components' instances drawn from their drafts (PRD 78)",
              content: json(siteOverlaySchema),
            },
            404: errorResponse("No such overlay"),
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const overlay = await overlays.preview(c.req.valid("param").pageId);
          return c.json(
            components ? await expandDrafts(overlay, components) : overlay,
            200,
          );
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
      // Managing one (PRD 88, part C).
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/overlays/{pageId}/pause",
          tags,
          security: signedIn,
          request: {
            params: pageParam,
            body: { required: true, content: json(overlayPauseInputSchema) },
          },
          responses: {
            200: {
              description:
                'Paused: what opens it by itself and its teaser stop on the live site at once, without a publish. Links to it still open it, unless `links` is "off". The draft and the live copy are paused together, and neither counts as an edit.',
              content: json(overlaySummarySchema),
            },
            400: errorResponse("Its settings are broken"),
            409: errorResponse(
              "It isn't published, so there's nothing to pause",
            ),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await overlays.pause(
              c.req.valid("param").pageId,
              c.req.valid("json").links,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/overlays/{pageId}/resume",
          tags,
          security: signedIn,
          request: { params: pageParam },
          responses: {
            200: {
              description:
                "Resumed: it opens as published again, at once, without a publish",
              content: json(overlaySummarySchema),
            },
            400: errorResponse("Its settings are broken"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await overlays.resume(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/overlays/{pageId}/duplicate",
          tags,
          security: signedIn,
          request: { params: pageParam },
          responses: {
            201: {
              description:
                'A copy of its draft as a new draft overlay, "<title> (copy)", with a link name of its own. It uses the same form.',
              content: json(overlaySummarySchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { pageId } = c.req.valid("param");
          c.set("auditDetails", { from: pageId });
          return c.json(
            await overlays.duplicate(c.get("session").user.id, pageId),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/overlays/{pageId}/links",
          tags,
          security: signedIn,
          request: { params: pageParam },
          responses: {
            200: {
              description:
                "The pages, parts and other overlays whose draft or live copy links to it, for changing its link name, and under `elsewhere` the page tests and audiences' content that link to it",
              content: json(overlayLinkersSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          return c.json(
            await overlays.linkers(c.req.valid("param").pageId),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/overlays/{pageId}/name",
          tags,
          security: signedIn,
          request: {
            params: pageParam,
            body: { required: true, content: json(overlayRenameInputSchema) },
          },
          responses: {
            200: {
              description:
                "Its new link name, `#overlay-<name>`. Every draft that linked to the old name (pages, parts, other overlays and their translations) now links to the new one, as an edit by you, so each shows unpublished changes and an editor opened before it is refused; `publish` lists the live ones, whose visitors' links keep the old name until they're published. Page tests' variants and audiences' content have no publish step, so they use the new name at once; `relinked` lists them. A reusable component's published copy follows at once too (PRD 78), its draft as an edit by you, and it's in `rewritten` as \"<name> (component)\".",
              content: json(overlayRenameResultSchema),
            },
            400: errorResponse(
              "The name isn't valid (lowercase letters, numbers and dashes) or it's the same",
            ),
            409: errorResponse("Another overlay has that link name"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { pageId } = c.req.valid("param");
          const before = await overlays.summary(pageId);
          const result = await overlays.rename(
            c.get("session").user.id,
            pageId,
            c.req.valid("json").name,
          );
          c.set("auditDetails", {
            from: before.name,
            to: result.overlay.name,
            rewritten: result.rewritten.length,
            toPublish: result.publish.length,
            // The tests and audiences visitors saw change at once, by name.
            relinked: result.relinked.length,
            ...(result.relinked.length
              ? {
                  relinkedItems: result.relinked
                    .map((item) => `${item.title} (${item.kind})`)
                    .join("; ")
                    .slice(0, 500),
                }
              : {}),
          });
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/overlays/{pageId}/results",
          tags,
          security: signedIn,
          request: { params: pageParam, query: windowQuery },
          responses: {
            200: {
              description:
                "Its shows, closes, conversions and rate over the last 7, 30 or 90 UTC days (30 by default), by day and split by what opened it, page, device and source, and how it was closed. Counted as Admin → Analytics counts. Its forms are listed for their answers.",
              content: json(overlayResultsSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const days = analyticsWindowSchema.parse(c.req.valid("query").days);
          return c.json(
            await overlays.results(c.req.valid("param").pageId, days),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/overlays/{pageId}/results/export",
          tags,
          security: signedIn,
          request: { params: pageParam, query: windowQuery },
          responses: {
            200: {
              description: "Its results as CSV: one row a day, then each split",
              content: { "text/csv": { schema: z.string() } },
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const days = analyticsWindowSchema.parse(c.req.valid("query").days);
          const results = await overlays.results(
            c.req.valid("param").pageId,
            days,
          );
          const day = new Date().toISOString().slice(0, 10);
          c.header("content-type", "text/csv; charset=utf-8");
          c.header(
            "content-disposition",
            `attachment; filename="overlay-${results.name}-${days}-days-${day}.csv"`,
          );
          c.header("cache-control", "no-store");
          return c.body(overlayResultsCsv(results), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/overlays/{pageId}/test",
          tags,
          security: signedIn,
          request: { params: pageParam },
          responses: {
            201: {
              description:
                'A draft split test of its content: the original and a copy to change, with the goal "Acted on this overlay". Publish the overlay and start the test from Experiments.',
              content: json(overlayTestResultSchema),
            },
            409: errorResponse("It's empty or it has a split test already"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const result = await overlays.test(
            c.get("session").user.id,
            c.req.valid("param").pageId,
          );
          c.set("auditDetails", { experimentId: result.experiment.id });
          // The test is in Experiments' own history too.
          c.set("auditAlso", [
            {
              action: "experiment.created",
              targetType: "experiment",
              targetId: result.experiment.id,
              targetLabel: result.experiment.name,
              details: { kind: "block", for: "overlay" },
            },
          ]);
          return c.json(result, 201);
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
                "What only the server knows about the visitor, for overlay rules (PRD 88, part B): their country from the proxy's header, whether the site reads one, whether they're signed in, and their organisation's plan and trial; whether they've ordered from the store, and the order total that ships free where they are (PRD 95, part C). Flags only, never who they are. Asked only when a rule needs one. Public.",
              content: json(siteVisitorSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const [country, header, session] = await Promise.all([
            visitorCountry(c.req.raw.headers, countryHeader),
            countryHeader?.().catch(() => "") ?? Promise.resolve(""),
            requestSession(c, auth).catch(() => null),
          ]);
          const [account, shopper] = await Promise.all([
            overlays.account(session),
            overlays.shopper(session?.user ?? null, country),
          ]);
          return c.json(
            { country, countryHeader: !!header, ...account, ...shopper },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/site/overlays/{name}",
          tags,
          request: {
            params: z.object({ name: z.string().min(1).max(200) }),
            query: z.object({
              language: z
                .string()
                .max(10)
                .optional()
                .openapi({ example: "fr" }),
            }),
          },
          responses: {
            200: {
              description:
                "A published overlay by name, for a link to it (`#overlay-name` or `?overlay=name`) on a page that doesn't carry it (PRD 88, part B). With `language`, its published translation when it has one (PRD 88, part C). Instances of components in it come as their published layers (PRD 78). Public; cached for a minute.",
              content: json(siteOverlaySchema),
            },
            404: errorResponse("No published overlay has that name"),
          },
        }),
        async (c) => {
          const overlay = await overlays.published(
            c.req.valid("param").name,
            c.req.valid("query").language,
          );
          if (!overlay)
            throw new HTTPException(404, {
              message: "No published overlay has that name",
            });
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            components ? await expandLive(overlay, components) : overlay,
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/site/in-place",
          tags,
          request: {
            query: z.object({
              path: z
                .string()
                .min(1)
                .max(300)
                .regex(/^\//, "Give an address on this site, like /docs/forms")
                .openapi({ example: "/docs/forms" }),
              language: z
                .string()
                .max(10)
                .optional()
                .openapi({ example: "fr" }),
            }),
          },
          responses: {
            200: {
              description:
                "The in-place overlays (PRD 95) set for an address the site's own pages don't answer, like a doc or an answer (PRD 106), highest priority first. With `language`, their published translations. Public; cached for a minute.",
              content: json(siteInPlaceSchema),
            },
          },
        }),
        async (c) => {
          const { path, language } = c.req.valid("query");
          const inPlace = await overlays.inPlaceAt(path, language);
          c.header("Cache-Control", "public, max-age=60");
          return c.json({ inPlace }, 200);
        },
      )
  );
}
