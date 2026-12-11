import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "../../src/lib/context.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import type { MetaEventsService } from "../../src/modules/feeds/events.js";
import {
  gtagScriptUpstreamUrl,
  gtmScriptUpstreamUrl,
  normalizePosthogPath,
  type ProxyEnv,
  posthogUpstreamUrl,
  sanitizeUpstreamHeaders,
  trackingConfig,
  trackingProxyStatus,
} from "../../src/modules/tracking-proxy/proxy.js";
import { trackingProxyRoutes } from "../../src/modules/tracking-proxy/routes.js";

const fakeAuth = {
  api: {
    getSession: async () => null,
  },
} as unknown as Auth;

function makeApp(
  env: ProxyEnv,
  options: {
    fetch?: typeof fetch;
    untracked?: boolean;
    marketing?: boolean;
    onTrack?: (input: unknown, visitor: unknown) => unknown;
  } = {},
) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("untracked", options.untracked ?? false);
    c.set("marketing", options.marketing ?? true);
    await next();
  });
  const meta: Pick<MetaEventsService, "track"> = {
    track: async (input, visitor) => {
      const result = options.onTrack?.(input, visitor);
      return (result ?? null) as Awaited<
        ReturnType<MetaEventsService["track"]>
      >;
    },
  };
  app.route(
    "/api",
    trackingProxyRoutes({
      env,
      auth: fakeAuth,
      meta,
      fetch: options.fetch,
    }),
  );
  return app;
}

describe("tracking-proxy helpers (PRD 162C)", () => {
  it("strictly allowlists PostHog paths and blocks traversal / arbitrary endpoints", () => {
    assert.equal(normalizePosthogPath("/e"), "/e");
    assert.equal(normalizePosthogPath("/e/"), "/e/");
    assert.equal(normalizePosthogPath("/batch/"), "/batch/");
    assert.equal(normalizePosthogPath("/capture"), "/capture");
    assert.equal(normalizePosthogPath("/decide/"), "/decide/");
    assert.equal(normalizePosthogPath("/flags/"), "/flags/");
    assert.equal(normalizePosthogPath("/static/array.js"), "/static/array.js");
    assert.equal(
      normalizePosthogPath("/array/phc_TestKey1234/config.js"),
      "/array/phc_TestKey1234/config.js",
    );

    assert.equal(normalizePosthogPath(""), null);
    assert.equal(normalizePosthogPath("/admin"), null);
    assert.equal(normalizePosthogPath("/api/projects/1"), null);
    assert.equal(normalizePosthogPath("/../etc/passwd"), null);
    assert.equal(normalizePosthogPath("/e/%2e%2e/secret"), null);
    assert.equal(normalizePosthogPath("/e%2f.."), null);
    assert.equal(normalizePosthogPath("//evil.example/e"), null);
    assert.equal(normalizePosthogPath("/e\\foo"), null);
    assert.equal(
      normalizePosthogPath("/array/phc_TestKey1234/other.html"),
      null,
    );
  });

  it("resolves PostHog upstream origins including US/EU asset CDNs", () => {
    assert.equal(
      posthogUpstreamUrl({}, "/e/", "?ip=1"),
      "https://us.i.posthog.com/e/?ip=1",
    );
    assert.equal(
      posthogUpstreamUrl({}, "/static/array.js", ""),
      "https://us-assets.i.posthog.com/static/array.js",
    );
    assert.equal(
      posthogUpstreamUrl(
        { POSTHOG_HOST: "https://eu.i.posthog.com" },
        "/array/phc_12345/config.js",
        "",
      ),
      "https://eu-assets.i.posthog.com/array/phc_12345/config.js",
    );
    assert.equal(
      posthogUpstreamUrl(
        { POSTHOG_HOST: "https://ph.custom.example" },
        "/static/array.js",
        "",
      ),
      "https://ph.custom.example/static/array.js",
    );
  });

  it("derives GTM and gtag script URLs from validated env vars only", () => {
    assert.equal(gtmScriptUpstreamUrl({}), null);
    assert.equal(
      gtmScriptUpstreamUrl({ GTM_CONTAINER_ID: "GTM-ABC123" }),
      "https://www.googletagmanager.com/gtm.js?id=GTM-ABC123",
    );
    assert.equal(
      gtmScriptUpstreamUrl({
        GTM_CONTAINER_ID: "GTM-ABC123",
        SGTM_ENDPOINT: "https://metrics.acme.com/g/collect",
      }),
      "https://metrics.acme.com/gtm.js?id=GTM-ABC123",
    );
    assert.equal(gtagScriptUpstreamUrl({}), null);
    assert.equal(
      gtagScriptUpstreamUrl({ GA4_MEASUREMENT_ID: "G-1234567890" }),
      "https://www.googletagmanager.com/gtag/js?id=G-1234567890",
    );
  });

  it("strips cookies, Authorization, and host headers before forwarding upstream", () => {
    const headers = sanitizeUpstreamHeaders(
      new Headers({
        "content-type": "application/json",
        "user-agent": "StarterTest/1.0",
        cookie: "__Secure-better-auth.session_token=secret123",
        authorization: "Bearer topsecret",
        host: "starter.withseismic.com",
        "x-forwarded-host": "internal.railway.internal",
      }),
      "203.0.113.5",
    );
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("user-agent"), "StarterTest/1.0");
    assert.equal(headers.get("x-forwarded-for"), "203.0.113.5");
    assert.equal(headers.get("cookie"), null);
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("host"), null);
    assert.equal(headers.get("x-forwarded-host"), null);
  });

  it("reports config and admin proxy status cleanly", () => {
    assert.deepEqual(trackingConfig({}), {
      gtm: false,
      ga4: false,
      ga4Id: null,
      gtmScriptUrl: null,
      gtagScriptUrl: null,
      posthogProxy: false,
    });
    assert.deepEqual(
      trackingProxyStatus({
        POSTHOG_PROJECT_KEY: "phc_test",
        POSTHOG_HOST: "https://eu.i.posthog.com",
        GTM_CONTAINER_ID: "GTM-XYZ999",
        GA4_MEASUREMENT_ID: "G-TEST1234",
        SGTM_ENDPOINT: "https://t.example.com/collect",
      }),
      {
        collectPath: "/api/t/collect",
        posthog: true,
        posthogHost: "https://eu.i.posthog.com",
        gtm: true,
        ga4: true,
        sgtmScriptProxy: true,
      },
    );
  });
});

describe("tracking-proxy HTTP routes (PRD 162C)", () => {
  it("serves /api/t/config and 404s unconfigured script & PostHog proxies", async () => {
    const app = makeApp({});
    const configRes = await app.request("/api/t/config");
    assert.equal(configRes.status, 200);
    assert.deepEqual(await configRes.json(), {
      gtm: false,
      ga4: false,
      ga4Id: null,
      gtmScriptUrl: null,
      gtagScriptUrl: null,
      posthogProxy: false,
    });

    assert.equal((await app.request("/api/t/gtm.js")).status, 404);
    assert.equal((await app.request("/api/t/gtag.js")).status, 404);
    assert.equal(
      (await app.request("/api/t/ph/e", { method: "POST" })).status,
      404,
    );
  });

  it("proxies /api/t/gtm.js and /api/t/gtag.js with JS headers and clean 502 on upstream failure", async () => {
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("gtm.js")) {
        return new Response("/* gtm */", { status: 200 });
      }
      return new Response("upstream error", { status: 503 });
    };
    const app = makeApp(
      {
        GTM_CONTAINER_ID: "GTM-TEST123",
        GA4_MEASUREMENT_ID: "G-TEST1234",
      },
      { fetch: fakeFetch },
    );

    const gtm = await app.request("/api/t/gtm.js");
    assert.equal(gtm.status, 200);
    assert.equal(
      gtm.headers.get("content-type"),
      "application/javascript; charset=utf-8",
    );
    assert.equal(gtm.headers.get("cache-control"), "public, max-age=900");
    assert.equal(await gtm.text(), "/* gtm */");

    const gtag = await app.request("/api/t/gtag.js");
    assert.equal(gtag.status, 502);
    assert.deepEqual(calls, [
      "https://www.googletagmanager.com/gtm.js?id=GTM-TEST123",
      "https://www.googletagmanager.com/gtag/js?id=G-TEST1234",
    ]);
  });

  it("enforces allowlist, strips cookies, and enforces consent on /api/t/ph/*", async () => {
    const received: { url: string; headers: Headers; body: string }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const body = init?.body
        ? new TextDecoder().decode(init.body as ArrayBuffer)
        : "";
      received.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body,
      });
      return new Response(JSON.stringify({ status: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const trackedApp = makeApp(
      { POSTHOG_PROJECT_KEY: "phc_live_key" },
      { fetch: fakeFetch, untracked: false },
    );
    const ok = await trackedApp.request("/api/t/ph/e/?ip=1", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "better-auth.session_token=must-not-leak",
        authorization: "Bearer must-not-leak",
      },
      body: JSON.stringify({ event: "page_viewed" }),
    });
    assert.equal(ok.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0]?.url, "https://us.i.posthog.com/e/?ip=1");
    assert.equal(received[0]?.headers.get("cookie"), null);
    assert.equal(received[0]?.headers.get("authorization"), null);
    assert.equal(received[0]?.body, '{"event":"page_viewed"}');

    // Disallowed path and traversal return 404 without touching upstream.
    assert.equal(
      (await trackedApp.request("/api/t/ph/admin", { method: "GET" })).status,
      404,
    );
    assert.equal(
      (await trackedApp.request("/api/t/ph/%2e%2e/secret", { method: "GET" }))
        .status,
      404,
    );
    assert.equal(
      (await trackedApp.request("/api/t/ph/e", { method: "DELETE" })).status,
      405,
    );
    assert.equal(received.length, 1);

    // Server-side consent gate drops PostHog ingestion when untracked.
    const untrackedApp = makeApp(
      { POSTHOG_PROJECT_KEY: "phc_live_key" },
      { fetch: fakeFetch, untracked: true },
    );
    const blocked = await untrackedApp.request("/api/t/ph/batch/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batch: [] }),
    });
    assert.equal(blocked.status, 204);
    assert.equal(received.length, 1);
  });

  it("accepts validated conversion events on POST /api/t/collect", async () => {
    let captured: unknown = null;
    const app = makeApp(
      {},
      {
        marketing: true,
        onTrack: (input) => {
          captured = input;
          return {
            name: "Lead",
            eventId: "lead_12345678",
            data: { content_ids: [], content_name: "contact" },
          };
        },
      },
    );

    const res = await app.request("/api/t/collect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Lead",
        eventId: "lead_12345678",
        contentName: "contact",
        pageUrl: "https://starter.withseismic.com/contact",
      }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      name: "Lead",
      eventId: "lead_12345678",
      data: { content_ids: [], content_name: "contact" },
    });
    assert.deepEqual(captured, {
      name: "Lead",
      eventId: "lead_12345678",
      contentName: "contact",
      pageUrl: "https://starter.withseismic.com/contact",
    });
  });
});
