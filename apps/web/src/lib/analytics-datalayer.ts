/*
 * Client-side GTM / GA4 `window.dataLayer` plugin & Google Consent Mode v2
 * (PRD 162).
 *
 * Every registered client analytics event pushes a clean, GA4/GTM-standard
 * payload to `window.dataLayer` (always carrying `event_id` for browser+server
 * deduplication and `starter_event` for the canonical registry name).
 * Ecommerce events automatically push `{ ecommerce: null }` first per GTM
 * guidelines so previous item arrays never bleed across events.
 *
 * Respects cookie consent (`allowed()` / `marketingAllowed()`) and preview-
 * frame / impersonation pauses via `analytics-core.ts`.
 */
import {
  consentModePayload,
  type DataLayerEcommerce,
  toDataLayerEvent,
} from "@repo/contracts";
import type { ClientAnalyticsPlugin, EventProperties } from "./analytics-core";

export type DataLayerWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

/** Generates a 32-char hex event id for browser ↔ server deduplication. */
export function newEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID().replaceAll("-", "");
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`;
}

/** Ensures `window.dataLayer` exists and returns it. */
export function ensureDataLayer(
  win: DataLayerWindow | undefined = typeof window !== "undefined"
    ? (window as DataLayerWindow)
    : undefined,
): unknown[] | null {
  if (!win) return null;
  win.dataLayer ??= [];
  return win.dataLayer;
}

/**
 * Pushes Google Consent Mode v2 `default` or `update` state onto
 * `window.dataLayer` (or `window.gtag` when loaded).
 */
export function pushConsentMode(
  action: "default" | "update",
  consent: { analytics: boolean; marketing: boolean },
  win: DataLayerWindow | undefined = typeof window !== "undefined"
    ? (window as DataLayerWindow)
    : undefined,
): void {
  if (!win) return;
  const payload = consentModePayload(consent);
  if (typeof win.gtag === "function") {
    win.gtag("consent", action, payload);
    return;
  }
  ensureDataLayer(win)?.push(["consent", action, payload]);
}

/**
 * Pushes a single structured event onto `window.dataLayer` (resetting
 * `ecommerce: null` first when it carries ecommerce data). Used directly by
 * server-authoritative browser milestones (AddToCart, InitiateCheckout,
 * Purchase) so they share one `event_id` with server CAPI / GA4 MP / sGTM.
 */
export function pushDataLayerEvent(
  name: string,
  properties: EventProperties = {},
  options: {
    eventId?: string;
    ecommerce?: DataLayerEcommerce;
    allowed?: boolean;
    win?: DataLayerWindow;
  } = {},
): string | null {
  if (options.allowed === false) return null;
  const win =
    options.win ??
    (typeof window !== "undefined" ? (window as DataLayerWindow) : undefined);
  const layer = ensureDataLayer(win);
  if (!layer || !win) return null;

  const eventId = options.eventId || newEventId();
  const plan = toDataLayerEvent(name, properties, {
    eventId,
    pagePath: win.location?.pathname,
    pageLocation: win.location?.href,
    ecommerce: options.ecommerce,
  });

  if (plan.resetEcommerce) layer.push({ ecommerce: null });
  layer.push(plan.payload);
  return eventId;
}

/** ClientAnalyticsPlugin that mirrors every allowed analytics event to GTM. */
export function dataLayerPlugin(win?: DataLayerWindow): ClientAnalyticsPlugin {
  return {
    name: "datalayer",
    track(event, properties, eventId) {
      // Skip the 60s presence heartbeat (Admin → Live only).
      if (event === "engagement") return;
      pushDataLayerEvent(event, properties, { win, eventId });
    },
    identify(userId) {
      ensureDataLayer(win)?.push({
        event: "user_identified",
        user_id: userId,
      });
    },
    reset() {
      ensureDataLayer(win)?.push({ user_id: undefined });
    },
  };
}
