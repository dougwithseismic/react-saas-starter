/*
 * Canonical tracking & GTM dataLayer contract (PRD 162).
 *
 * One pure mapping table turns any registered event from `analyticsEvents`
 * into:
 *   1. A structured GTM / GA4 `window.dataLayer` payload (standard GA4 event
 *      name, ecommerce reset flag, shared `event_id` for browser+server dedup,
 *      and the original `starter_event` name).
 *   2. A canonical conversion event name for ad platforms (Meta CAPI/Pixel,
 *      Pinterest CAPI, TikTok Events API, GA4 Measurement Protocol, sGTM).
 *   3. Google Consent Mode v2 default/update payloads from the site's cookie
 *      banner state.
 */
import type { AnalyticsEventName, EventProperties } from "./analytics.js";

/** All canonical conversion events sent across ad & analytics platforms. */
export const canonicalConversionEvents = [
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "Subscribe",
  "StartTrial",
  "Lead",
  "CompleteRegistration",
  "Schedule",
  "Search",
] as const;
export type CanonicalConversionEvent =
  (typeof canonicalConversionEvents)[number];

/** One item inside a GA4 / GTM `ecommerce.items` array. */
export type DataLayerEcommerceItem = {
  item_id: string;
  item_name?: string;
  item_variant?: string;
  item_category?: string;
  price?: number;
  quantity?: number;
};

/** Standard GA4 / GTM `ecommerce` payload pushed to `window.dataLayer`. */
export type DataLayerEcommerce = {
  transaction_id?: string;
  currency?: string;
  value?: number;
  items?: DataLayerEcommerceItem[];
};

/** One structured event ready for `window.dataLayer.push(...)`. */
export type DataLayerPayload = {
  event: string;
  starter_event: string;
  event_id: string;
  ecommerce?: DataLayerEcommerce;
  [key: string]: unknown;
};

export type DataLayerPlan = {
  /** GTM best practice: push `{ ecommerce: null }` right before ecommerce events. */
  resetEcommerce: boolean;
  payload: DataLayerPayload;
};

/** Google Consent Mode v2 storage flags. */
export type ConsentModeState = {
  analytics_storage: "granted" | "denied";
  ad_storage: "granted" | "denied";
  ad_user_data: "granted" | "denied";
  ad_personalization: "granted" | "denied";
  functionality_storage: "granted";
  security_storage: "granted";
};

/** Builds a Google Consent Mode v2 payload from analytics & marketing flags. */
export function consentModePayload(consent: {
  analytics: boolean;
  marketing: boolean;
}): ConsentModeState {
  const analyticsState = consent.analytics ? "granted" : "denied";
  const adState = consent.marketing ? "granted" : "denied";
  return {
    analytics_storage: analyticsState,
    ad_storage: adState,
    ad_user_data: adState,
    ad_personalization: adState,
    functionality_storage: "granted",
    security_storage: "granted",
  };
}

/** Converts minor currency units (pence/cents) to major decimal units. */
export function minorToMajor(
  amount: number | undefined | null,
  currency: string | undefined | null,
): number | undefined {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return undefined;
  const zeroDecimal = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX"]);
  const code = (currency ?? "").toUpperCase();
  if (zeroDecimal.has(code)) return Math.round(amount);
  return Math.round(amount) / 100;
}

const ga4EventMap: Partial<Record<AnalyticsEventName, string>> = {
  page_viewed: "page_view",
  page_engaged: "user_engagement",
  link_clicked: "click",
  "store.product_viewed": "view_item",
  "store.added_to_cart": "add_to_cart",
  "store.checkout_started": "begin_checkout",
  "store.purchased": "purchase",
  billing_plans_viewed: "view_item_list",
  "billing.checkout_started": "begin_checkout",
  "billing.subscribed": "subscribe",
  paywall_converted: "subscribe",
  "booking.package_purchased": "purchase",
  "event.ticket_purchased": "purchase",
  "gift.purchased": "purchase",
  "form.submitted": "generate_lead",
  enquiry_sent: "generate_lead",
  subscribed: "generate_lead",
  subscription_confirmed: "generate_lead",
  download_requested: "generate_lead",
  tool_result_emailed: "generate_lead",
  affiliate_applied: "generate_lead",
  support_started: "generate_lead",
  "account.created": "sign_up",
  "session.created": "login",
  "course.enrolled": "sign_up",
  "event.registered": "sign_up",
  "community.joined": "sign_up",
  booking_opened: "schedule",
  "booking.booked": "schedule",
  glossary_searched: "search",
  site_searched: "search",
  video_started: "video_start",
  video_progress: "video_progress",
  video_completed: "video_complete",
  overlay_shown: "view_promotion",
  overlay_converted: "select_promotion",
  paywall_shown: "view_promotion",
  paywall_clicked: "select_promotion",
  event_viewed: "view_item",
  newsletter_post_viewed: "view_item",
  newsletter_podcast_played: "video_start",
};

const ecommerceEvents = new Set<string>([
  "view_item",
  "view_item_list",
  "add_to_cart",
  "begin_checkout",
  "purchase",
  "subscribe",
]);

/**
 * Maps any canonical `analyticsEvents` entry to its canonical ad-platform
 * conversion event name, or `null` for non-conversion telemetry.
 */
export function toConversionEvent(
  name: string,
  properties: Record<string, unknown> = {},
): CanonicalConversionEvent | null {
  switch (name) {
    case "page_viewed":
      return "PageView";
    case "store.product_viewed":
    case "event_viewed":
    case "newsletter_post_viewed":
    case "billing_plans_viewed":
      return "ViewContent";
    case "store.added_to_cart":
      return "AddToCart";
    case "store.checkout_started":
    case "billing.checkout_started":
      return "InitiateCheckout";
    case "store.purchased":
    case "event.ticket_purchased":
    case "booking.package_purchased":
    case "gift.purchased":
      return "Purchase";
    case "billing.subscribed":
    case "paywall_converted":
      return properties.trial === true ? "StartTrial" : "Subscribe";
    case "form.submitted":
    case "enquiry_sent":
    case "subscribed":
    case "subscription_confirmed":
    case "download_requested":
    case "tool_result_emailed":
    case "affiliate_applied":
    case "support_started":
      return "Lead";
    case "account.created":
    case "course.enrolled":
    case "event.registered":
    case "community.joined":
      return "CompleteRegistration";
    case "auth_flow_completed":
      return properties.action === "signup" ? "CompleteRegistration" : null;
    case "booking_opened":
    case "booking.booked":
      return "Schedule";
    case "site_searched":
    case "glossary_searched":
      return "Search";
    default:
      return null;
  }
}

/**
 * Turns any canonical event + scalar properties into a structured GTM / GA4
 * `window.dataLayer` push plan with shared `event_id` and ecommerce structure.
 */
export function toDataLayerEvent(
  name: string,
  properties: EventProperties = {},
  options: {
    eventId: string;
    pagePath?: string;
    pageLocation?: string;
    ecommerce?: DataLayerEcommerce;
  },
): DataLayerPlan {
  let ga4Name =
    ga4EventMap[name as AnalyticsEventName] ?? name.replaceAll(".", "_");
  if (name === "auth_flow_completed") {
    if (properties.action === "signup") ga4Name = "sign_up";
    else if (properties.action === "signin") ga4Name = "login";
  }
  if (
    (name === "billing.subscribed" || name === "paywall_converted") &&
    properties.trial === true
  ) {
    ga4Name = "start_trial";
  }

  const extra: Record<string, unknown> = { ...properties };
  if (name === "page_viewed") {
    if (typeof properties.path === "string") extra.page_path = properties.path;
    else if (options.pagePath) extra.page_path = options.pagePath;
    if (options.pageLocation) extra.page_location = options.pageLocation;
  }
  if (name === "site_searched" || name === "glossary_searched") {
    if (typeof properties.q === "string") extra.search_term = properties.q;
  }

  let ecommerce = options.ecommerce;
  if (!ecommerce && ecommerceEvents.has(ga4Name)) {
    const currency =
      typeof properties.currency === "string"
        ? properties.currency.toUpperCase()
        : undefined;
    const value =
      typeof properties.amount === "number"
        ? minorToMajor(properties.amount, currency)
        : undefined;
    const itemId =
      typeof properties.product === "string"
        ? properties.product
        : typeof properties.plan === "string"
          ? properties.plan
          : typeof properties.event === "string"
            ? properties.event
            : typeof properties.package === "string"
              ? properties.package
              : typeof properties.post === "string"
                ? properties.post
                : undefined;
    const items: DataLayerEcommerceItem[] | undefined = itemId
      ? [
          {
            item_id: itemId,
            ...(typeof properties.variant === "string"
              ? { item_variant: properties.variant }
              : {}),
            ...(value !== undefined ? { price: value } : {}),
            quantity:
              typeof properties.quantity === "number" ? properties.quantity : 1,
          },
        ]
      : undefined;
    if (currency || value !== undefined || items) {
      ecommerce = {
        ...(typeof properties.order === "string"
          ? { transaction_id: properties.order }
          : {}),
        ...(currency ? { currency } : {}),
        ...(value !== undefined ? { value } : {}),
        ...(items ? { items } : {}),
      };
    }
  }

  const payload: DataLayerPayload = {
    ...extra,
    event: ga4Name,
    starter_event: name,
    event_id: options.eventId,
    ...(ecommerce ? { ecommerce } : {}),
  };

  return {
    resetEcommerce: Boolean(ecommerce),
    payload,
  };
}
