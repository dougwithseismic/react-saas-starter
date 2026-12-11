/*
 * TikTok's Events API (PRD 103, part C2): the store's events, sent from the
 * server to the pixel's event source, with the feed's ids in them so they
 * match the catalogue. The only code that talks to TikTok; tests pass a
 * fake fetch. The token goes in a header, never the address.
 */
import type { Environment } from "../../config/env.js";
import {
  clickIdFrom,
  hashEmail,
  phoneDigits,
  type ServerEvent,
  sha256,
} from "./person.js";
import {
  type EventSender,
  PlatformError,
  platformFetch,
  type SendErrorKind,
} from "./queue.js";

export type TiktokConfig = {
  pixelCode: string | null;
  token: string | null;
};

export function tiktokConfig(env: Environment): TiktokConfig {
  return {
    pixelCode: env.TIKTOK_PIXEL_CODE ?? null,
    token: env.TIKTOK_EVENTS_ACCESS_TOKEN ?? null,
  };
}

/** TikTok's variables still unset, by name. */
export const missingTiktokSettings = (config: TiktokConfig) =>
  [
    config.pixelCode ? null : "TIKTOK_PIXEL_CODE",
    config.token ? null : "TIKTOK_EVENTS_ACCESS_TOKEN",
  ].filter((name): name is string => name !== null);

// TikTok's standard Events API names for canonical conversion events (PRD 162).
const tiktokNames: Record<import("@repo/contracts").MetaEventName, string> = {
  PageView: "ViewContent",
  ViewContent: "ViewContent",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  Purchase: "Purchase",
  Subscribe: "Subscribe",
  StartTrial: "Subscribe",
  Lead: "SubmitForm",
  CompleteRegistration: "CompleteRegistration",
  Schedule: "Schedule",
  Search: "Search",
};

/** The event as TikTok takes it. */
export function tiktokEvent(
  event: ServerEvent,
  { limitedDataUse, origin }: { limitedDataUse: boolean; origin?: string },
): Record<string, unknown> {
  const { person, data } = event;
  const user: Record<string, unknown> = {};
  if (person.email) user.email = hashEmail(person.email);
  // E.164: a plus, then the digits with the country code.
  const digits = person.phone ? phoneDigits(person.phone) : null;
  if (digits) user.phone = sha256(`+${digits}`);
  if (person.visitorId) user.external_id = sha256(person.visitorId);
  if (person.ip) user.ip = person.ip;
  if (person.userAgent) user.user_agent = person.userAgent.slice(0, 500);
  const ttclid = person.ttclid ?? clickIdFrom(event.page, "ttclid");
  if (ttclid) user.ttclid = ttclid.slice(0, 500);
  // Ids as the catalogue has them: sku_id for a product, item_group_id
  // for a product group.
  const properties: Record<string, unknown> = {
    ...(data.content_type ? { content_type: data.content_type } : {}),
    content_ids: data.content_ids,
    ...(data.content_name ? { content_name: data.content_name } : {}),
    ...(data.search_string ? { query: data.search_string } : {}),
    ...(data.contents
      ? {
          contents: data.contents.map((item) => ({
            content_id: item.id,
            quantity: item.quantity,
            ...(item.item_price !== undefined
              ? { price: item.item_price }
              : {}),
          })),
        }
      : {}),
    ...(data.currency ? { currency: data.currency } : {}),
    ...(data.value !== undefined ? { value: data.value } : {}),
    ...(data.num_items !== undefined ? { num_items: data.num_items } : {}),
    ...(data.order_id ? { order_id: data.order_id } : {}),
  };
  // TikTok needs a page for a web event: the site's own when it's unknown.
  const page = event.page ?? origin ?? null;
  return {
    event: tiktokNames[event.name],
    event_time: event.time,
    event_id: event.eventId,
    user,
    properties,
    ...(page ? { page: { url: page } } : {}),
    // Restricted processing for the US states whose laws ask for it, as
    // Meta's Limited Data Use does.
    limited_data_use: limitedDataUse,
  };
}

// TikTok answers 200 with its own code, which counts over the status: no
// permission for the pixel (40001), and the token expired, empty or wrong
// (40102, 40104, 40105).
const authCodes = new Set([40001, 40102, 40104, 40105]);
// Too many requests: the app's, the advertiser's or the pixel's limit.
const busyCodes = new Set([40016, 40100, 40132, 40133]);
// Taken; 20001 is a partial success.
const takenCodes = new Set([0, 20001]);

/** What kind of no TikTok gave, by its code (see SendErrorKind). */
export function tiktokErrorKind(
  status: number,
  code: number | null,
): SendErrorKind {
  if (code !== null && authCodes.has(code)) return "auth";
  if (code !== null && busyCodes.has(code)) return "transient";
  // Codes from 50000 are TikTok's own trouble.
  if (code !== null && code >= 50000) return "transient";
  if (code !== null && code >= 40000) return "event";
  if (status === 401 || status === 403) return "auth";
  if (status === 0 || status === 429 || status >= 500) return "transient";
  return "permanent";
}

/** TikTok's Events API over fetch; null until both keys are set. */
export function createTiktok(
  config: TiktokConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): EventSender | null {
  const { pixelCode, token } = config;
  if (!pixelCode || !token) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    batchSize: 500,
    // TikTok states no limit on an event's age: a week, as Meta's.
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    async send(payloads, testCode) {
      const response = await platformFetch(
        "TikTok",
        request,
        timeoutMs,
        "https://business-api.tiktok.com/open_api/v1.3/event/track/",
        {
          method: "POST",
          headers: {
            "access-token": token,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            event_source: "web",
            event_source_id: pixelCode,
            ...(testCode ? { test_event_code: testCode } : {}),
            data: payloads,
          }),
        },
      );
      const answer = (await response.json().catch(() => null)) as {
        code?: unknown;
        message?: unknown;
      } | null;
      const code = typeof answer?.code === "number" ? answer.code : null;
      if (response.ok && code !== null && takenCodes.has(code))
        return undefined;
      throw new PlatformError(
        typeof answer?.message === "string" && answer.message
          ? answer.message.slice(0, 300)
          : `TikTok answered ${response.status}`,
        response.status,
        code,
        tiktokErrorKind(response.ok ? 200 : response.status, code),
      );
    },
  };
}
