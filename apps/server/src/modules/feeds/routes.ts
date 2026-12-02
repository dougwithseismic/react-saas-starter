import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  feedCategoriesInputSchema,
  feedCategoriesSchema,
  feedDetailSchema,
  feedInputSchema,
  feedProductDetailsSchema,
  feedProductSchema,
  feedSchema,
  feedUpdateSchema,
  metaEventsSchema,
  metaPixelEventSchema,
  metaPixelSchema,
  metaSettingsInputSchema,
  metaStatusSchema,
  metaTrackSchema,
  opensAdmin,
} from "@repo/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { isBot, visitorId } from "../experiments/visitor.js";
import type { MetaEventsService, MetaVisitor } from "./events.js";
import type { Feeds } from "./service.js";

const tags = ["Store"];
const feedParams = z.object({ feedId: z.string().min(1).max(100) });
const productParams = z.object({ productId: z.string().min(1).max(100) });
const noStore = "private, no-store";
const unauthorised = errorResponse("Sign in to continue");
const forbidden = errorResponse("Only admins can open the admin panel");

/** Who sent a browser event, as Meta's events need them. */
async function visitorOf(c: Context<AppEnv>, auth: Auth): Promise<MetaVisitor> {
  const userAgent = c.req.header("user-agent") ?? null;
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  const staff =
    opensAdmin(session?.user.role) || Boolean(session?.session.impersonatedBy);
  return {
    tracked: !c.get("untracked"),
    ignored: staff || isBot(userAgent),
    ip: c.req.header(CLIENT_IP_HEADER) ?? null,
    userAgent,
    fbp: getCookie(c, "_fbp") || null,
    fbc: getCookie(c, "_fbc") || null,
    visitorId: visitorId(c.req.header("cookie")),
    email: session?.user.email ?? null,
  };
}

/**
 * Admin → Store → Feeds (PRD 103, part A): feeds, their health and preview,
 * what feeds need from products and categories, and Meta's event settings.
 * Plus the browser's side of Meta's events: the pixel's id, and what it saw.
 */
export function feedRoutes(auth: Auth, feeds: Feeds, meta: MetaEventsService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of [
    "/admin/store/feeds",
    "/admin/store/feeds/*",
    "/admin/store/feed-products/*",
    "/admin/store/feed-categories",
    "/admin/store/meta",
  ])
    app.use(path, requireAdmin(auth));
  // A visitor's events: plenty for real browsing, not for a flood.
  app.use("/store/meta/events", rateLimit({ limit: 60, windowMs: 60_000 }));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/feeds",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every feed, with its private addresses, last build and counts; whether Meta's ids are set (never the token); and whether pushing to Meta's catalogue is available",
            content: json(
              z.object({
                feeds: z.array(feedSchema),
                meta: metaStatusSchema,
              }),
            ),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const [list, status] = await Promise.all([feeds.list(), meta.status()]);
        return c.json({ feeds: list, meta: status }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/store/feeds",
        tags,
        security: signedIn,
        request: { body: { required: true, content: json(feedInputSchema) } },
        responses: {
          201: {
            description:
              "A new feed at a new private address, built at once. Digital products stay out until opted in.",
            content: json(feedSchema),
          },
          401: unauthorised,
          403: forbidden,
          409: errorResponse("The store has as many feeds as it can"),
        },
      }),
      async (c) =>
        c.json(
          await feeds.create(c.get("session").user.id, c.req.valid("json")),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/feeds/{feedId}",
        tags,
        security: signedIn,
        request: { params: feedParams },
        responses: {
          200: {
            description:
              "A feed's health: every product's place in it (in, held back with why, or left out by a rule), the first rows as Meta sees them, and when it was fetched",
            content: json(feedDetailSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await feeds.get(c.req.valid("param").feedId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/feeds/{feedId}",
        tags,
        security: signedIn,
        request: {
          params: feedParams,
          body: { required: true, content: json(feedUpdateSchema) },
        },
        responses: {
          200: {
            description: "Changed and built again",
            content: json(feedSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
        },
      }),
      async (c) =>
        c.json(
          await feeds.update(
            c.get("session").user.id,
            c.req.valid("param").feedId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/store/feeds/{feedId}",
        tags,
        security: signedIn,
        request: { params: feedParams },
        responses: {
          200: {
            description: "Deleted; its address stops working",
            content: json(z.object({ id: z.string(), name: z.string() })),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
        },
      }),
      async (c) => c.json(await feeds.remove(c.req.valid("param").feedId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/store/feeds/{feedId}/token",
        tags,
        security: signedIn,
        request: { params: feedParams },
        responses: {
          200: {
            description:
              "A new private address; the old one answers 404 from now on, so paste the new one into Commerce Manager",
            content: json(feedSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
        },
      }),
      async (c) =>
        c.json(
          await feeds.rotate(
            c.get("session").user.id,
            c.req.valid("param").feedId,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/feed-products/{productId}",
        tags,
        security: signedIn,
        request: { params: productParams },
        responses: {
          200: {
            description:
              "What feeds need from a product: brand, condition, gender and age group, Google category, identifiers per variant, its own templates and a digital product's opt-in",
            content: json(feedProductSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such product"),
        },
      }),
      async (c) =>
        c.json(await feeds.product(c.req.valid("param").productId), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/feed-products/{productId}",
        tags,
        security: signedIn,
        request: {
          params: productParams,
          body: { required: true, content: json(feedProductDetailsSchema) },
        },
        responses: {
          200: {
            description: "Saved; the feeds build again",
            content: json(feedProductSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such product"),
        },
      }),
      async (c) =>
        c.json(
          await feeds.saveProduct(
            c.req.valid("param").productId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/feed-categories",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Each store category's Google product category, which its products (and the categories under it) inherit",
            content: json(feedCategoriesSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => c.json(await feeds.categories(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/feed-categories",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(feedCategoriesInputSchema) },
        },
        responses: {
          200: {
            description: "Saved (empty takes one off); the feeds build again",
            content: json(feedCategoriesSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => c.json(await feeds.saveCategories(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/meta",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Whether the pixel, the Conversions API and the catalogue are connected (by which variables are set, never their values), the test-event code, Limited Data Use, and the last 50 events with their status",
            content: json(metaEventsSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await meta.list(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/meta",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(metaSettingsInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saved. With a test-event code, new events show in Events Manager → Test events (and still count): take it off when you're done.",
            content: json(metaStatusSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) =>
        c.json(
          await meta.saveSettings(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/store/meta/pixel",
        tags,
        responses: {
          200: {
            description:
              "Meta's pixel id (null while it isn't set) and Limited Data Use. The pixel loads only after the visitor consents.",
            content: json(metaPixelSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "public, max-age=300");
        return c.json(await meta.pixel(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/store/meta/events",
        tags,
        request: { body: { required: true, content: json(metaTrackSchema) } },
        responses: {
          200: {
            description:
              "What the pixel sends for what the browser saw, worked out on the server, with the server's copy queued under the same event id; null when nothing is sent (no consent, a bot, the site's staff, Meta not set up, or nothing found). Purchase is never asked for here.",
            content: json(metaPixelEventSchema),
          },
          429: errorResponse("Too many events"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(
          await meta.track(c.req.valid("json"), await visitorOf(c, auth)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/store/meta/purchase",
        tags,
        request: {
          query: z.object({ session: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "The pixel's Purchase for a checkout session, only once Stripe's webhook has marked its order paid (the server sends its own copy from the webhook); null otherwise",
            content: json(metaPixelEventSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(
          await meta.purchasePixel(
            c.req.valid("query").session,
            await visitorOf(c, auth),
          ),
          200,
        );
      },
    );
}

/**
 * The feed files at /feeds/<id>/<token>.xml or .csv, read from the last
 * build. A wrong token, an old one, or no feed answers the same 404.
 */
export function feedFileRoutes(feeds: Feeds) {
  return new Hono<AppEnv>().get("/feeds/:feedId/:file", async (c) => {
    const match = /^([0-9a-f]{32})\.(xml|csv)$/.exec(c.req.param("file"));
    const body = match
      ? await feeds.serve(
          c.req.param("feedId"),
          match[1] ?? "",
          match[2] === "csv" ? "csv" : "xml",
          c.req.header("user-agent") ?? "",
        )
      : null;
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Referrer-Policy", "no-referrer");
    if (body === null) return c.text("Not found", 404);
    c.header(
      "Content-Type",
      match?.[2] === "csv"
        ? "text/csv; charset=utf-8"
        : "application/xml; charset=utf-8",
    );
    return c.body(body, 200);
  });
}
