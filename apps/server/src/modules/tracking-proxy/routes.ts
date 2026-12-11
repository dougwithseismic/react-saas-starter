/*
 * First-party tracking reverse proxy routes (PRD 162, part C), mounted under
 * `/api` so every endpoint is served on the site's own origin at `/api/t/*`:
 *
 * - `GET  /api/t/config`   — public tag/proxy availability flags
 * - `POST /api/t/collect`  — first-party server conversion collector (non-adblockable)
 * - `GET  /api/t/gtm.js`   — first-party GTM (or sGTM) container script proxy
 * - `GET  /api/t/gtag.js`  — first-party GA4 gtag.js script proxy
 * - `ALL  /api/t/ph/*`     — strict allowlisted PostHog reverse proxy
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  metaPixelEventSchema,
  metaTrackSchema,
  trackingConfigSchema,
} from "@repo/contracts";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { MetaEventsService } from "../feeds/events.js";
import { visitorOf } from "../feeds/routes.js";
import {
  gtagScriptUpstreamUrl,
  gtmScriptUpstreamUrl,
  isPosthogIngestPath,
  normalizePosthogPath,
  type ProxyEnv,
  posthogUpstreamUrl,
  proxyTimeoutSignal,
  sanitizeUpstreamHeaders,
  trackingConfig,
} from "./proxy.js";

const tags = ["Tracking"];
const noStore = "private, no-store";
const scriptCache = "public, max-age=900";

export type TrackingProxyDeps = {
  env: ProxyEnv;
  auth: Auth;
  meta: Pick<MetaEventsService, "track">;
  logger?: Pick<Logger, "warn">;
  fetch?: typeof fetch;
};

export function trackingProxyRoutes({
  env,
  auth,
  meta,
  logger,
  fetch: fetchImpl = fetch,
}: TrackingProxyDeps) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });

  app.use("/t/collect", rateLimit({ limit: 60, windowMs: 60_000 }));
  app.use("/t/gtm.js", rateLimit({ limit: 120, windowMs: 60_000 }));
  app.use("/t/gtag.js", rateLimit({ limit: 120, windowMs: 60_000 }));
  app.use("/t/ph/*", rateLimit({ limit: 240, windowMs: 60_000 }));

  app
    .openapi(
      createRoute({
        method: "get",
        path: "/t/config",
        tags,
        responses: {
          200: {
            description:
              "Public first-party tracking proxy flags (GTM, GA4, PostHog proxy) — never exposes server secrets.",
            content: json(trackingConfigSchema),
          },
        },
      }),
      (c) => {
        c.header("Cache-Control", "public, max-age=300");
        return c.json(trackingConfig(env), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/t/collect",
        tags,
        request: { body: { required: true, content: json(metaTrackSchema) } },
        responses: {
          200: {
            description:
              "First-party conversion collection endpoint: queues server-side events for all connected ad/analytics platforms (Meta CAPI, Pinterest CAPI, TikTok Events API, GA4 Measurement Protocol, Server-Side GTM) with shared event_id deduplication.",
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
    );

  // First-party GTM / sGTM container script proxy.
  app.get("/t/gtm.js", async (c) => {
    const upstream = gtmScriptUpstreamUrl(env);
    if (!upstream) return c.text("Not found", 404);
    try {
      const response = await fetchImpl(upstream, {
        method: "GET",
        headers: {
          Accept: "application/javascript, */*;q=0.1",
          ...(c.req.header("user-agent")
            ? { "User-Agent": c.req.header("user-agent") as string }
            : {}),
        },
        signal: proxyTimeoutSignal(),
      });
      if (!response.ok) {
        logger?.warn(
          { status: response.status, upstream: "gtm" },
          "First-party GTM script proxy returned non-2xx",
        );
        return c.text("Bad gateway", 502);
      }
      const script = await response.text();
      return c.body(script, 200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": scriptCache,
        "X-Content-Type-Options": "nosniff",
      });
    } catch (error) {
      logger?.warn(
        { error, upstream: "gtm" },
        "First-party GTM script proxy failed",
      );
      return c.text("Bad gateway", 502);
    }
  });

  // First-party GA4 gtag.js script proxy.
  app.get("/t/gtag.js", async (c) => {
    const upstream = gtagScriptUpstreamUrl(env);
    if (!upstream) return c.text("Not found", 404);
    try {
      const response = await fetchImpl(upstream, {
        method: "GET",
        headers: {
          Accept: "application/javascript, */*;q=0.1",
          ...(c.req.header("user-agent")
            ? { "User-Agent": c.req.header("user-agent") as string }
            : {}),
        },
        signal: proxyTimeoutSignal(),
      });
      if (!response.ok) {
        logger?.warn(
          { status: response.status, upstream: "gtag" },
          "First-party gtag.js proxy returned non-2xx",
        );
        return c.text("Bad gateway", 502);
      }
      const script = await response.text();
      return c.body(script, 200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": scriptCache,
        "X-Content-Type-Options": "nosniff",
      });
    } catch (error) {
      logger?.warn(
        { error, upstream: "gtag" },
        "First-party gtag.js proxy failed",
      );
      return c.text("Bad gateway", 502);
    }
  });

  // Strict allowlisted first-party PostHog reverse proxy.
  app.all("/t/ph/*", async (c) => {
    if (!env.POSTHOG_PROJECT_KEY) return c.text("Not found", 404);
    const method = c.req.method.toUpperCase();
    if (method !== "GET" && method !== "POST") {
      return c.text("Method not allowed", 405);
    }
    const reqUrl = new URL(c.req.url);
    const marker = "/t/ph";
    const idx = reqUrl.pathname.indexOf(marker);
    const tail = idx >= 0 ? reqUrl.pathname.slice(idx + marker.length) : "";
    const allowedPath = normalizePosthogPath(tail);
    if (!allowedPath) return c.text("Not found", 404);

    // Server-side cookie consent gate on PostHog event ingestion paths.
    if (isPosthogIngestPath(allowedPath) && c.get("untracked") === true) {
      return c.body(null, 204);
    }

    const upstream = posthogUpstreamUrl(env, allowedPath, reqUrl.search);
    const headers = sanitizeUpstreamHeaders(
      c.req.raw.headers,
      c.req.header(CLIENT_IP_HEADER) ?? null,
    );
    try {
      const body = method === "POST" ? await c.req.arrayBuffer() : undefined;
      const response = await fetchImpl(upstream, {
        method,
        headers,
        body: body && body.byteLength > 0 ? body : undefined,
        signal: proxyTimeoutSignal(),
      });
      const outHeaders: Record<string, string> = {
        "X-Content-Type-Options": "nosniff",
      };
      const contentType = response.headers.get("content-type");
      if (contentType) outHeaders["Content-Type"] = contentType;
      const cacheControl = response.headers.get("cache-control");
      if (cacheControl) outHeaders["Cache-Control"] = cacheControl;
      if (response.status === 204) {
        return c.body(null, 204, outHeaders);
      }
      const payload = await response.arrayBuffer();
      return new Response(payload, {
        status: response.status,
        headers: outHeaders,
      });
    } catch (error) {
      logger?.warn(
        { error, upstream: "posthog", path: allowedPath },
        "First-party PostHog proxy failed",
      );
      return c.text("Bad gateway", 502);
    }
  });

  return app;
}
