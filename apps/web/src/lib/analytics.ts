import {
  analyticsLimits,
  type ClientEventName,
  liveLimits,
} from "@repo/contracts";
import { adPlatformPlugin } from "../features/feeds/pixel";
import { analyticsPath, createClientAnalytics } from "./analytics-core";
import { dataLayerPlugin, pushConsentMode } from "./analytics-datalayer";
import { firstPartyPlugin } from "./analytics-first-party";
import { allowed, marketingAllowed, onAllowed, onRevoked } from "./consent";

// Event names come from the registry in @repo/contracts (PRD 31): an
// unregistered name is a type error here and dropped by the server. With
// the cookie banner on opt-in, nothing is sent until the visitor says yes.
export const analytics = createClientAnalytics<ClientEventName>([], () =>
  allowed(),
);
// Every event goes to our own table, window.dataLayer (GTM/GA4), and
// connected ad platforms (when marketing consent is granted); PostHog only
// when configured.
analytics.use(firstPartyPlugin());
analytics.use(dataLayerPlugin());
analytics.use(adPlatformPlugin());
// Google Consent Mode v2 (PRD 162): push default state on boot, then update
// whenever the visitor grants or revokes cookie consent.
if (typeof window !== "undefined") {
  pushConsentMode("default", {
    analytics: allowed(),
    marketing: marketingAllowed(),
  });
}
// After a yes, PostHog learns who's signed in and Consent Mode updates.
onAllowed(() => {
  pushConsentMode("update", {
    analytics: allowed(),
    marketing: marketingAllowed(),
  });
  analytics.allowed();
});
onRevoked(() => {
  pushConsentMode("update", {
    analytics: false,
    marketing: false,
  });
  return false;
});
const key = import.meta.env.VITE_POSTHOG_PROJECT_KEY;
if (key) {
  // Loaded on the first event, so PostHog sets nothing before tracking is
  // allowed.
  let loading: Promise<import("posthog-js").PostHog | null> | null = null;
  // Only called while tracking is allowed, so a no from earlier is lifted.
  const ready = () => {
    loading ??= load(key);
    return loading.then((client) => client && optIn(client));
  };
  analytics.use({
    name: "posthog",
    track: (event, properties) => {
      // The beat keeps Admin → Live current (PRD 141); PostHog measures its
      // own sessions.
      if (event === "engagement") return;
      // PostHog's own name for a page view, with the address it expects.
      const name = event === "page_viewed" ? "$pageview" : event;
      const extra =
        event === "page_viewed" && typeof properties.path === "string"
          ? { $current_url: `${window.location.origin}${properties.path}` }
          : {};
      void ready()
        .then((client) =>
          client?.capture(name, { ...properties, ...extra, source: "client" }),
        )
        .catch(() => {});
    },
    identify: (userId) => {
      void ready()
        .then((client) => client?.identify(userId))
        .catch(() => {});
    },
    reset: () => {
      // Nothing to forget if it never loaded.
      if (loading)
        void loading.then((client) => client?.reset()).catch(() => {});
    },
  });
  // A no after a yes: PostHog forgets the visitor, drops its cookie and
  // storage, and sends nothing more. A later yes opts back in.
  onRevoked(async () => {
    const client = await loading?.catch(() => null);
    if (client) {
      client.reset();
      client.opt_out_capturing();
    }
    return false;
  });
}

/** Captures again after an earlier no, without an opt-in event of its own. */
function optIn(client: import("posthog-js").PostHog) {
  if (client.has_opted_out_capturing())
    client.opt_in_capturing({ captureEventName: false });
  return client;
}

function load(key: string) {
  return import("posthog-js")
    .then(({ default: posthog }) => {
      const uiHost =
        import.meta.env.VITE_POSTHOG_HOST || "https://us.i.posthog.com";
      // Route through the first-party reverse proxy (/api/t/ph) by default so
      // browser capture survives ad blockers; set VITE_POSTHOG_PROXY=false to
      // send directly to PostHog.
      const useProxy = import.meta.env.VITE_POSTHOG_PROXY !== "false";
      posthog.init(key, {
        api_host: useProxy ? "/api/t/ph" : uiHost,
        ui_host: uiHost,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        capture_performance: false,
        person_profiles: "identified_only",
        before_send: (event) => {
          if (!event) return null;
          // SDK super-properties also contain URLs: strip queries, hashes and invitation IDs.
          for (const properties of [
            event.properties,
            event.properties?.$set,
            event.properties?.$set_once,
          ]) {
            if (!properties || typeof properties !== "object") continue;
            for (const [name, value] of Object.entries(properties)) {
              if (
                /password|token|secret|email|authorization|cookie/i.test(name)
              )
                delete properties[name];
              else if (
                typeof value === "string" &&
                (name.includes("url") ||
                  name.includes("referrer") ||
                  name.includes("pathname"))
              ) {
                try {
                  const url = new URL(value);
                  properties[name] =
                    `${url.origin}${analyticsPath(url.pathname)}`;
                } catch {
                  properties[name] = analyticsPath(value);
                }
              }
            }
          }
          return event;
        },
      });
      return posthog;
    })
    .catch(() => null);
}

export { analyticsPath } from "./analytics-core";

// Visible seconds on the site, across pages, for the beat.
let beatSeconds = 0;

/**
 * Counts the page as engaged once it has been visible for 10 seconds, and
 * beats (`engagement`, with the page they're on) after each minute the
 * site has been visible, counted across pages, so Admin → Live keeps a
 * reader on one page among those on the site now (PRD 141) and a hello
 * said to someone moving from page to page still reaches them. Only
 * visible seconds count: a hidden tab sends nothing. Like every event,
 * nothing goes unless analytics is allowed; the first-party plugin sends
 * beats on their own and only while the visit's session is live, without
 * keeping it alive. Returns a cleanup for when the visitor moves to
 * another page.
 */
export function watchEngagement(path: string) {
  let visible = 0;
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    visible += 1;
    beatSeconds += 1;
    if (visible === analyticsLimits.engagedSeconds)
      analytics.track("page_engaged", { path });
    if (beatSeconds % liveLimits.beatSeconds === 0)
      analytics.track("engagement", { path });
  }, 1000);
  return () => clearInterval(timer);
}

/** Records every followed link: one capture-phase listener for the page. */
export function watchLinkClicks() {
  document.addEventListener(
    "click",
    (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const href = link?.getAttribute("href");
      if (href && !href.startsWith("#"))
        analytics.track("link_clicked", { href });
    },
    { capture: true },
  );
}
