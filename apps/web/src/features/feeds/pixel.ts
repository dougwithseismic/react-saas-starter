/*
 * Meta's pixel in the browser, and what it tells the ad platforms' server
 * events (PRD 103, parts A and C2). Nothing loads or is sent until the
 * visitor says yes to the cookie banner in opt-in (with the banner off or
 * only a notice, nobody has, so nothing ever is), the server has Meta's
 * dataset id or Pinterest's or TikTok's keys, and the visitor isn't the
 * site's own staff, someone acting as another, or a preview link. Then it
 * runs on the live site and the shop's cart and checkout, never in the
 * app. Each event goes to the server first: it works out the contents and
 * prices from its own records (the same ids as the product feed), queues
 * each connected platform's copy, and answers with what Meta's pixel sends
 * under the same event id, so Meta counts the pair once. Pinterest's and
 * TikTok's click ids on the landing page's address are kept in first-party
 * cookies after the yes, for their copies. Purchase is raised only by
 * Stripe's webhook; the thank-you page's pixel asks for the server's, once
 * the order is paid.
 */
import {
  isSitePath,
  type MetaPixel,
  type MetaPixelEvent,
  type MetaTrack,
  metaPixelEventSchema,
  metaPixelSchema,
  opensAdmin,
  toConversionEvent,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { useEffect } from "react";
import type { ClientAnalyticsPlugin } from "../../lib/analytics-core";
import { api, post } from "../../lib/api";
import { marketingAllowed, onRevoked } from "../../lib/consent";
import { queryClient } from "../../lib/query-client";
import { sessionOptions } from "../auth/queries";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
};
type MetaWindow = Window & { fbq?: Fbq; _fbq?: Fbq };

export const metaPixelOptions = queryOptions({
  queryKey: ["meta-pixel"],
  queryFn: ({ signal }) =>
    api("/api/store/meta/pixel", metaPixelSchema, signal),
  staleTime: 5 * 60_000,
});

/** Where the pixel runs: the live site, and the shop's cart and checkout. */
export const pixelPath = (path: string) =>
  isSitePath(path) || /^\/(cart|checkout)(\/|$)/.test(path);

/** A new event id, shared by the pixel's event and the server's copy. */
export const metaEventId = () => crypto.randomUUID().replaceAll("-", "");

// A preview link's draft, or an admin acting as someone: nothing is sent.
let paused = false;
// The pixel id loaded in this document; only a reload takes it away.
let installed: string | null = null;

/** Meta's own loader, as code: fbq queues calls until fbevents.js arrives. */
function install(pixel: MetaPixel & { pixelId: string }) {
  if (installed) return;
  const w = window as MetaWindow;
  if (!w.fbq) {
    const fbq = function (this: unknown, ...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    w.fbq = fbq;
    w._fbq = fbq;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.append(script);
  }
  const fbq = w.fbq as Fbq;
  // The site sends its events itself; Meta's automatic ones stay off.
  fbq("set", "autoConfig", false, pixel.pixelId);
  if (pixel.limitedDataUse) fbq("dataProcessingOptions", ["LDU"], 0, 0);
  else fbq("dataProcessingOptions", []);
  fbq("init", pixel.pixelId);
  installed = pixel.pixelId;
}

// Pinterest's, TikTok's, and Google Ads' click ids, as their ads add them to
// the landing page's address, and the first-party cookies the server reads.
const clickIds = [
  { param: "epik", cookie: "_epik" },
  { param: "ttclid", cookie: "_ttclid" },
  { param: "gclid", cookie: "_gclid" },
] as const;
const clickIdDays = 365;

/** The click ids on this page's address, kept for the server's events. */
function keepClickIds() {
  const params = new URLSearchParams(window.location.search);
  for (const { param, cookie } of clickIds) {
    const value = params.get(param);
    if (!value || value.length > 500) continue;
    // biome-ignore lint/suspicious/noDocumentCookie: a first-party click id the server reads
    document.cookie = `${cookie}=${encodeURIComponent(value)}; max-age=${clickIdDays * 86_400}; path=/; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
  }
}

/**
 * Whether this visitor's events go, once they said yes: Meta's pixel
 * loaded when its id is set, and Pinterest's and TikTok's click ids kept
 * while their server events are on. Null otherwise.
 */
async function ready() {
  if (paused || !marketingAllowed()) return null;
  const [pixel, session] = await Promise.all([
    queryClient.ensureQueryData(metaPixelOptions),
    queryClient.ensureQueryData(sessionOptions),
  ]).catch(() => [null, null] as const);
  if (!pixel || paused || !marketingAllowed()) return null;
  if (!pixel.pixelId && !pixel.serverEvents) return null;
  if (opensAdmin(session?.user.role) || session?.session.impersonatedBy)
    return null;
  if (pixel.pixelId) install({ ...pixel, pixelId: pixel.pixelId });
  if (pixel.serverEvents) keepClickIds();
  return pixel;
}

function fire(event: NonNullable<MetaPixelEvent>) {
  (window as MetaWindow).fbq?.("track", event.name, event.data, {
    eventID: event.eventId,
  });
}

/**
 * What the visitor did (a product seen, an item added, checkout opened):
 * the server's answer is what the pixel sends. Never in the shopper's way.
 */
export async function trackMeta(input: MetaTrack) {
  try {
    if (!(await ready())) return;
    const event = await post(
      "/api/store/meta/events",
      metaPixelEventSchema,
      input,
    );
    if (event) fire(event);
  } catch {
    /* Tracking never stops a sale. */
  }
}

/** The thank-you page's Purchase, once per order, after Stripe says paid. */
export async function trackMetaPurchase(sessionId: string) {
  const key = `meta-purchase:${sessionId}`;
  try {
    if (!sessionId || sessionStorage.getItem(key)) return;
    // The other platforms' Purchase goes from the server alone.
    if (!(await ready())?.pixelId) return;
    const event = await api(
      `/api/store/meta/purchase?session=${encodeURIComponent(sessionId)}`,
      metaPixelEventSchema,
    );
    if (!event) return;
    fire(event);
    sessionStorage.setItem(key, "1");
  } catch {
    /* Tracking never stops a sale. */
  }
}

/**
 * The ad platforms' cookies, gone: Meta's browser id (_fbp) and click id
 * (_fbc), wherever the pixel set them (this host, or a domain above it),
 * and the Pinterest and TikTok click ids kept here.
 */
export function forgetAdCookies() {
  const parts = window.location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i += 1)
    domains.push(`; domain=.${parts.slice(i).join(".")}`);
  for (const name of ["_fbp", "_fbc", ...clickIds.map((each) => each.cookie)])
    for (const domain of domains) {
      // biome-ignore lint/suspicious/noDocumentCookie: removing the ad platforms' cookies is the point
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
}

// A no after a yes: the platforms' cookies go, and since Meta's pixel
// can't be unloaded, the page loads again when it was.
if (typeof window !== "undefined")
  onRevoked(() => {
    forgetAdCookies();
    return installed !== null;
  });

/**
 * The page view, from the app's root: each site, cart or checkout page
 * once the visitor said yes to marketing (`tracked`), which also keeps a
 * landing page's click ids. `untracked` pauses everything (a preview link,
 * or an admin acting as someone).
 */
export function useMetaPixel({
  pathname,
  tracked,
  untracked,
  sessionReady,
}: {
  pathname: string;
  tracked: boolean;
  untracked: boolean;
  sessionReady: boolean;
}) {
  useEffect(() => {
    paused = untracked;
  }, [untracked]);
  useEffect(() => {
    if (!sessionReady || !tracked || untracked || !pixelPath(pathname)) return;
    let gone = false;
    void ready().then((pixel) => {
      if (!pixel || gone) return;
      if (pixel.pixelId) (window as MetaWindow).fbq?.("track", "PageView");
      if (pixel.serverEvents) {
        void post("/api/store/meta/events", metaPixelEventSchema, {
          name: "PageView",
          eventId: metaEventId(),
          pageUrl: window.location.href,
        }).catch(() => undefined);
      }
    });
    return () => {
      gone = true;
    };
  }, [pathname, tracked, untracked, sessionReady]);
}

/**
 * Mirrors browser soft & funnel conversions (Lead, CompleteRegistration,
 * Schedule, Search, content ViewContent) to the first-party server conversion
 * endpoint using the exact `eventId` pushed to `window.dataLayer` (PRD 162B).
 * Store ViewContent (`store.product_viewed`) and PageView (`page_viewed`) are
 * sent by their dedicated hooks so nothing duplicates.
 */
export function adPlatformPlugin(): ClientAnalyticsPlugin {
  return {
    name: "ad-platforms",
    track(event, properties, eventId) {
      if (
        typeof window === "undefined" ||
        paused ||
        !marketingAllowed() ||
        event === "page_viewed" ||
        event === "store.product_viewed"
      )
        return;
      const canonical = toConversionEvent(event, properties);
      if (!canonical) return;
      const id = eventId || metaEventId();
      const pageUrl = window.location.href;
      if (canonical === "Lead") {
        void trackMeta({
          name: "Lead",
          eventId: id,
          contentName:
            typeof properties.download === "string"
              ? properties.download
              : typeof properties.slug === "string"
                ? properties.slug
                : typeof properties.topic === "string"
                  ? properties.topic
                  : typeof properties.source === "string"
                    ? properties.source
                    : event,
          contentCategory: event,
          pageUrl,
        });
      } else if (canonical === "CompleteRegistration") {
        void trackMeta({
          name: "CompleteRegistration",
          eventId: id,
          contentName: event,
          status: "completed",
          pageUrl,
        });
      } else if (canonical === "Schedule") {
        void trackMeta({
          name: "Schedule",
          eventId: id,
          contentName:
            typeof properties.slug === "string" ? properties.slug : event,
          pageUrl,
        });
      } else if (canonical === "Search" && typeof properties.q === "string") {
        void trackMeta({
          name: "Search",
          eventId: id,
          searchString: properties.q.slice(0, 200),
          pageUrl,
        });
      } else if (canonical === "ViewContent") {
        void trackMeta({
          name: "ViewContent",
          eventId: id,
          contentName:
            typeof properties.event === "string"
              ? properties.event
              : typeof properties.post === "string"
                ? properties.post
                : typeof properties.plan === "string"
                  ? properties.plan
                  : event,
          contentCategory: event,
          pageUrl,
        });
      }
    },
  };
}
