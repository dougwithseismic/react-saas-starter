/*
 * First-party tracking reverse proxy helpers (PRD 162, part C).
 *
 * All upstream origins are derived strictly from validated server environment
 * variables (POSTHOG_HOST, GTM_CONTAINER_ID, GA4_MEASUREMENT_ID,
 * SGTM_ENDPOINT) — never from user input. Every proxied path is strictly
 * allowlisted and auth/session cookies and Authorization headers are always
 * stripped before forwarding upstream.
 */
import type { TrackingConfig, TrackingProxyStatus } from "@repo/contracts";
import type { Environment } from "../../config/env.js";

const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
const PROXY_TIMEOUT_MS = 10_000;

/** Exact PostHog capture/config paths permitted through /api/t/ph/*. */
const ALLOWED_POSTHOG_EXACT = new Set([
  "/e",
  "/e/",
  "/s",
  "/s/",
  "/batch",
  "/batch/",
  "/capture",
  "/capture/",
  "/engage",
  "/engage/",
  "/decide",
  "/decide/",
  "/flags",
  "/flags/",
  "/i/v0/e",
  "/i/v0/e/",
  "/static/array.js",
  "/static/config.js",
  "/static/surveys.js",
  "/static/dead-clicks-autocapture.js",
]);

/** Dynamic PostHog remote-config asset paths permitted under /array/<key>/*. */
const ALLOWED_POSTHOG_ARRAY =
  /^\/array\/[A-Za-z0-9_-]{4,120}\/(?:config(?:\.js)?|array\.js)$/;

/** Paths that represent event ingestion (blocked server-side when untracked). */
const POSTHOG_INGEST_PATHS = new Set([
  "/e",
  "/e/",
  "/s",
  "/s/",
  "/batch",
  "/batch/",
  "/capture",
  "/capture/",
  "/engage",
  "/engage/",
  "/i/v0/e",
  "/i/v0/e/",
]);

export type ProxyEnv = Pick<
  Environment,
  | "POSTHOG_PROJECT_KEY"
  | "POSTHOG_HOST"
  | "GTM_CONTAINER_ID"
  | "GA4_MEASUREMENT_ID"
  | "SGTM_ENDPOINT"
>;

export function trackingConfig(env: ProxyEnv): TrackingConfig {
  return {
    gtm: Boolean(env.GTM_CONTAINER_ID),
    ga4: Boolean(env.GA4_MEASUREMENT_ID),
    ga4Id: env.GA4_MEASUREMENT_ID ?? null,
    gtmScriptUrl: env.GTM_CONTAINER_ID ? "/api/t/gtm.js" : null,
    gtagScriptUrl: env.GA4_MEASUREMENT_ID ? "/api/t/gtag.js" : null,
    posthogProxy: Boolean(env.POSTHOG_PROJECT_KEY),
  };
}

export function trackingProxyStatus(env: ProxyEnv): TrackingProxyStatus {
  const posthogOn = Boolean(env.POSTHOG_PROJECT_KEY);
  return {
    collectPath: "/api/t/collect",
    posthog: posthogOn,
    posthogHost: posthogOn
      ? new URL(env.POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST).origin
      : null,
    gtm: Boolean(env.GTM_CONTAINER_ID),
    ga4: Boolean(env.GA4_MEASUREMENT_ID),
    sgtmScriptProxy: Boolean(env.GTM_CONTAINER_ID && env.SGTM_ENDPOINT),
  };
}

/**
 * Validates a relative path under `/api/t/ph` against traversal, encoding
 * tricks, and the strict PostHog allowlist. Returns the normalized path or
 * null when rejected.
 */
export function normalizePosthogPath(raw: string): string | null {
  if (!raw || raw.length > 240) return null;
  // Reject any traversal, backslashes, double slashes, control chars, or encoded dots/slashes.
  if (
    raw.includes("..") ||
    raw.includes("\\") ||
    raw.includes("//") ||
    raw.includes("\0") ||
    /%2e|%2f|%5c|%00/i.test(raw)
  ) {
    return null;
  }
  const path = raw.startsWith("/") ? raw : `/${raw}`;
  if (ALLOWED_POSTHOG_EXACT.has(path) || ALLOWED_POSTHOG_ARRAY.test(path)) {
    return path;
  }
  return null;
}

export function isPosthogIngestPath(path: string): boolean {
  return POSTHOG_INGEST_PATHS.has(path);
}

/**
 * Resolves the fixed upstream origin for PostHog. Asset paths (`/static/*` and
 * `/array/*`) route to PostHog's official asset CDN for US/EU cloud hosts.
 */
export function posthogUpstreamUrl(
  env: Pick<ProxyEnv, "POSTHOG_HOST">,
  allowedPath: string,
  search: string,
): string {
  const configured = new URL(env.POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST);
  const isAsset =
    allowedPath.startsWith("/static/") || allowedPath.startsWith("/array/");
  let origin = configured.origin;
  if (isAsset) {
    if (configured.hostname === "us.i.posthog.com") {
      origin = "https://us-assets.i.posthog.com";
    } else if (configured.hostname === "eu.i.posthog.com") {
      origin = "https://eu-assets.i.posthog.com";
    }
  }
  const url = new URL(allowedPath, origin);
  if (search) url.search = search;
  return url.toString();
}

export function gtmScriptUpstreamUrl(
  env: Pick<ProxyEnv, "GTM_CONTAINER_ID" | "SGTM_ENDPOINT">,
): string | null {
  if (!env.GTM_CONTAINER_ID) return null;
  const origin = env.SGTM_ENDPOINT
    ? new URL(env.SGTM_ENDPOINT).origin
    : "https://www.googletagmanager.com";
  const url = new URL("/gtm.js", origin);
  url.searchParams.set("id", env.GTM_CONTAINER_ID);
  return url.toString();
}

export function gtagScriptUpstreamUrl(
  env: Pick<ProxyEnv, "GA4_MEASUREMENT_ID">,
): string | null {
  if (!env.GA4_MEASUREMENT_ID) return null;
  const url = new URL("/gtag/js", "https://www.googletagmanager.com");
  url.searchParams.set("id", env.GA4_MEASUREMENT_ID);
  return url.toString();
}

/**
 * Builds outbound headers for upstream proxy calls. Strictly allowlists safe
 * transport headers so session cookies, Authorization tokens, and internal
 * host headers never leak to third-party analytics endpoints.
 */
export function sanitizeUpstreamHeaders(
  incoming: Headers,
  clientIp?: string | null,
): Headers {
  const out = new Headers();
  for (const name of [
    "content-type",
    "content-encoding",
    "accept",
    "accept-encoding",
    "user-agent",
  ]) {
    const value = incoming.get(name);
    if (value) out.set(name, value);
  }
  if (clientIp) out.set("x-forwarded-for", clientIp);
  return out;
}

export function proxyTimeoutSignal(): AbortSignal {
  return AbortSignal.timeout(PROXY_TIMEOUT_MS);
}
