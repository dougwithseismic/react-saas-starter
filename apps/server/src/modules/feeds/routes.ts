import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  eventPlatformSettingsInputSchema,
  eventPlatformStatusSchema,
  eventPlatforms,
  type FeedFormat,
  feedCategoriesInputSchema,
  feedCategoriesSchema,
  feedDetailSchema,
  feedInputSchema,
  feedProductDetailsSchema,
  feedProductSchema,
  feedSchema,
  feedUpdateSchema,
  type MetaEvents,
  merchantStatusSchema,
  metaEventsSchema,
  metaPixelEventSchema,
  metaPixelSchema,
  metaSettingsInputSchema,
  metaStatusSchema,
  metaTrackSchema,
  opensAdmin,
  type TrackingProxyStatus,
} from "@repo/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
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
import { parseGaClientId } from "./person.js";
import type { Feeds } from "./service.js";

const tags = ["Store"];
const feedParams = z.object({ feedId: z.string().min(1).max(100) });
const productParams = z.object({ productId: z.string().min(1).max(100) });
const platformParams = z.object({ platform: z.enum(eventPlatforms) });
const noStore = "private, no-store";
const unauthorised = errorResponse("Sign in to continue");
const forbidden = errorResponse("Only admins can open the admin panel");
/** Only an admin reads a feed's private address; a viewer's is masked. */
const reveal = (c: Context<AppEnv>) => ({
  reveal: c.get("session").user.role === "admin",
});

/** Who sent a browser event, as the platforms' events need them. */
export async function visitorOf(
  c: Context<AppEnv>,
  auth: Auth,
): Promise<MetaVisitor> {
  const userAgent = c.req.header("user-agent") ?? null;
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  const staff =
    opensAdmin(session?.user.role) || Boolean(session?.session.impersonatedBy);
  return {
    // Meta needs a yes the opt-in banner asked for, not only "not refused".
    tracked: c.get("marketing") === true,
    ignored: staff || isBot(userAgent),
    ip: c.req.header(CLIENT_IP_HEADER) ?? null,
    userAgent,
    fbp: getCookie(c, "_fbp") || null,
    fbc: getCookie(c, "_fbc") || null,
    // Pinterest's, TikTok's, and Google's click/client ids, kept by the browser after consent.
    epik: getCookie(c, "_epik")?.slice(0, 500) || null,
    ttclid: getCookie(c, "_ttclid")?.slice(0, 500) || null,
    gclid: getCookie(c, "_gclid")?.slice(0, 500) || null,
    gaClientId: parseGaClientId(getCookie(c, "_ga")),
    visitorId: visitorId(c.req.header("cookie")),
    email: session?.user.email ?? null,
  };
}

/**
 * Admin → Store → Feeds (PRD 103, parts A and C2): feeds, their health and
 * preview, what feeds need from products and categories, and the event
 * settings for Meta, Pinterest and TikTok. Plus the browser's side of the
 * events: Meta's pixel id, and what the browser saw.
 */
export function feedRoutes(
  auth: Auth,
  feeds: Feeds,
  meta: MetaEventsService,
  options: { proxy?: TrackingProxyStatus } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of [
    "/admin/store/feeds",
    "/admin/store/feeds/*",
    "/admin/store/feed-products/*",
    "/admin/store/feed-categories",
    "/admin/store/meta",
    "/admin/store/meta/*",
  ])
    app.use(path, requireAdmin(auth));
  // Who fetched a feed is a browser's own string: dropped for a read-only
  // account, as every user agent is (PRD 114).
  app.use(
    "/admin/store/feeds/:feedId",
    maskedJson((body: { fetches?: { userAgent: string }[] }) =>
      body.fetches
        ? {
            ...body,
            fetches: body.fetches.map((each) => ({ ...each, userAgent: "" })),
          }
        : body,
    ),
  );
  // Meta's answer to a failed event can quote the shopper's address, and a
  // purchase's event id holds its Stripe checkout session's id, which opens
  // the order's page after checkout, license keys and all.
  app.use(
    "/admin/store/meta",
    maskedJson((body: MetaEvents, privacy) => ({
      ...body,
      events: body.events.map((event) => ({
        ...event,
        eventId: event.eventId.replace(
          /cs_\w+/g,
          (id) => `cs_…${id.slice(-4)}`,
        ),
        lastError: privacy.emailsIn(event.lastError),
      })),
    })),
  );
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
              "Every feed, with its destination, its private addresses (masked for a viewer), last build and counts; whether Meta's ids are set (never the token), the cookie banner's mode Meta depends on, and whether pushing to Meta's catalogue and to Google's Merchant API is available",
            content: json(
              z.object({
                feeds: z.array(feedSchema),
                meta: metaStatusSchema,
                merchant: merchantStatusSchema,
              }),
            ),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const [list, status] = await Promise.all([
          feeds.list(reveal(c)),
          meta.status(),
        ]);
        return c.json(
          { feeds: list, meta: status, merchant: feeds.merchant },
          200,
        );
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
              "A new feed for one destination (Meta, Google Merchant Center, Pinterest or TikTok) at a new private address, built at once, in that destination's format and fields. Digital products stay out until opted in, and never go to Google. Only a Meta feed (to Meta's catalogue) or a Google feed (through the Merchant API) sends its changes, and only when `push` is given.",
            content: json(feedSchema),
          },
          400: errorResponse(
            "Only Meta's and Google's feeds send their changes",
          ),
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
              "A feed's health: every product's place in it (in, held back with its destination's reason, or left out by a rule), the first rows as its destination reads them, when it was fetched, and whether a build is under way",
            content: json(feedDetailSchema),
          },
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(
          await feeds.get(c.req.valid("param").feedId, reveal(c)),
          200,
        );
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
            description:
              "Changed and built again. A new destination keeps the address; a feed leaving Meta or Google drops its push state.",
            content: json(feedSchema),
          },
          400: errorResponse(
            "Only Meta's and Google's feeds send their changes",
          ),
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
          409: errorResponse(
            "Switch sending off first: a feed sending its changes to Meta or Google can't change destination",
          ),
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
              "A new private address; the old one answers 404 from now on, so paste the new one where the platform fetches it (Commerce Manager, Merchant Center, Pinterest or TikTok)",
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
        method: "post",
        path: "/admin/store/feeds/{feedId}/push",
        tags,
        security: signedIn,
        request: { params: feedParams },
        responses: {
          200: {
            description:
              "Sends the feed's changes again after it stopped: once Meta's or Google's refusal is fixed, or with the large archive (Meta) or removal (Google) it held checked and agreed to (that many rows, for the next push). An admin's call only; no agent tool does this.",
            content: json(feedSchema),
          },
          400: errorResponse(
            "Only Meta's and Google's feeds send their changes",
          ),
          401: unauthorised,
          403: forbidden,
          404: errorResponse("No such feed"),
          409: errorResponse("The feed isn't waiting for anyone"),
        },
      }),
      async (c) =>
        c.json(await feeds.resumePush(c.req.valid("param").feedId), 200),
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
            description: "Saved; the feeds build again in the background",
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
            description:
              "Saved (empty takes one off); the feeds build again in the background",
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
              "Whether Meta's pixel, Conversions API and catalogue, Pinterest's Conversions API and TikTok's Events API are connected (by which variables are set, never their values), their test codes, Limited Data Use, each platform's counts and pause, and the last 50 events with their platform and status",
            content: json(metaEventsSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const list = await meta.list();
        return c.json(
          options.proxy ? { ...list, proxy: options.proxy } : list,
          200,
        );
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
        method: "post",
        path: "/admin/store/meta/resume",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Sends the waiting events now, after Meta refused the token and sending paused (it resumes on its own when the pause runs out or the token changes). Nothing was lost while it waited.",
            content: json(metaStatusSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) => c.json(await meta.resume(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/meta/platforms/{platform}",
        tags,
        security: signedIn,
        request: {
          params: platformParams,
          body: {
            required: true,
            content: json(eventPlatformSettingsInputSchema),
          },
        },
        responses: {
          200: {
            description:
              "Saved. TikTok's test event code shows new events in its Events Manager's test events; Pinterest's \"test\" checks events without counting them. Take it off when you're done.",
            content: json(eventPlatformStatusSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) =>
        c.json(
          await meta.savePlatform(
            c.get("session").user.id,
            c.req.valid("param").platform,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/store/meta/platforms/{platform}/resume",
        tags,
        security: signedIn,
        request: { params: platformParams },
        responses: {
          200: {
            description:
              "Sends Pinterest's or TikTok's waiting events now, after it refused the token and sending paused (it resumes on its own when the pause runs out or the token changes). Nothing was lost while it waited.",
            content: json(eventPlatformStatusSchema),
          },
          401: unauthorised,
          403: forbidden,
        },
      }),
      async (c) =>
        c.json(await meta.resumePlatform(c.req.valid("param").platform), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/store/meta/pixel",
        tags,
        responses: {
          200: {
            description:
              "Meta's pixel id (null while it isn't set, or while the cookie banner isn't set to ask for consent), Limited Data Use, and whether Pinterest's or TikTok's server events want the browser's events. The pixel loads, and events go, only after the visitor says yes.",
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
              "What Meta's pixel sends for what the browser saw, worked out on the server, with each connected platform's server copy (Meta, Pinterest, TikTok) queued under the same event id; null when the pixel sends nothing (no yes to the opt-in cookie banner, a bot, the site's staff, Meta's pixel not set up, or nothing found). Purchase is never asked for here.",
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
 * The feed files at /feeds/<id>/<token>.xml, .csv or .tsv (the ones the
 * feed's destination reads), read from the last build. A wrong token, an
 * old one, another format, or no feed answers the same 404.
 */
const contentTypes: Record<FeedFormat, string> = {
  xml: "application/xml; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
};

export function feedFileRoutes(feeds: Feeds) {
  return new Hono<AppEnv>().get("/feeds/:feedId/:file", async (c) => {
    const match = /^([0-9a-f]{32})\.(xml|csv|tsv)$/.exec(c.req.param("file"));
    const format = match?.[2] as FeedFormat | undefined;
    const body =
      match && format
        ? await feeds.serve(
            c.req.param("feedId"),
            match[1] ?? "",
            format,
            c.req.header("user-agent") ?? "",
          )
        : null;
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Referrer-Policy", "no-referrer");
    if (body === null || !format) return c.text("Not found", 404);
    c.header("Content-Type", contentTypes[format]);
    return c.body(body, 200);
  });
}
