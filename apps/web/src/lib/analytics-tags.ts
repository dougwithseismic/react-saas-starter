/*
 * First-party GTM & GA4 tag loader (PRD 162, part C).
 *
 * When GTM_CONTAINER_ID or GA4_MEASUREMENT_ID is configured on the server,
 * loads the container/gtag script through the site's own first-party proxy
 * (`/api/t/gtm.js` or `/api/t/gtag.js`) once tracking is allowed and the
 * visitor is not staff, impersonating, or inside a preview frame.
 *
 * GTM automatically consumes the `window.dataLayer` events and Google Consent
 * Mode v2 signals pushed by `analytics-datalayer.ts`. When only GA4 is set
 * (without GTM), gtag.js is bootstrapped with `send_page_view: false` because
 * `dataLayerPlugin()` already pushes every SPA `page_view` event cleanly.
 */
import { opensAdmin, trackingConfigSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { useEffect } from "react";
import { sessionOptions } from "../features/auth/queries";
import { api } from "./api";
import { queryClient } from "./query-client";

type TagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

export const trackingConfigOptions = queryOptions({
  queryKey: ["tracking-config"],
  queryFn: ({ signal }) => api("/api/t/config", trackingConfigSchema, signal),
  staleTime: 5 * 60_000,
  retry: false,
});

let loadedTag: "gtm" | "ga4" | null = null;

function injectScript(src: string, kind: "gtm" | "ga4") {
  if (document.querySelector(`script[data-starter-tag="${kind}"]`)) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  script.dataset.starterTag = kind;
  document.head.append(script);
}

function bootstrapGtm(scriptUrl: string) {
  if (loadedTag) return;
  const w = window as TagWindow;
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  injectScript(scriptUrl, "gtm");
  loadedTag = "gtm";
}

function bootstrapGa4(scriptUrl: string, measurementId: string) {
  if (loadedTag) return;
  const w = window as TagWindow;
  w.dataLayer = w.dataLayer ?? [];
  if (!w.gtag) {
    w.gtag = function gtag() {
      // biome-ignore lint/complexity/noArguments: Google gtag.js requires pushing the native Arguments object onto window.dataLayer
      w.dataLayer?.push(arguments);
    };
  }
  w.gtag("js", new Date());
  w.gtag("config", measurementId, { send_page_view: false });
  injectScript(scriptUrl, "ga4");
  loadedTag = "ga4";
}

/**
 * Loads first-party GTM or GA4 scripts once tracking consent is granted and
 * the visitor is not staff or in an untracked preview frame.
 */
export function useFirstPartyTags({
  tracked,
  untracked,
  sessionReady,
}: {
  tracked: boolean;
  untracked: boolean;
  sessionReady: boolean;
}) {
  useEffect(() => {
    if (!sessionReady || !tracked || untracked || loadedTag) return;
    let gone = false;
    void Promise.all([
      queryClient.ensureQueryData(trackingConfigOptions),
      queryClient.ensureQueryData(sessionOptions),
    ])
      .then(([config, session]) => {
        if (gone || loadedTag) return;
        if (opensAdmin(session?.user.role) || session?.session.impersonatedBy) {
          return;
        }
        if (config.gtm && config.gtmScriptUrl) {
          bootstrapGtm(config.gtmScriptUrl);
        } else if (config.ga4 && config.gtagScriptUrl && config.ga4Id) {
          bootstrapGa4(config.gtagScriptUrl, config.ga4Id);
        }
      })
      .catch(() => {
        /* Tracking scripts never disrupt page rendering. */
      });
    return () => {
      gone = true;
    };
  }, [tracked, untracked, sessionReady]);
}
