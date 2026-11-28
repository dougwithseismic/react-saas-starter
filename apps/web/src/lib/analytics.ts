import { analyticsLimits, type ClientEventName } from "@repo/contracts";
import { analyticsPath, createClientAnalytics } from "./analytics-core";
import { firstPartyPlugin } from "./analytics-first-party";

// Event names come from the registry in @repo/contracts (PRD 31): an
// unregistered name is a type error here and dropped by the server.
export const analytics = createClientAnalytics<ClientEventName>();
// Every event goes to our own table; PostHog, below, only when it is set up.
analytics.use(firstPartyPlugin());
const key = import.meta.env.VITE_POSTHOG_PROJECT_KEY;
if (key) {
  const ready = import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(key, {
        api_host:
          import.meta.env.VITE_POSTHOG_HOST || "https://us.i.posthog.com",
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
  analytics.use({
    name: "posthog",
    track: (event, properties) => {
      // PostHog's own name for a page view, with the address it expects.
      const name = event === "page_viewed" ? "$pageview" : event;
      const extra =
        event === "page_viewed" && typeof properties.path === "string"
          ? { $current_url: `${window.location.origin}${properties.path}` }
          : {};
      void ready
        .then((client) =>
          client?.capture(name, { ...properties, ...extra, source: "client" }),
        )
        .catch(() => {});
    },
    identify: (userId) => {
      void ready.then((client) => client?.identify(userId)).catch(() => {});
    },
    reset: () => {
      void ready.then((client) => client?.reset()).catch(() => {});
    },
  });
}

export { analyticsPath } from "./analytics-core";

/**
 * Counts the page as engaged once it has been visible for 10 seconds.
 * Returns a cleanup for when the visitor moves to another page.
 */
export function watchEngagement(path: string) {
  let visible = 0;
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    visible += 1;
    if (visible >= analyticsLimits.engagedSeconds) {
      clearInterval(timer);
      analytics.track("page_engaged", { path });
    }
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
