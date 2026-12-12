import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  type BillingInterval,
  billingIntervalSchema,
  type Invoice,
  type NormalizedBillingEvent,
  type PaidPlanId,
  paidPlanIdSchema,
  paymentProviderMeta,
  type SubscriptionStatus,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../../config/env.js";
import type { Logger } from "../../../lib/logger.js";
import type {
  PaymentProviderAdapter,
  ProviderCheckoutInput,
  ProviderCheckoutResult,
  ProviderOneTimeCheckoutInput,
  ProviderPortalInput,
  ProviderPortalResult,
  ProviderRefundInput,
  ProviderRefundResult,
  WebhookVerificationResult,
} from "./types.js";

const LEMONSQUEEZY_BASE_URL = "https://api.lemonsqueezy.com/v1";
const JSON_API_MEDIA_TYPE = "application/vnd.api+json";
const REQUEST_TIMEOUT_MS = 15_000;
const HEX_RE = /^[0-9a-fA-F]+$/;

export type LemonSqueezyAdapterEnv = Partial<
  Pick<
    Environment,
    | "NODE_ENV"
    | "LEMONSQUEEZY_API_KEY"
    | "LEMONSQUEEZY_STORE_ID"
    | "LEMONSQUEEZY_WEBHOOK_SECRET"
    | "LEMONSQUEEZY_VARIANT_PRO"
    | "LEMONSQUEEZY_VARIANT_PRO_YEARLY"
    | "LEMONSQUEEZY_VARIANT_TEAM"
    | "LEMONSQUEEZY_VARIANT_TEAM_YEARLY"
    | "LEMONSQUEEZY_ONETIME_VARIANT_ID"
  >
>;

export type LemonSqueezyAdapterOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  logger?: Pick<Logger, "warn">;
  isProduction?: boolean;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function asIdString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function asPositiveInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function parseMinorAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.abs(Math.round(value));
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    return Math.abs(Number.parseInt(value.trim(), 10));
  }
  return null;
}

function stripLemonSqueezyPrefix(id: string): string {
  return id.replace(/^lemonsqueezy:/, "");
}

function safeCompareHex(actualHex: string, expectedHex: string): boolean {
  if (
    !HEX_RE.test(actualHex) ||
    !HEX_RE.test(expectedHex) ||
    actualHex.length !== expectedHex.length
  ) {
    return false;
  }
  const actual = Buffer.from(actualHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length || actual.length === 0) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

/**
 * Generates a valid `X-Signature` hex HMAC-SHA256 digest for Lemon Squeezy
 * webhook verification tests and fixtures.
 */
export function signLemonSqueezyWebhook(
  rawBody: string,
  secret: string,
): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

function mapLemonSqueezyStatus(
  rawStatus: string | null,
  eventName: string,
): SubscriptionStatus {
  switch (rawStatus) {
    case "on_trial":
      return "trialing";
    case "active":
      return "active";
    case "paused":
      return "paused";
    case "past_due":
      return "past_due";
    case "unpaid":
      return "unpaid";
    case "cancelled":
    case "expired":
      return "canceled";
    default:
      if (eventName === "subscription_paused") return "paused";
      if (
        eventName === "subscription_cancelled" ||
        eventName === "subscription_expired"
      ) {
        return "canceled";
      }
      return "active";
  }
}

const SUBSCRIPTION_UPSERT_EVENTS = new Set([
  "subscription_created",
  "subscription_updated",
  "subscription_resumed",
  "subscription_unpaused",
  "subscription_paused",
]);

function extractErrorMessage(body: unknown, fallback: string): string {
  if (isRecord(body) && Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0];
    if (isRecord(first)) {
      const detail = asString(first.detail) ?? asString(first.title);
      if (detail) return detail;
    }
  }
  return fallback;
}

function derivePeriodStart(
  renewsAt: string | null,
  interval: BillingInterval | null,
  fallback: string | null,
): string | null {
  if (!renewsAt || !interval) return fallback;
  const end = new Date(renewsAt);
  if (Number.isNaN(end.getTime())) return fallback;
  const start = new Date(end.getTime());
  if (interval === "year") {
    start.setUTCFullYear(start.getUTCFullYear() - 1);
  } else {
    start.setUTCMonth(start.getUTCMonth() - 1);
  }
  return start.toISOString();
}

function hasOneTimeMetadata(customData: JsonRecord): boolean {
  return Boolean(
    asIdString(customData.storeOrderId) ||
      asIdString(customData.giftId) ||
      asIdString(customData.packId) ||
      asString(customData.kind) === "credit_topup",
  );
}

/**
 * Lemon Squeezy Merchant of Record adapter (PRD 177).
 */
export function createLemonSqueezyAdapter(
  env: LemonSqueezyAdapterEnv,
  options: LemonSqueezyAdapterOptions = {},
): PaymentProviderAdapter {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const isProduction = options.isProduction ?? env.NODE_ENV === "production";

  function missingEnvVars(): string[] {
    const record = env as Record<string, unknown>;
    return paymentProviderMeta.lemonsqueezy.requiredEnvVars.filter((key) => {
      return asString(record[key]) === null;
    });
  }

  function isConfigured(): boolean {
    return missingEnvVars().length === 0;
  }

  function resolveVariantId(
    plan: PaidPlanId,
    interval: BillingInterval,
  ): string | null {
    if (plan === "pro") {
      return interval === "year"
        ? (asString(env.LEMONSQUEEZY_VARIANT_PRO_YEARLY) ?? null)
        : (asString(env.LEMONSQUEEZY_VARIANT_PRO) ?? null);
    }
    return interval === "year"
      ? (asString(env.LEMONSQUEEZY_VARIANT_TEAM_YEARLY) ?? null)
      : (asString(env.LEMONSQUEEZY_VARIANT_TEAM) ?? null);
  }

  function resolvePlanFromVariantId(
    variantId: string | null,
  ): { plan: PaidPlanId; interval: BillingInterval } | null {
    if (!variantId) return null;
    const proMonth = asString(env.LEMONSQUEEZY_VARIANT_PRO);
    const proYear = asString(env.LEMONSQUEEZY_VARIANT_PRO_YEARLY);
    const teamMonth = asString(env.LEMONSQUEEZY_VARIANT_TEAM);
    const teamYear = asString(env.LEMONSQUEEZY_VARIANT_TEAM_YEARLY);
    if (proMonth && variantId === proMonth) {
      return { plan: "pro", interval: "month" };
    }
    if (proYear && variantId === proYear) {
      return { plan: "pro", interval: "year" };
    }
    if (teamMonth && variantId === teamMonth) {
      return { plan: "team", interval: "month" };
    }
    if (teamYear && variantId === teamYear) {
      return { plan: "team", interval: "year" };
    }
    return null;
  }

  function soldPlans(): {
    sold: PaidPlanId[];
    monthly: PaidPlanId[];
    yearly: PaidPlanId[];
  } {
    const sold: PaidPlanId[] = [];
    const monthly: PaidPlanId[] = [];
    const yearly: PaidPlanId[] = [];
    const proMonth = asString(env.LEMONSQUEEZY_VARIANT_PRO);
    const proYear = asString(env.LEMONSQUEEZY_VARIANT_PRO_YEARLY);
    const teamMonth = asString(env.LEMONSQUEEZY_VARIANT_TEAM);
    const teamYear = asString(env.LEMONSQUEEZY_VARIANT_TEAM_YEARLY);
    if (proMonth || proYear) sold.push("pro");
    if (teamMonth || teamYear) sold.push("team");
    if (proMonth) monthly.push("pro");
    if (teamMonth) monthly.push("team");
    if (proYear) yearly.push("pro");
    if (teamYear) yearly.push("team");
    return { sold, monthly, yearly };
  }

  async function lemonSqueezyRawRequest(
    path: string,
    init: { method: "GET" | "POST" | "PATCH"; body?: Record<string, unknown> },
  ): Promise<unknown> {
    const apiKey = asString(env.LEMONSQUEEZY_API_KEY);
    if (!apiKey) {
      throw new HTTPException(503, {
        message: "Lemon Squeezy API key is not configured.",
      });
    }

    let response: Response;
    try {
      response = await fetchImpl(`${LEMONSQUEEZY_BASE_URL}${path}`, {
        method: init.method,
        headers: {
          Accept: JSON_API_MEDIA_TYPE,
          ...(init.body ? { "Content-Type": JSON_API_MEDIA_TYPE } : {}),
          Authorization: `Bearer ${apiKey}`,
        },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new HTTPException(502, {
        message: "Unable to reach Lemon Squeezy API.",
      });
    }

    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }

    if (!response.ok) {
      const upstreamDetail = extractErrorMessage(
        json,
        `Lemon Squeezy API returned HTTP ${response.status}.`,
      );
      options.logger?.warn(
        {
          provider: "lemonsqueezy",
          path,
          status: response.status,
          detail: upstreamDetail,
        },
        "Lemon Squeezy API request failed",
      );
      throw new HTTPException(502, {
        message: `Lemon Squeezy API returned HTTP ${response.status}.`,
      });
    }

    if (!isRecord(json) || json.data === undefined) {
      throw new HTTPException(502, {
        message: "Unexpected response payload from Lemon Squeezy API.",
      });
    }
    return json.data;
  }

  async function lemonSqueezyRequest(
    path: string,
    init: { method: "GET" | "POST" | "PATCH"; body?: Record<string, unknown> },
  ): Promise<JsonRecord> {
    const data = await lemonSqueezyRawRequest(path, init);
    if (!isRecord(data)) {
      throw new HTTPException(502, {
        message: "Unexpected response payload from Lemon Squeezy API.",
      });
    }
    return data;
  }

  async function createPlanCheckout(
    input: ProviderCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    const apiKey = asString(env.LEMONSQUEEZY_API_KEY);
    const storeId = asString(env.LEMONSQUEEZY_STORE_ID);
    if (!apiKey || !storeId) {
      throw new HTTPException(503, {
        message: "Lemon Squeezy API key or store ID is not configured.",
      });
    }

    const variantId = resolveVariantId(input.plan, input.interval);
    if (!variantId) {
      throw new HTTPException(400, {
        message: `Lemon Squeezy variant for ${input.plan} (${input.interval}) is not configured.`,
      });
    }

    const checkoutData: Record<string, unknown> = {
      email: input.userEmail,
      custom: {
        ...input.metadata,
        organization_id: input.organizationId,
        user_id: input.userId,
        plan: input.plan,
        interval: input.interval,
      },
    };
    const quantity =
      Number.isInteger(input.quantity) && input.quantity > 0
        ? input.quantity
        : 1;
    if (quantity > 1) {
      checkoutData.variant_quantities = [
        {
          variant_id: Number.isNaN(Number(variantId))
            ? variantId
            : Number(variantId),
          quantity,
        },
      ];
    }

    const data = await lemonSqueezyRequest("/checkouts", {
      method: "POST",
      body: {
        data: {
          type: "checkouts",
          attributes: {
            checkout_data: checkoutData,
            product_options: {
              redirect_url: input.successUrl,
            },
          },
          relationships: {
            store: {
              data: {
                type: "stores",
                id: storeId,
              },
            },
            variant: {
              data: {
                type: "variants",
                id: variantId,
              },
            },
          },
        },
      },
    });

    const attributes = isRecord(data.attributes) ? data.attributes : null;
    const url = asString(attributes?.url);
    if (!url) {
      throw new HTTPException(502, {
        message: "Lemon Squeezy checkout response did not include a URL.",
      });
    }

    return {
      url,
      providerSessionId: asIdString(data.id),
    };
  }

  async function createCustomerPortal(
    input: ProviderPortalInput,
  ): Promise<ProviderPortalResult> {
    if (!asString(env.LEMONSQUEEZY_API_KEY)) {
      throw new HTTPException(503, {
        message: "Lemon Squeezy API key is not configured.",
      });
    }

    const subscriptionId = input.providerSubscriptionId
      ? stripLemonSqueezyPrefix(input.providerSubscriptionId)
      : "";
    const customerId = stripLemonSqueezyPrefix(input.providerCustomerId);

    let path: string;
    if (subscriptionId) {
      path = `/subscriptions/${encodeURIComponent(subscriptionId)}`;
    } else if (customerId) {
      path = `/customers/${encodeURIComponent(customerId)}`;
    } else {
      throw new HTTPException(400, {
        message: "Missing Lemon Squeezy subscription or customer ID.",
      });
    }

    const data = await lemonSqueezyRequest(path, { method: "GET" });
    const attributes = isRecord(data.attributes) ? data.attributes : null;
    const urls =
      attributes && isRecord(attributes.urls) ? attributes.urls : null;
    const portalUrl = asString(urls?.customer_portal);
    if (!portalUrl) {
      throw new HTTPException(502, {
        message:
          "Lemon Squeezy response did not include a customer_portal URL.",
      });
    }

    return { url: portalUrl };
  }

  async function verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Headers,
  ): Promise<WebhookVerificationResult> {
    const secret = asString(env.LEMONSQUEEZY_WEBHOOK_SECRET);
    if (!secret) {
      return {
        ok: false,
        status: 503,
        code: "PROVIDER_NOT_CONFIGURED",
        message: "Lemon Squeezy webhook secret is not configured.",
      };
    }

    const signature = headers.get("x-signature")?.trim();
    if (!signature) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Missing X-Signature header.",
      };
    }

    const expectedHex = signLemonSqueezyWebhook(rawBody, secret);
    if (!safeCompareHex(signature, expectedHex)) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Invalid Lemon Squeezy webhook signature.",
      };
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message: "Invalid Lemon Squeezy webhook JSON payload.",
      };
    }

    if (!isRecord(payload)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message: "Lemon Squeezy webhook payload must be a JSON object.",
      };
    }

    const meta = isRecord(payload.meta) ? payload.meta : null;
    const data = isRecord(payload.data) ? payload.data : null;
    const attrs = data && isRecord(data.attributes) ? data.attributes : null;
    const eventName = asString(meta?.event_name);

    if (!eventName || !data || !attrs) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message:
          "Lemon Squeezy webhook payload is missing meta.event_name or data.attributes.",
      };
    }

    if (isProduction && meta?.test_mode === true) {
      return {
        ok: true,
        event: null,
        ignoredReason: "Ignored Lemon Squeezy test_mode webhook in production",
      };
    }

    const customData =
      meta && isRecord(meta.custom_data) ? meta.custom_data : {};
    const organizationId =
      asIdString(customData.organization_id) ??
      asIdString(customData.organizationId);
    const userId =
      asIdString(customData.user_id) ?? asIdString(customData.userId);

    const dataId = asIdString(data.id);
    const updatedAt =
      asString(attrs.updated_at) ??
      asString(attrs.created_at) ??
      now().toISOString();
    // Never use meta.webhook_id: in Lemon Squeezy it is the static webhook
    // endpoint configuration UUID (identical across every event ever sent).
    const bodyHash = createHash("sha256")
      .update(rawBody)
      .digest("hex")
      .slice(0, 24);
    const externalEventId = `${eventName}:${dataId ?? "unknown"}:${bodyHash}`;
    const occurredAt = updatedAt;

    const firstOrderItem = isRecord(attrs.first_order_item)
      ? attrs.first_order_item
      : null;
    const firstSubItem = isRecord(attrs.first_subscription_item)
      ? attrs.first_subscription_item
      : null;

    const variantId =
      asIdString(attrs.variant_id) ?? asIdString(firstOrderItem?.variant_id);
    const fromVariant = resolvePlanFromVariantId(variantId);

    const planFromCustom = paidPlanIdSchema.safeParse(customData.plan);
    const plan: PaidPlanId | null =
      fromVariant?.plan ??
      (planFromCustom.success ? planFromCustom.data : null);

    const intervalFromCustom = billingIntervalSchema.safeParse(
      customData.interval,
    );
    const interval: BillingInterval | null =
      fromVariant?.interval ??
      (intervalFromCustom.success ? intervalFromCustom.data : null);

    const providerCustomerId = asIdString(attrs.customer_id);
    const currency = asString(attrs.currency)?.toLowerCase() ?? null;
    const quantity = asPositiveInt(firstSubItem?.quantity);

    if (
      SUBSCRIPTION_UPSERT_EVENTS.has(eventName) ||
      eventName === "subscription_cancelled" ||
      eventName === "subscription_expired"
    ) {
      const endsAt = asString(attrs.ends_at);
      const renewsAt = asString(attrs.renews_at);
      const trialEndsAt = asString(attrs.trial_ends_at);
      const rawStatus = asString(attrs.status);
      const endsAtTime = endsAt ? new Date(endsAt).getTime() : Number.NaN;
      const hasGracePeriod =
        !Number.isNaN(endsAtTime) && endsAtTime > now().getTime();
      // In Lemon Squeezy, `subscription_cancelled` enters a paid grace period
      // until `ends_at`; access is only revoked on `subscription_expired` (or
      // when `ends_at` is absent / already in the past).
      const isTerminated =
        eventName === "subscription_expired" ||
        rawStatus === "expired" ||
        ((eventName === "subscription_cancelled" ||
          rawStatus === "cancelled") &&
          !hasGracePeriod);
      const inTrial =
        trialEndsAt !== null &&
        !Number.isNaN(new Date(trialEndsAt).getTime()) &&
        new Date(trialEndsAt).getTime() > now().getTime();
      const status: SubscriptionStatus = isTerminated
        ? "canceled"
        : eventName === "subscription_cancelled" || rawStatus === "cancelled"
          ? inTrial
            ? "trialing"
            : "active"
          : mapLemonSqueezyStatus(rawStatus, eventName);
      const cancelAtPeriodEnd =
        isTerminated ||
        eventName === "subscription_cancelled" ||
        rawStatus === "cancelled" ||
        Boolean(attrs.cancelled);
      const canceledAt = cancelAtPeriodEnd ? updatedAt : null;

      const event: NormalizedBillingEvent = {
        provider: "lemonsqueezy",
        externalEventId,
        type: isTerminated ? "subscription.canceled" : "subscription.upserted",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: dataId,
        providerPriceId: variantId,
        plan,
        status,
        interval,
        quantity,
        amountMinor:
          parseMinorAmount(attrs.total) ?? parseMinorAmount(attrs.subtotal),
        currency,
        cancelAtPeriodEnd,
        currentPeriodStart: derivePeriodStart(
          renewsAt ?? endsAt,
          interval,
          asString(attrs.created_at),
        ),
        currentPeriodEnd: renewsAt ?? endsAt,
        trialStart: null,
        trialEnd: trialEndsAt,
        canceledAt,
        endedAt: isTerminated ? (endsAt ?? updatedAt) : null,
        summary: `Lemon Squeezy ${eventName} (${status})`,
      };
      return { ok: true, event };
    }

    if (
      eventName === "subscription_payment_success" ||
      eventName === "subscription_payment_recovered" ||
      eventName === "order_created"
    ) {
      if (eventName === "order_created") {
        const orderStatus = asString(attrs.status);
        if (orderStatus && orderStatus !== "paid") {
          return {
            ok: true,
            event: null,
            ignoredReason: `Ignored unpaid Lemon Squeezy order (${orderStatus})`,
          };
        }
        // Subscription initial orders also fire subscription_payment_success;
        // skip order_created for subscription variants to prevent double commissions.
        if (fromVariant !== null && !hasOneTimeMetadata(customData)) {
          return {
            ok: true,
            event: null,
            ignoredReason:
              "Subscription order payment handled by subscription_payment_success",
          };
        }
      }
      const customMetadata = customData
        ? Object.fromEntries(
            Object.entries(customData)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;
      const event: NormalizedBillingEvent = {
        provider: "lemonsqueezy",
        externalEventId,
        type: "payment.succeeded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asIdString(attrs.subscription_id),
        providerPriceId: variantId,
        plan,
        interval,
        quantity,
        amountMinor:
          parseMinorAmount(attrs.total) ?? parseMinorAmount(attrs.subtotal),
        currency,
        invoiceId: asIdString(attrs.order_id) ?? dataId,
        creditPackId: customMetadata?.packId ?? null,
        metadata: customMetadata,
        summary: `Lemon Squeezy ${eventName}`,
      };
      return { ok: true, event };
    }

    if (eventName === "subscription_payment_failed") {
      const event: NormalizedBillingEvent = {
        provider: "lemonsqueezy",
        externalEventId,
        type: "payment.failed",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asIdString(attrs.subscription_id),
        providerPriceId: variantId,
        plan,
        interval,
        quantity,
        amountMinor:
          parseMinorAmount(attrs.total) ?? parseMinorAmount(attrs.subtotal),
        currency,
        invoiceId: asIdString(attrs.order_id) ?? dataId,
        summary: `Lemon Squeezy ${eventName}`,
      };
      return { ok: true, event };
    }

    if (
      eventName === "subscription_payment_refunded" ||
      eventName === "order_refunded"
    ) {
      if (
        eventName === "order_refunded" &&
        fromVariant !== null &&
        !hasOneTimeMetadata(customData)
      ) {
        return {
          ok: true,
          event: null,
          ignoredReason:
            "Subscription order refund handled by subscription_payment_refunded",
        };
      }
      const refundMeta = customData
        ? Object.fromEntries(
            Object.entries(customData)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;
      const refundedStatus = asString(attrs.status);
      const totalAmount =
        parseMinorAmount(attrs.total) ?? parseMinorAmount(attrs.subtotal);
      const refundedAmount = parseMinorAmount(attrs.refunded_amount);
      const fullyRefunded =
        attrs.refunded === true ||
        refundedStatus === "refunded" ||
        (refundedAmount !== null &&
          totalAmount !== null &&
          refundedAmount >= totalAmount);
      const event: NormalizedBillingEvent = {
        provider: "lemonsqueezy",
        externalEventId,
        type: "payment.refunded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asIdString(attrs.subscription_id),
        providerPriceId: variantId,
        plan,
        interval,
        quantity,
        amountMinor: refundedAmount ?? totalAmount,
        currency,
        invoiceId: asIdString(attrs.order_id) ?? dataId,
        fullyRefunded,
        metadata: refundMeta,
        summary: `Lemon Squeezy ${eventName}`,
      };
      return { ok: true, event };
    }

    return {
      ok: true,
      event: null,
      ignoredReason: `Unmapped Lemon Squeezy event: ${eventName}`,
    };
  }

  async function listInvoices(input: {
    providerCustomerId: string;
    providerSubscriptionId?: string | null;
  }): Promise<Invoice[]> {
    const subId = input.providerSubscriptionId
      ? stripLemonSqueezyPrefix(input.providerSubscriptionId)
      : null;
    if (!subId) return [];
    const data = await lemonSqueezyRawRequest(
      `/subscription-invoices?filter[subscription_id]=${encodeURIComponent(subId)}`,
      { method: "GET" },
    );
    const items = Array.isArray(data) ? data : [];
    const invoices: Invoice[] = [];
    for (const entry of items) {
      if (!isRecord(entry)) continue;
      const id = asIdString(entry.id);
      const attrs = isRecord(entry.attributes) ? entry.attributes : null;
      if (!id || !attrs) continue;
      const total = parseMinorAmount(attrs.total) ?? 0;
      const status = asString(attrs.status);
      const urls = isRecord(attrs.urls) ? attrs.urls : null;
      const invoiceUrl = asString(urls?.invoice_url);
      invoices.push({
        id,
        number: asIdString(attrs.order_id) ?? id,
        status,
        total,
        amountPaid: status === "paid" ? total : 0,
        currency: asString(attrs.currency)?.toLowerCase() ?? "gbp",
        createdAt: asString(attrs.created_at) ?? now().toISOString(),
        hostedInvoiceUrl: invoiceUrl,
        invoicePdf: null,
      });
    }
    return invoices;
  }

  async function pauseSubscription(input: {
    providerSubscriptionId: string;
    resumesAt: Date;
  }): Promise<void> {
    const subId = stripLemonSqueezyPrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Lemon Squeezy subscription ID.",
      });
    }
    if (Number.isNaN(input.resumesAt.getTime())) {
      throw new HTTPException(400, {
        message: "Invalid resume date for subscription pause.",
      });
    }
    await lemonSqueezyRequest(`/subscriptions/${encodeURIComponent(subId)}`, {
      method: "PATCH",
      body: {
        data: {
          type: "subscriptions",
          id: subId,
          attributes: {
            pause: {
              mode: "void",
              resumes_at: input.resumesAt.toISOString(),
            },
          },
        },
      },
    });
  }

  async function updateSeats(input: {
    providerSubscriptionId: string;
    quantity: number;
  }): Promise<void> {
    const subId = stripLemonSqueezyPrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Lemon Squeezy subscription ID.",
      });
    }
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new HTTPException(400, {
        message: "Seat quantity must be a positive integer.",
      });
    }
    const sub = await lemonSqueezyRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      { method: "GET" },
    );
    const attrs = isRecord(sub.attributes) ? sub.attributes : null;
    const firstItem =
      attrs && isRecord(attrs.first_subscription_item)
        ? attrs.first_subscription_item
        : null;
    const itemId = asIdString(firstItem?.id);
    if (!itemId) {
      throw new HTTPException(502, {
        message: "Lemon Squeezy subscription item could not be resolved.",
      });
    }
    await lemonSqueezyRequest(
      `/subscription-items/${encodeURIComponent(itemId)}`,
      {
        method: "PATCH",
        body: {
          data: {
            type: "subscription-items",
            id: itemId,
            attributes: {
              quantity: input.quantity,
            },
          },
        },
      },
    );
  }

  async function switchInterval(input: {
    providerSubscriptionId: string;
    plan: PaidPlanId;
    interval: BillingInterval;
  }): Promise<void> {
    const variantId = resolveVariantId(input.plan, input.interval);
    if (!variantId) {
      throw new HTTPException(409, {
        message: `Lemon Squeezy variant for ${input.plan} (${input.interval}) is not configured.`,
      });
    }
    const subId = stripLemonSqueezyPrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Lemon Squeezy subscription ID.",
      });
    }
    const numericVariant = Number.isNaN(Number(variantId))
      ? variantId
      : Number(variantId);
    await lemonSqueezyRequest(`/subscriptions/${encodeURIComponent(subId)}`, {
      method: "PATCH",
      body: {
        data: {
          type: "subscriptions",
          id: subId,
          attributes: {
            variant_id: numericVariant,
            invoice_immediately: true,
          },
        },
      },
    });
  }

  async function createOneTimeCheckout(
    input: ProviderOneTimeCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    const apiKey = asString(env.LEMONSQUEEZY_API_KEY);
    const storeId = asString(env.LEMONSQUEEZY_STORE_ID);
    // Never fall back to a recurring subscription variant (LEMONSQUEEZY_VARIANT_PRO):
    // custom_price on a subscription variant enrolls the buyer into recurring billing.
    const variantId = asString(env.LEMONSQUEEZY_ONETIME_VARIANT_ID);
    if (!apiKey || !storeId || !variantId) {
      throw new HTTPException(503, {
        message:
          "Lemon Squeezy one-time checkout requires LEMONSQUEEZY_API_KEY, LEMONSQUEEZY_STORE_ID, and LEMONSQUEEZY_ONETIME_VARIANT_ID (a dedicated one-time variant).",
      });
    }
    const customPrice = Math.round(input.amountMinor);
    if (!Number.isFinite(input.amountMinor) || customPrice <= 0) {
      throw new HTTPException(400, {
        message: "Lemon Squeezy one-time checkout requires a positive amount.",
      });
    }

    const data = await lemonSqueezyRequest("/checkouts", {
      method: "POST",
      body: {
        data: {
          type: "checkouts",
          attributes: {
            custom_price: customPrice,
            product_options: {
              name: input.title,
              ...(input.description ? { description: input.description } : {}),
              redirect_url: input.successUrl,
            },
            checkout_data: {
              ...(input.customerEmail ? { email: input.customerEmail } : {}),
              custom: input.metadata,
            },
          },
          relationships: {
            store: { data: { type: "stores", id: storeId } },
            variant: { data: { type: "variants", id: variantId } },
          },
        },
      },
    });
    const attributes = isRecord(data.attributes) ? data.attributes : null;
    const url = asString(attributes?.url);
    if (!url) {
      throw new HTTPException(502, {
        message: "Lemon Squeezy one-time checkout response had no URL.",
      });
    }
    return {
      url,
      providerSessionId: asIdString(data.id),
    };
  }

  async function refundPayment(
    input: ProviderRefundInput,
  ): Promise<ProviderRefundResult> {
    const orderId = stripLemonSqueezyPrefix(input.providerPaymentId).trim();
    if (!orderId) {
      throw new HTTPException(400, {
        message: "Missing Lemon Squeezy order ID for refund.",
      });
    }
    let partialAmount: number | undefined;
    if (input.amountMinor !== undefined) {
      const rounded = Math.round(input.amountMinor);
      if (!Number.isFinite(input.amountMinor) || rounded <= 0) {
        throw new HTTPException(400, {
          message: "Partial refund amount must be greater than zero.",
        });
      }
      partialAmount = rounded;
    }
    const data = await lemonSqueezyRequest(
      `/orders/${encodeURIComponent(orderId)}/refund`,
      {
        method: "POST",
        body: {
          data: {
            type: "orders",
            id: orderId,
            ...(partialAmount !== undefined
              ? { attributes: { amount: partialAmount } }
              : {}),
          },
        },
      },
    );
    const attrs = isRecord(data.attributes) ? data.attributes : null;
    return {
      id: asIdString(data.id) ?? orderId,
      status: asString(attrs?.status) ?? "refunded",
      amount:
        partialAmount ??
        parseMinorAmount(attrs?.refunded_amount) ??
        parseMinorAmount(attrs?.total) ??
        0,
    };
  }

  return {
    id: "lemonsqueezy",
    isConfigured,
    missingEnvVars,
    soldPlans,
    createPlanCheckout,
    createCustomerPortal,
    verifyAndNormalizeWebhook,
    listInvoices,
    pauseSubscription,
    updateSeats,
    switchInterval,
    createOneTimeCheckout,
    refundPayment,
  };
}
