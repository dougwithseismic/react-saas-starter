/*
 * Pinterest's Conversions API (PRD 103, part C2): the store's events, sent
 * from the server to the ad account, with the feed's ids in them so they
 * match the catalogue. The only code that talks to Pinterest; tests pass a
 * fake fetch. The token goes in the Authorization header, never the address.
 */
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

export type PinterestConfig = {
  adAccountId: string | null;
  token: string | null;
};

export function pinterestConfig(env: Environment): PinterestConfig {
  return {
    adAccountId: env.PINTEREST_AD_ACCOUNT_ID ?? null,
    token: env.PINTEREST_CONVERSIONS_TOKEN ?? null,
  };
}

/** Pinterest's variables still unset, by name. */
export const missingPinterestSettings = (config: PinterestConfig) =>
  [
    config.adAccountId ? null : "PINTEREST_AD_ACCOUNT_ID",
    config.token ? null : "PINTEREST_CONVERSIONS_TOKEN",
  ].filter((name): name is string => name !== null);

// Pinterest's standard events for canonical conversion names (PRD 103 & 162).
const names: Record<import("@repo/contracts").MetaEventName, string> = {
  PageView: "page_visit",
  ViewContent: "page_visit",
  AddToCart: "add_to_cart",
  InitiateCheckout: "initiate_checkout",
  Purchase: "checkout",
  Subscribe: "custom",
  StartTrial: "custom",
  Lead: "lead",
  CompleteRegistration: "signup",
  Schedule: "lead",
  Search: "search",
};

/** The event as Pinterest takes it. */
export function pinterestEvent(
  event: ServerEvent,
  { limitedDataUse }: { limitedDataUse: boolean },
): Record<string, unknown> {
  const { person, data } = event;
  const user: Record<string, unknown> = {};
  if (person.email) user.em = [hashEmail(person.email)];
  const phone = person.phone ? hashPhone(person.phone) : null;
  if (phone) user.ph = [phone];
  const country = countryCode(person.country);
  if (country) user.country = [sha256(country)];
  if (person.visitorId) user.external_id = [sha256(person.visitorId)];
  if (person.ip) user.client_ip_address = person.ip;
  if (person.userAgent) user.client_user_agent = person.userAgent.slice(0, 500);
  const clickId = person.epik ?? clickIdFrom(event.page, "epik");
  if (clickId) user.click_id = clickId.slice(0, 200);
  // Pinterest takes money as text.
  const money = (value: number | undefined) =>
    value === undefined ? undefined : String(value);
  const custom: Record<string, unknown> = {
    ...(data.currency ? { currency: data.currency } : {}),
    ...(data.value !== undefined ? { value: money(data.value) } : {}),
    content_ids: data.content_ids,
    ...(data.contents
      ? {
          contents: data.contents.map((item) => ({
            id: item.id,
            quantity: item.quantity,
            ...(item.item_price !== undefined
              ? { item_price: money(item.item_price) }
              : {}),
          })),
        }
      : {}),
    ...(data.num_items !== undefined ? { num_items: data.num_items } : {}),
    ...(data.order_id ? { order_id: data.order_id } : {}),
    ...(data.search_string ? { search_string: data.search_string } : {}),
    ...(data.content_name ? { content_name: data.content_name } : {}),
    // Limited Data Processing: Pinterest's restricted use, for the US
    // states whose laws ask for it, as Meta's Limited Data Use does.
    ...(limitedDataUse ? { opt_out_type: "ldp" } : {}),
  };
  return {
    event_name: names[event.name],
    action_source: "web",
    event_time: event.time,
    event_id: event.eventId,
    ...(event.page ? { event_source_url: event.page } : {}),
    opt_out: false,
    user_data: user,
    custom_data: custom,
  };
}

/**
 * What kind of no Pinterest gave, by its status (see SendErrorKind): 404
 * is an ad account the token can't reach.
 */
export const pinterestErrorKind = (status: number) =>
  statusErrorKind(status, [400, 422]);

/** Pinterest's Conversions API over fetch; null until both keys are set. */
export function createPinterest(
  config: PinterestConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): EventSender | null {
  const { adAccountId, token } = config;
  if (!adAccountId || !token) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    batchSize: 500,
    // Pinterest asks for events within the hour and states no limit: a
    // week, as Meta's.
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    async send(payloads, testCode) {
      const response = await platformFetch(
        "Pinterest",
        request,
        timeoutMs,
        `https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(adAccountId)}/events${testCode ? "?test=true" : ""}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ data: payloads }),
        },
      );
      const answer = (await response.json().catch(() => null)) as {
        code?: unknown;
        message?: unknown;
        events?: unknown;
      } | null;
      if (!response.ok) {
        const code =
          typeof answer?.code === "number" || typeof answer?.code === "string"
            ? answer.code
            : null;
        throw new PlatformError(
          typeof answer?.message === "string"
            ? answer.message.slice(0, 300)
            : `Pinterest answered ${response.status}`,
          response.status,
          code,
          pinterestErrorKind(response.status),
        );
      }
      // One answer per event, in order: a failed one says why.
      const each = Array.isArray(answer?.events) ? answer.events : [];
      return payloads.map((_, index) => {
        const one = each[index] as
          | { status?: unknown; error_message?: unknown }
          | undefined;
        if (one?.status !== "failed") return null;
        return typeof one.error_message === "string" && one.error_message
          ? one.error_message
          : "Pinterest refused the event";
      });
    },
  };
}
