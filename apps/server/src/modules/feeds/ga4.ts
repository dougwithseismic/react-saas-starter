/*
 * Google Analytics 4 Measurement Protocol adapter (PRD 162, part B).
 *
 * Sends server-side ecommerce, SaaS revenue, and soft/lead events to GA4's
 * Measurement Protocol (`/mp/collect`, or `/debug/mp/collect` when test mode
 * is active) using the visitor's `_ga` client_id (falling back to a
 * deterministic numeric id derived from visitorId/email) and shared `event_id`
 * for deduplication with browser `window.dataLayer` / `gtag`.
 */
import type { MetaEventName } from "@repo/contracts";
import type { Environment } from "../../config/env.js";
import { clickIdFrom, type ServerEvent, sha256 } from "./person.js";
import {
  type EventSender,
  PlatformError,
  platformFetch,
  statusErrorKind,
} from "./queue.js";

export type Ga4Config = {
  measurementId: string | null;
  apiSecret: string | null;
};

export function ga4Config(env: Environment): Ga4Config {
  return {
    measurementId: env.GA4_MEASUREMENT_ID ?? null,
    apiSecret: env.GA4_API_SECRET ?? null,
  };
}

/** GA4 Measurement Protocol variables still unset, by name. */
export const missingGa4Settings = (config: Ga4Config) =>
  [
    config.measurementId ? null : "GA4_MEASUREMENT_ID",
    config.apiSecret ? null : "GA4_API_SECRET",
  ].filter((name): name is string => name !== null);

const ga4Names: Record<MetaEventName, string> = {
  PageView: "page_view",
  ViewContent: "view_item",
  AddToCart: "add_to_cart",
  InitiateCheckout: "begin_checkout",
  Purchase: "purchase",
  Subscribe: "subscribe",
  StartTrial: "start_trial",
  Lead: "generate_lead",
  CompleteRegistration: "sign_up",
  Schedule: "schedule",
  Search: "search",
};

/** Derives a GA4-compatible `client_id` (`<uint32>.<uint32>`) when `_ga` is absent. */
function fallbackClientId(event: ServerEvent): string {
  const seed = event.person.visitorId ?? event.person.email ?? event.eventId;
  const hex = sha256(seed);
  const a = Number.parseInt(hex.slice(0, 8), 16) >>> 0;
  const b = Number.parseInt(hex.slice(8, 16), 16) >>> 0;
  return `${a}.${b}`;
}

/** Formats a canonical ServerEvent for GA4 Measurement Protocol. */
export function ga4Event(
  event: ServerEvent,
  { origin }: { limitedDataUse: boolean; origin?: string },
): Record<string, unknown> {
  const { person, data } = event;
  const gclid = person.gclid ?? clickIdFrom(event.page, "gclid");
  const page = event.page ?? origin ?? null;
  const params: Record<string, unknown> = {
    event_id: event.eventId,
    ...(page ? { page_location: page } : {}),
    ...(data.currency ? { currency: data.currency } : {}),
    ...(data.value !== undefined ? { value: data.value } : {}),
    ...(data.order_id ? { transaction_id: data.order_id } : {}),
    ...(data.content_name ? { item_name: data.content_name } : {}),
    ...(data.content_category ? { item_category: data.content_category } : {}),
    ...(data.search_string ? { search_term: data.search_string } : {}),
    ...(gclid ? { gclid: gclid.slice(0, 200) } : {}),
  };
  if (data.contents?.length) {
    params.items = data.contents.map((item) => ({
      item_id: item.id,
      quantity: item.quantity,
      ...(item.item_price !== undefined ? { price: item.item_price } : {}),
    }));
  } else if (data.content_ids.length) {
    params.items = data.content_ids.map((id) => ({
      item_id: id,
      ...(data.content_name ? { item_name: data.content_name } : {}),
      ...(data.value !== undefined ? { price: data.value } : {}),
      quantity: data.num_items ?? 1,
    }));
  }

  return {
    client_id: person.gaClientId ?? fallbackClientId(event),
    ...(person.visitorId
      ? { user_id: sha256(person.visitorId).slice(0, 32) }
      : {}),
    timestamp_micros: String(event.time * 1_000_000),
    events: [
      {
        name: ga4Names[event.name],
        params,
      },
    ],
  };
}

/** GA4 Measurement Protocol sender; null until measurementId and apiSecret are set. */
export function createGa4(
  config: Ga4Config,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): EventSender | null {
  const { measurementId, apiSecret } = config;
  if (!measurementId || !apiSecret) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    // GA4 MP accepts one client_id payload per POST (up to 25 events per client).
    batchSize: 1,
    // GA4 MP accepts events backdated up to 72 hours.
    maxAgeMs: 72 * 60 * 60 * 1000,
    async send(payloads, testCode) {
      const endpoint = testCode
        ? "https://www.google-analytics.com/debug/mp/collect"
        : "https://www.google-analytics.com/mp/collect";
      const url = `${endpoint}?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
      const body = payloads[0];
      if (!body) return undefined;
      const response = await platformFetch("GA4", request, timeoutMs, url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new PlatformError(
          text.slice(0, 200) || `GA4 HTTP ${response.status}`,
          response.status,
          null,
          statusErrorKind(response.status, [400, 422]),
        );
      }
      return undefined;
    },
  };
}
