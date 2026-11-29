/*
 * Real-user speed (PRD 69). A sample of the page loads that land on a site
 * page report LCP, CLS, INP and TTFB once each, in one beacon when the page
 * is hidden or left. The landing page is the one measured: LCP and TTFB
 * belong to it, and CLS and INP add up from there. No cookie is read or set
 * here; the server finds the visitor's variants from the experiment ids.
 */
import { isSitePath, vitalsLimits } from "@repo/contracts";
import { type Metric, onCLS, onINP, onLCP, onTTFB } from "web-vitals";
import { analyticsPath } from "./analytics-core";

declare global {
  interface Window {
    /** Tests set the sample rate (1 reports every load). */
    __vitalsSample?: number;
  }
}

type Reported = { name: Metric["name"]; value: number };

/** Whether this page load reports: one in four by default. */
export function sampled(random = Math.random, forced = window.__vitalsSample) {
  return (
    random() < (typeof forced === "number" ? forced : vitalsLimits.sampleRate)
  );
}

let landing: string | null = null;
let experimentIds: string[] = [];

/** The tests the landing page drew a variant for, once it has them. */
export function noteExperiments(path: string, ids: string[]) {
  if (path === landing) experimentIds = ids.slice(0, vitalsLimits.experiments);
}

export function sendVitals(
  body: { path: string; experimentIds: string[]; metrics: Reported[] },
  endpoint = "/api/vitals",
) {
  const json = JSON.stringify(body);
  if (
    navigator.sendBeacon?.(
      endpoint,
      new Blob([json], { type: "application/json" }),
    )
  )
    return;
  void fetch(endpoint, {
    method: "POST",
    body: json,
    keepalive: true,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  }).catch(() => {});
}

/** Starts measuring the page load, if it landed on a site page and is sampled. */
export function watchVitals(
  options: { send?: typeof sendVitals; random?: () => number } = {},
) {
  const path = window.location.pathname;
  if (!isSitePath(path) || !sampled(options.random)) return;
  landing = path;
  const send = options.send ?? sendVitals;
  const ready = new Map<Metric["name"], number>();
  const sent = new Set<Metric["name"]>();
  const report = (metric: Metric) => {
    if (!sent.has(metric.name)) ready.set(metric.name, metric.value);
  };
  onTTFB(report);
  onLCP(report);
  onCLS(report);
  onINP(report);
  // Each metric goes once; one that settles after a beacon goes in the next.
  function flush() {
    const metrics = [...ready].map(([name, value]) => ({ name, value }));
    if (!metrics.length) return;
    ready.clear();
    for (const metric of metrics) sent.add(metric.name);
    send({ path: analyticsPath(path), experimentIds, metrics });
  }
  // After web-vitals' own listeners, which settle LCP, CLS and INP on hide.
  const later = () => queueMicrotask(flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") later();
  });
  window.addEventListener("pagehide", later);
}
