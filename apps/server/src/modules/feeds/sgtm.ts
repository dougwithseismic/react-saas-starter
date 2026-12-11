/*
 * Server-Side GTM (sGTM / Stape / first-party collector) adapter (PRD 162, part B).
 *
 * Forwards enriched canonical & GA4-shaped JSON events server-side to the
 * buyer's configured `SGTM_ENDPOINT` (with hashed PII, first-party click IDs,
 * shared `event_id`, and optional `X-Gtm-Server-Preview` header for GTM
 * Server Preview debugging).
 */
import type { MetaEventName } from "@repo/contracts";
import type { Environment } from "../../config/env.js";
import {
  clickIdFrom,
  countryCode,
  hashEmail,
  hashPhone,
  type ServerEvent,
  sha256,
} from "./person.js";
import {
  type EventSender,
  PlatformError,
  platformFetch,
  statusErrorKind,
} from "./queue.js";

export type SgtmConfig = {
  endpoint: string | null;
  previewHeader: string | null;
};

export function sgtmConfig(env: Environment): SgtmConfig {
  return {
    endpoint: env.SGTM_ENDPOINT ?? null,
    previewHeader: env.SGTM_PREVIEW_HEADER ?? null,
  };
}

/** Server-Side GTM variables still unset, by name. */
export const missingSgtmSettings = (config: SgtmConfig) =>
  config.endpoint ? [] : ["SGTM_ENDPOINT"];

const sgtmNames: Record<MetaEventName, string> = {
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

/** Formats a canonical ServerEvent for a Server-Side GTM JSON/GA4 client. */
export function sgtmEvent(
  event: ServerEvent,
  { limitedDataUse, origin }: { limitedDataUse: boolean; origin?: string },
): Record<string, unknown> {
  const { person, data } = event;
  const page = event.page ?? origin ?? null;
  const gclid = person.gclid ?? clickIdFrom(event.page, "gclid");
  const epik = person.epik ?? clickIdFrom(event.page, "epik");
  const ttclid = person.ttclid ?? clickIdFrom(event.page, "ttclid");
  const phone = person.phone ? hashPhone(person.phone) : null;
  const country = countryCode(person.country);

  const userData: Record<string, unknown> = {
    ...(person.email ? { email_address: hashEmail(person.email) } : {}),
    ...(phone ? { phone_number: phone } : {}),
    ...(country ? { country: sha256(country) } : {}),
    ...(person.visitorId ? { external_id: sha256(person.visitorId) } : {}),
    ...(person.ip ? { ip_override: person.ip } : {}),
    ...(person.userAgent ? { user_agent: person.userAgent.slice(0, 500) } : {}),
    ...(person.fbp ? { fbp: person.fbp.slice(0, 200) } : {}),
    ...(person.fbc ? { fbc: person.fbc.slice(0, 600) } : {}),
    ...(epik ? { epik: epik.slice(0, 200) } : {}),
    ...(ttclid ? { ttclid: ttclid.slice(0, 500) } : {}),
    ...(gclid ? { gclid: gclid.slice(0, 200) } : {}),
  };

  return {
    event_name: sgtmNames[event.name],
    canonical_event: event.name,
    event_id: event.eventId,
    timestamp_micros: event.time * 1_000_000,
    ...(person.gaClientId ? { client_id: person.gaClientId } : {}),
    ...(page ? { page_location: page } : {}),
    ...(data.currency ? { currency: data.currency } : {}),
    ...(data.value !== undefined ? { value: data.value } : {}),
    ...(data.order_id ? { transaction_id: data.order_id } : {}),
    ...(data.content_name ? { content_name: data.content_name } : {}),
    ...(data.content_category
      ? { content_category: data.content_category }
      : {}),
    ...(data.search_string ? { search_term: data.search_string } : {}),
    ...(data.contents?.length
      ? {
          items: data.contents.map((item) => ({
            item_id: item.id,
            quantity: item.quantity,
            ...(item.item_price !== undefined
              ? { price: item.item_price }
              : {}),
          })),
        }
      : data.content_ids.length
        ? {
            items: data.content_ids.map((id) => ({
              item_id: id,
              quantity: data.num_items ?? 1,
            })),
          }
        : {}),
    limited_data_use: limitedDataUse,
    user_data: userData,
  };
}

/** Server-Side GTM sender; null until SGTM_ENDPOINT is set. */
export function createSgtm(
  config: SgtmConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): EventSender | null {
  const { endpoint, previewHeader } = config;
  if (!endpoint) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    batchSize: 50,
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    async send(payloads, testCode) {
      const preview = testCode || previewHeader;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(preview ? { "X-Gtm-Server-Preview": preview } : {}),
      };
      const body = payloads.length === 1 ? payloads[0] : { events: payloads };
      const response = await platformFetch(
        "sGTM",
        request,
        timeoutMs,
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new PlatformError(
          text.slice(0, 200) || `sGTM HTTP ${response.status}`,
          response.status,
          null,
          statusErrorKind(response.status, [400, 422]),
        );
      }
      return undefined;
    },
  };
}
