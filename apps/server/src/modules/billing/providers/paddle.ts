import { createHmac, timingSafeEqual } from "node:crypto";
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

const PADDLE_SANDBOX_BASE_URL = "https://sandbox-api.paddle.com";
const PADDLE_PRODUCTION_BASE_URL = "https://api.paddle.com";
const REPLAY_WINDOW_SECONDS = 300;
const HEX_RE = /^[0-9a-fA-F]+$/;

export type PaddleAdapterEnv = Partial<
  Pick<
    Environment,
    | "PADDLE_API_KEY"
    | "PADDLE_WEBHOOK_SECRET"
    | "PADDLE_ENVIRONMENT"
    | "PADDLE_PRICE_PRO"
    | "PADDLE_PRICE_PRO_YEARLY"
    | "PADDLE_PRICE_TEAM"
    | "PADDLE_PRICE_TEAM_YEARLY"
  >
> & {
  PADDLE_ENV?: "sandbox" | "production";
};

export type PaddleAdapterOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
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

function stripPaddlePrefix(id: string): string {
  return id.replace(/^paddle:/, "");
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
 * Generates a valid `Paddle-Signature` header (`ts=<unix>;h1=<hex>`) for
 * webhook verification tests and fixtures.
 */
export function signPaddleWebhook(
  rawBody: string,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000),
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestampSec}:${rawBody}`)
    .digest("hex");
  return `ts=${timestampSec};h1=${digest}`;
}

function parsePaddleSignatureHeader(
  headerValue: string,
): { ts: number; signatures: string[] } | null {
  let ts: number | null = null;
  const signatures: string[] = [];

  for (const part of headerValue.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (key === "ts") {
      if (!/^\d+$/.test(val)) return null;
      ts = Number.parseInt(val, 10);
    } else if (key === "h1" && val.length > 0) {
      signatures.push(val);
    }
  }

  if (ts === null || signatures.length === 0) {
    return null;
  }
  return { ts, signatures };
}

function mapPaddleStatus(
  rawStatus: string | null,
  eventType: string,
): SubscriptionStatus {
  switch (rawStatus) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "paused":
      return "paused";
    case "canceled":
      return "canceled";
    default:
      if (eventType === "subscription.trialing") return "trialing";
      if (eventType === "subscription.past_due") return "past_due";
      if (eventType === "subscription.paused") return "paused";
      if (eventType === "subscription.canceled") return "canceled";
      return "active";
  }
}

function mapPaddleInterval(rawInterval: unknown): BillingInterval | null {
  const interval = asString(rawInterval)?.toLowerCase();
  if (interval === "month") return "month";
  if (interval === "year") return "year";
  return null;
}

const SUBSCRIPTION_UPSERT_EVENTS = new Set([
  "subscription.created",
  "subscription.updated",
  "subscription.activated",
  "subscription.trialing",
  "subscription.past_due",
  "subscription.paused",
  "subscription.resumed",
]);

function extractErrorMessage(body: unknown, fallback: string): string {
  if (isRecord(body) && isRecord(body.error)) {
    const detail = asString(body.error.detail);
    if (detail) return detail;
  }
  return fallback;
}

/**
 * Paddle Billing Merchant of Record adapter (PRD 177).
 */
export function createPaddleAdapter(
  env: PaddleAdapterEnv,
  options: PaddleAdapterOptions = {},
): PaymentProviderAdapter {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  const paddleEnv = env.PADDLE_ENV ?? env.PADDLE_ENVIRONMENT ?? "sandbox";
  const baseUrl =
    paddleEnv === "production"
      ? PADDLE_PRODUCTION_BASE_URL
      : PADDLE_SANDBOX_BASE_URL;

  function missingEnvVars(): string[] {
    const record = env as Record<string, unknown>;
    return paymentProviderMeta.paddle.requiredEnvVars.filter((key) => {
      const value = record[key];
      return value === undefined || value === null || value === "";
    });
  }

  function isConfigured(): boolean {
    return missingEnvVars().length === 0;
  }

  function resolvePriceId(
    plan: PaidPlanId,
    interval: BillingInterval,
  ): string | null {
    if (plan === "pro") {
      return interval === "year"
        ? (asString(env.PADDLE_PRICE_PRO_YEARLY) ?? null)
        : (asString(env.PADDLE_PRICE_PRO) ?? null);
    }
    return interval === "year"
      ? (asString(env.PADDLE_PRICE_TEAM_YEARLY) ?? null)
      : (asString(env.PADDLE_PRICE_TEAM) ?? null);
  }

  function resolvePlanFromPriceId(
    priceId: string | null,
  ): { plan: PaidPlanId; interval: BillingInterval } | null {
    if (!priceId) return null;
    if (env.PADDLE_PRICE_PRO && priceId === env.PADDLE_PRICE_PRO) {
      return { plan: "pro", interval: "month" };
    }
    if (
      env.PADDLE_PRICE_PRO_YEARLY &&
      priceId === env.PADDLE_PRICE_PRO_YEARLY
    ) {
      return { plan: "pro", interval: "year" };
    }
    if (env.PADDLE_PRICE_TEAM && priceId === env.PADDLE_PRICE_TEAM) {
      return { plan: "team", interval: "month" };
    }
    if (
      env.PADDLE_PRICE_TEAM_YEARLY &&
      priceId === env.PADDLE_PRICE_TEAM_YEARLY
    ) {
      return { plan: "team", interval: "year" };
    }
    return null;
  }

  function soldPlans(): { sold: PaidPlanId[]; yearly: PaidPlanId[] } {
    const sold: PaidPlanId[] = [];
    const yearly: PaidPlanId[] = [];
    if (env.PADDLE_PRICE_PRO || env.PADDLE_PRICE_PRO_YEARLY) {
      sold.push("pro");
    }
    if (env.PADDLE_PRICE_TEAM || env.PADDLE_PRICE_TEAM_YEARLY) {
      sold.push("team");
    }
    if (env.PADDLE_PRICE_PRO_YEARLY) {
      yearly.push("pro");
    }
    if (env.PADDLE_PRICE_TEAM_YEARLY) {
      yearly.push("team");
    }
    return { sold, yearly };
  }

  async function paddleRawRequest(
    path: string,
    payload?: Record<string, unknown>,
    method: "GET" | "POST" | "PATCH" = "POST",
  ): Promise<unknown> {
    const apiKey = asString(env.PADDLE_API_KEY);
    if (!apiKey) {
      throw new HTTPException(503, {
        message: "Paddle Billing API key is not configured.",
      });
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
    } catch {
      throw new HTTPException(502, {
        message: "Unable to reach Paddle Billing API.",
      });
    }

    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }

    if (!response.ok) {
      throw new HTTPException(502, {
        message: extractErrorMessage(
          json,
          `Paddle Billing API returned HTTP ${response.status}.`,
        ),
      });
    }

    if (!isRecord(json) || json.data === undefined) {
      throw new HTTPException(502, {
        message: "Unexpected response payload from Paddle Billing API.",
      });
    }
    return json.data;
  }

  async function paddleRequest(
    path: string,
    payload?: Record<string, unknown>,
    method: "GET" | "POST" | "PATCH" = "POST",
  ): Promise<JsonRecord> {
    const data = await paddleRawRequest(path, payload, method);
    if (!isRecord(data)) {
      throw new HTTPException(502, {
        message: "Unexpected response payload from Paddle Billing API.",
      });
    }
    return data;
  }

  async function createPlanCheckout(
    input: ProviderCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    if (!asString(env.PADDLE_API_KEY)) {
      throw new HTTPException(503, {
        message: "Paddle Billing API key is not configured.",
      });
    }

    const priceId = resolvePriceId(input.plan, input.interval);
    if (!priceId) {
      throw new HTTPException(400, {
        message: `Paddle price for ${input.plan} (${input.interval}) is not configured.`,
      });
    }

    const body: Record<string, unknown> = {
      items: [
        {
          price_id: priceId,
          quantity: Math.max(1, input.quantity),
        },
      ],
      custom_data: {
        ...input.metadata,
        organizationId: input.organizationId,
        userId: input.userId,
        plan: input.plan,
        interval: input.interval,
      },
      checkout: {
        url: input.successUrl,
      },
    };

    if (input.customerId) {
      body.customer_id = stripPaddlePrefix(input.customerId);
    } else if (input.userEmail) {
      body.customer_email = input.userEmail;
    }

    const data = await paddleRequest("/transactions", body);
    const checkout = isRecord(data.checkout) ? data.checkout : null;
    const url = asString(checkout?.url);
    if (!url) {
      throw new HTTPException(502, {
        message: "Paddle transaction response did not include a checkout URL.",
      });
    }

    return {
      url,
      providerSessionId: asString(data.id),
    };
  }

  async function createCustomerPortal(
    input: ProviderPortalInput,
  ): Promise<ProviderPortalResult> {
    if (!asString(env.PADDLE_API_KEY)) {
      throw new HTTPException(503, {
        message: "Paddle Billing API key is not configured.",
      });
    }

    const customerId = stripPaddlePrefix(input.providerCustomerId);
    if (!customerId) {
      throw new HTTPException(400, {
        message: "Missing Paddle customer ID.",
      });
    }

    const payload: Record<string, unknown> = {};
    if (input.providerSubscriptionId) {
      const subId = stripPaddlePrefix(input.providerSubscriptionId);
      if (subId) {
        payload.subscription_ids = [subId];
      }
    }

    const data = await paddleRequest(
      `/customers/${encodeURIComponent(customerId)}/portal-sessions`,
      payload,
    );
    const urls = isRecord(data.urls) ? data.urls : null;
    const general = urls && isRecord(urls.general) ? urls.general : null;
    const overviewUrl = asString(general?.overview);
    if (!overviewUrl) {
      throw new HTTPException(502, {
        message: "Paddle portal session response did not include a portal URL.",
      });
    }

    return { url: overviewUrl };
  }

  async function verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Headers,
  ): Promise<WebhookVerificationResult> {
    const secret = asString(env.PADDLE_WEBHOOK_SECRET);
    if (!secret) {
      return {
        ok: false,
        status: 503,
        code: "PROVIDER_NOT_CONFIGURED",
        message: "Paddle webhook secret is not configured.",
      };
    }

    const signatureHeader = headers.get("paddle-signature");
    if (!signatureHeader) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Missing Paddle-Signature header.",
      };
    }

    const parsedSig = parsePaddleSignatureHeader(signatureHeader);
    if (!parsedSig) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Malformed Paddle-Signature header.",
      };
    }

    const nowSec = Math.floor(now().getTime() / 1000);
    if (Math.abs(nowSec - parsedSig.ts) > REPLAY_WINDOW_SECONDS) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Paddle webhook timestamp is outside the replay window.",
      };
    }

    const expectedHex = createHmac("sha256", secret)
      .update(`${parsedSig.ts}:${rawBody}`)
      .digest("hex");
    const matched = parsedSig.signatures.some((sig) =>
      safeCompareHex(sig, expectedHex),
    );
    if (!matched) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_SIGNATURE",
        message: "Invalid Paddle webhook signature.",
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
        message: "Invalid Paddle webhook JSON payload.",
      };
    }

    if (!isRecord(payload)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message: "Paddle webhook payload must be a JSON object.",
      };
    }

    const externalEventId = asString(payload.event_id);
    const eventType = asString(payload.event_type);
    const data = isRecord(payload.data) ? payload.data : null;
    if (!externalEventId || !eventType || !data) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message:
          "Paddle webhook payload is missing event_id, event_type, or data.",
      };
    }

    const occurredAt = asString(payload.occurred_at) ?? now().toISOString();
    const customData = isRecord(data.custom_data) ? data.custom_data : {};
    const organizationId =
      asString(customData.organizationId) ??
      asString(customData.organization_id);
    const userId = asString(customData.userId) ?? asString(customData.user_id);

    const items = Array.isArray(data.items) ? data.items : [];
    const firstItem = items.length > 0 && isRecord(items[0]) ? items[0] : null;
    const itemPrice =
      firstItem && isRecord(firstItem.price) ? firstItem.price : null;
    const itemUnitPrice =
      itemPrice && isRecord(itemPrice.unit_price) ? itemPrice.unit_price : null;
    const itemBillingCycle =
      itemPrice && isRecord(itemPrice.billing_cycle)
        ? itemPrice.billing_cycle
        : null;
    const dataBillingCycle = isRecord(data.billing_cycle)
      ? data.billing_cycle
      : null;

    const providerPriceId =
      asString(itemPrice?.id) ?? asString(firstItem?.price_id);
    const fromPrice = resolvePlanFromPriceId(providerPriceId);
    const planFromCustom = paidPlanIdSchema.safeParse(customData.plan);
    const plan: PaidPlanId | null = planFromCustom.success
      ? planFromCustom.data
      : (fromPrice?.plan ?? null);

    const intervalFromCustom = billingIntervalSchema.safeParse(
      customData.interval,
    );
    const interval: BillingInterval | null = intervalFromCustom.success
      ? intervalFromCustom.data
      : (mapPaddleInterval(itemBillingCycle?.interval) ??
        mapPaddleInterval(dataBillingCycle?.interval) ??
        fromPrice?.interval ??
        null);

    const quantity = asPositiveInt(firstItem?.quantity);
    const itemAmount = parseMinorAmount(itemUnitPrice?.amount);
    const currency =
      asString(data.currency_code)?.toLowerCase() ??
      asString(itemUnitPrice?.currency_code)?.toLowerCase() ??
      null;
    const providerCustomerId = asString(data.customer_id);

    if (
      SUBSCRIPTION_UPSERT_EVENTS.has(eventType) ||
      eventType === "subscription.canceled"
    ) {
      const isCanceled = eventType === "subscription.canceled";
      const status = isCanceled
        ? "canceled"
        : mapPaddleStatus(asString(data.status), eventType);
      const currentPeriod = isRecord(data.current_billing_period)
        ? data.current_billing_period
        : null;
      const scheduledChange = isRecord(data.scheduled_change)
        ? data.scheduled_change
        : null;
      const itemTrialDates =
        firstItem && isRecord(firstItem.trial_dates)
          ? firstItem.trial_dates
          : null;
      const dataTrialDates = isRecord(data.trial_dates)
        ? data.trial_dates
        : null;
      const trialDates = itemTrialDates ?? dataTrialDates;
      const canceledAt =
        asString(data.canceled_at) ?? (isCanceled ? occurredAt : null);

      const event: NormalizedBillingEvent = {
        provider: "paddle",
        externalEventId,
        type: isCanceled ? "subscription.canceled" : "subscription.upserted",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asString(data.id),
        providerPriceId,
        plan,
        status,
        interval,
        quantity,
        amountMinor: itemAmount,
        currency,
        cancelAtPeriodEnd: isCanceled || scheduledChange?.action === "cancel",
        currentPeriodStart: asString(currentPeriod?.starts_at),
        currentPeriodEnd: asString(currentPeriod?.ends_at),
        trialStart: asString(trialDates?.starts_at),
        trialEnd: asString(trialDates?.ends_at),
        canceledAt,
        endedAt: status === "canceled" ? (canceledAt ?? occurredAt) : null,
        summary: `Paddle ${eventType} (${status})`,
      };
      return { ok: true, event };
    }

    if (
      eventType === "transaction.completed" ||
      eventType === "transaction.paid" ||
      eventType === "transaction.payment_failed"
    ) {
      const details = isRecord(data.details) ? data.details : null;
      const totals =
        details && isRecord(details.totals) ? details.totals : null;
      const payments = Array.isArray(data.payments) ? data.payments : [];
      const firstPayment =
        payments.length > 0 && isRecord(payments[0]) ? payments[0] : null;
      const amountMinor =
        parseMinorAmount(totals?.total) ??
        parseMinorAmount(firstPayment?.amount) ??
        itemAmount;
      const txCurrency =
        asString(data.currency_code)?.toLowerCase() ??
        asString(totals?.currency_code)?.toLowerCase() ??
        currency;
      const invoiceId = asString(data.invoice_id) ?? asString(data.id);
      const isFailed = eventType === "transaction.payment_failed";

      const customMetadata = customData
        ? Object.fromEntries(
            Object.entries(customData)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;

      const event: NormalizedBillingEvent = {
        provider: "paddle",
        externalEventId,
        type: isFailed ? "payment.failed" : "payment.succeeded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asString(data.subscription_id),
        providerPriceId,
        plan,
        interval,
        quantity,
        amountMinor,
        currency: txCurrency,
        invoiceId,
        creditPackId: customMetadata?.packId ?? null,
        metadata: customMetadata,
        summary: `Paddle ${eventType}`,
      };
      return { ok: true, event };
    }

    if (
      eventType === "adjustment.created" ||
      eventType === "adjustment.updated"
    ) {
      const action = asString(data.action);
      if (action !== "refund") {
        return {
          ok: true,
          event: null,
          ignoredReason: `Ignored Paddle adjustment action: ${action ?? "unknown"}`,
        };
      }
      const totals = isRecord(data.totals) ? data.totals : null;
      const payoutTotals = isRecord(data.payout_totals)
        ? data.payout_totals
        : null;
      const amountMinor =
        parseMinorAmount(totals?.total) ??
        parseMinorAmount(payoutTotals?.total);
      const invoiceId = asString(data.transaction_id) ?? asString(data.id);

      const refundMeta = customData
        ? Object.fromEntries(
            Object.entries(customData)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;

      const event: NormalizedBillingEvent = {
        provider: "paddle",
        externalEventId,
        type: "payment.refunded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asString(data.subscription_id),
        amountMinor,
        currency,
        invoiceId,
        metadata: refundMeta,
        summary: `Paddle ${eventType} (refund)`,
      };
      return { ok: true, event };
    }

    return {
      ok: true,
      event: null,
      ignoredReason: `Unmapped Paddle event: ${eventType}`,
    };
  }

  async function listInvoices(input: {
    providerCustomerId: string;
    providerSubscriptionId?: string | null;
  }): Promise<Invoice[]> {
    const customerId = stripPaddlePrefix(input.providerCustomerId);
    const data = await paddleRawRequest(
      `/transactions?customer_id=${encodeURIComponent(customerId)}&per_page=24`,
      undefined,
      "GET",
    );
    const items = Array.isArray(data) ? data : [];
    const invoices: Invoice[] = [];
    for (const entry of items) {
      if (!isRecord(entry)) continue;
      const id = asString(entry.id);
      if (!id) continue;
      const status = asString(entry.status);
      if (status === "draft") continue;
      const details = isRecord(entry.details) ? entry.details : null;
      const totals =
        details && isRecord(details.totals) ? details.totals : null;
      const total = parseMinorAmount(totals?.total) ?? 0;
      const currency =
        asString(entry.currency_code)?.toLowerCase() ??
        asString(totals?.currency_code)?.toLowerCase() ??
        "gbp";
      const checkout = isRecord(entry.checkout) ? entry.checkout : null;
      const url = asString(checkout?.url);
      const paid =
        status === "completed" || status === "billed" || status === "paid";
      invoices.push({
        id,
        number: asString(entry.invoice_number),
        status: paid ? "paid" : status,
        total,
        amountPaid: paid ? total : 0,
        currency,
        createdAt: asString(entry.created_at) ?? now().toISOString(),
        hostedInvoiceUrl: url,
        invoicePdf: null,
      });
    }
    return invoices;
  }

  async function pauseSubscription(input: {
    providerSubscriptionId: string;
    resumesAt: Date;
  }): Promise<void> {
    const subId = stripPaddlePrefix(input.providerSubscriptionId);
    await paddleRequest(`/subscriptions/${encodeURIComponent(subId)}/pause`, {
      effective_from: "next_billing_period",
      resume_at: input.resumesAt.toISOString(),
    });
  }

  async function updateSeats(input: {
    providerSubscriptionId: string;
    quantity: number;
  }): Promise<void> {
    const subId = stripPaddlePrefix(input.providerSubscriptionId);
    const current = await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      undefined,
      "GET",
    );
    const items = Array.isArray(current.items) ? current.items : [];
    const firstItem = items.find((item) => isRecord(item));
    const price =
      firstItem && isRecord(firstItem.price) ? firstItem.price : null;
    const priceId = asString(price?.id);
    if (!priceId) {
      throw new HTTPException(502, {
        message: "Paddle subscription has no active price item to resize.",
      });
    }
    await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      {
        items: [{ price_id: priceId, quantity: Math.max(1, input.quantity) }],
        proration_billing_mode: "prorated_next_billing_period",
      },
      "PATCH",
    );
  }

  async function switchInterval(input: {
    providerSubscriptionId: string;
    plan: PaidPlanId;
    interval: BillingInterval;
  }): Promise<void> {
    const priceId = resolvePriceId(input.plan, input.interval);
    if (!priceId) {
      throw new HTTPException(409, {
        message: `Paddle price for ${input.plan} (${input.interval}) is not configured.`,
      });
    }
    const subId = stripPaddlePrefix(input.providerSubscriptionId);
    const current = await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      undefined,
      "GET",
    );
    const items = Array.isArray(current.items) ? current.items : [];
    const firstItem = items.find((item) => isRecord(item));
    const quantity =
      firstItem &&
      typeof firstItem.quantity === "number" &&
      firstItem.quantity > 0
        ? firstItem.quantity
        : 1;
    await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      {
        items: [{ price_id: priceId, quantity }],
        proration_billing_mode: "prorated_immediately",
      },
      "PATCH",
    );
  }

  async function createOneTimeCheckout(
    input: ProviderOneTimeCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    if (!asString(env.PADDLE_API_KEY)) {
      throw new HTTPException(503, {
        message: "Paddle Billing API key is not configured.",
      });
    }
    const currencyCode = input.currency.toUpperCase();
    const lines =
      input.lines && input.lines.length > 0
        ? input.lines
        : [
            {
              name: input.title,
              description: input.description,
              unitAmount: input.amountMinor,
              quantity: 1,
            },
          ];
    const items = lines.map((line) => ({
      quantity: Math.max(1, line.quantity),
      price: {
        description: line.description ?? line.name,
        name: line.name,
        unit_price: {
          amount: String(Math.max(0, Math.round(line.unitAmount))),
          currency_code: currencyCode,
        },
        product: {
          name: line.name,
          tax_category: "standard",
        },
      },
    }));
    const body: Record<string, unknown> = {
      items,
      currency_code: currencyCode,
      custom_data: input.metadata,
      checkout: {
        url: input.successUrl,
      },
    };
    if (input.customerId) {
      body.customer_id = stripPaddlePrefix(input.customerId);
    } else if (input.customerEmail) {
      body.customer_email = input.customerEmail;
    }

    const data = await paddleRequest("/transactions", body);
    const checkout = isRecord(data.checkout) ? data.checkout : null;
    const url = asString(checkout?.url);
    if (!url) {
      throw new HTTPException(502, {
        message:
          "Paddle one-time transaction response did not include a checkout URL.",
      });
    }
    return {
      url,
      providerSessionId: asString(data.id),
    };
  }

  async function refundPayment(
    input: ProviderRefundInput,
  ): Promise<ProviderRefundResult> {
    const transactionId = stripPaddlePrefix(input.providerPaymentId);
    const data = await paddleRequest("/adjustments", {
      action: "refund",
      transaction_id: transactionId,
      reason: input.reason ?? "requested_by_customer",
      type: input.amountMinor !== undefined ? "partial" : "full",
      ...(input.amountMinor !== undefined
        ? {
            items: [
              {
                type: "partial",
                amount: String(Math.max(0, Math.round(input.amountMinor))),
              },
            ],
          }
        : {}),
    });
    const totals = isRecord(data.totals) ? data.totals : null;
    return {
      id: asString(data.id) ?? `adj_${transactionId}`,
      status: asString(data.status) ?? "approved",
      amount:
        parseMinorAmount(totals?.total) ??
        Math.max(0, Math.round(input.amountMinor ?? 0)),
    };
  }

  return {
    id: "paddle",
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
