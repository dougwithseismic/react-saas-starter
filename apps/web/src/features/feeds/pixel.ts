/*
 * Meta's pixel in the browser (PRD 103, part A). Nothing loads until the
 * visitor says yes to the cookie banner in opt-in (with the banner off or
 * only a notice, nobody has, so it never loads), Meta's dataset id is set on
 * the server, and the visitor isn't the site's own staff, someone acting as
 * another, or a preview link. Then it runs on the live site and the shop's cart and
 * checkout, never in the app. Each event goes to the server first: it works
 * out the contents and prices from its own records (the same ids as the
 * product feed), queues its Conversions API copy, and answers with what the
 * pixel sends under the same event id, so Meta counts the pair once.
 * Purchase is raised only by Stripe's webhook; the thank-you page's pixel
 * asks for the server's, once the order is paid.
 */
import {
  isSitePath,
  type MetaPixel,
  type MetaPixelEvent,
  type MetaTrack,
  metaPixelEventSchema,
  metaPixelSchema,
  opensAdmin,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { useEffect } from "react";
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

/** The pixel, loaded, when this visitor said yes to it; null otherwise. */
async function ready() {
  if (paused || !marketingAllowed()) return null;
  const [pixel, session] = await Promise.all([
    queryClient.ensureQueryData(metaPixelOptions),
    queryClient.ensureQueryData(sessionOptions),
  ]).catch(() => [null, null] as const);
  if (!pixel?.pixelId || paused || !marketingAllowed()) return null;
  if (opensAdmin(session?.user.role) || session?.session.impersonatedBy)
    return null;
  install({ ...pixel, pixelId: pixel.pixelId });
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
    if (!(await ready())) return;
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
 * Meta's own cookies, gone: the browser id (_fbp) and the click id (_fbc),
 * wherever the pixel set them (this host, or a domain above it).
 */
export function forgetMetaCookies() {
  const parts = window.location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i += 1)
    domains.push(`; domain=.${parts.slice(i).join(".")}`);
  for (const name of ["_fbp", "_fbc"])
    for (const domain of domains) {
      // biome-ignore lint/suspicious/noDocumentCookie: removing Meta's cookies is the point
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
}

// A no after a yes: Meta's cookies go, and since the pixel can't be
// unloaded, the page loads again.
if (typeof window !== "undefined")
  onRevoked(() => {
    forgetMetaCookies();
    return installed !== null;
  });

/**
 * The page view, from the app's root: each site, cart or checkout page
 * once the visitor said yes to marketing (`tracked`). `untracked` pauses
 * everything (a preview link, or an admin acting as someone).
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
      if (pixel && !gone) (window as MetaWindow).fbq?.("track", "PageView");
    });
    return () => {
      gone = true;
    };
  }, [pathname, tracked, untracked, sessionReady]);
}
