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

const PADDLE_SANDBOX_BASE_URL = "https://sandbox-api.paddle.com";
const PADDLE_PRODUCTION_BASE_URL = "https://api.paddle.com";
const REPLAY_WINDOW_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_SIGNATURE_CANDIDATES = 10;
const HEX_RE = /^[0-9a-fA-F]+$/;
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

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
>;

export type PaddleAdapterOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  logger?: Pick<Logger, "warn">;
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

function parseNonNegativeMinorAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    return rounded >= 0 ? rounded : null;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function parseAbsMinorAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.abs(Math.round(value));
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isSafeInteger(parsed) ? Math.abs(parsed) : null;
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
): { ts: number; tsRaw: string; signatures: string[] } | null {
  let ts: number | null = null;
  let tsRaw: string | null = null;
  const signatures: string[] = [];

  for (const part of headerValue.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (key === "ts") {
      if (ts !== null || !/^\d+$/.test(val)) return null;
      const parsed = Number.parseInt(val, 10);
      if (!Number.isSafeInteger(parsed)) return null;
      ts = parsed;
      tsRaw = val;
    } else if (key === "h1" && val.length > 0) {
      if (signatures.length < MAX_SIGNATURE_CANDIDATES) {
        signatures.push(val);
      }
    }
  }

  if (ts === null || tsRaw === null || signatures.length === 0) {
    return null;
  }
  return { ts, tsRaw, signatures };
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

function mapPaddleInterval(cycle: JsonRecord | null): BillingInterval | null {
  if (!cycle) return null;
  const frequency =
    cycle.frequency !== undefined ? asPositiveInt(cycle.frequency) : 1;
  if (frequency !== 1) return null;
  const interval = asString(cycle.interval)?.toLowerCase();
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

  const paddleEnv = env.PADDLE_ENVIRONMENT ?? "sandbox";
  const baseUrl =
    paddleEnv === "production"
      ? PADDLE_PRODUCTION_BASE_URL
      : PADDLE_SANDBOX_BASE_URL;

  function missingEnvVars(): string[] {
    const record = env as Record<string, unknown>;
    return paymentProviderMeta.paddle.requiredEnvVars.filter((key) => {
      return asString(record[key]) === null;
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
    const proMonth = asString(env.PADDLE_PRICE_PRO);
    const proYear = asString(env.PADDLE_PRICE_PRO_YEARLY);
    const teamMonth = asString(env.PADDLE_PRICE_TEAM);
    const teamYear = asString(env.PADDLE_PRICE_TEAM_YEARLY);
    if (proMonth && priceId === proMonth) {
      return { plan: "pro", interval: "month" };
    }
    if (proYear && priceId === proYear) {
      return { plan: "pro", interval: "year" };
    }
    if (teamMonth && priceId === teamMonth) {
      return { plan: "team", interval: "month" };
    }
    if (teamYear && priceId === teamYear) {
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
    const proMonth = asString(env.PADDLE_PRICE_PRO);
    const proYear = asString(env.PADDLE_PRICE_PRO_YEARLY);
    const teamMonth = asString(env.PADDLE_PRICE_TEAM);
    const teamYear = asString(env.PADDLE_PRICE_TEAM_YEARLY);
    if (proMonth || proYear) sold.push("pro");
    if (teamMonth || teamYear) sold.push("team");
    if (proMonth) monthly.push("pro");
    if (teamMonth) monthly.push("team");
    if (proYear) yearly.push("pro");
    if (teamYear) yearly.push("team");
    return { sold, monthly, yearly };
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
          Accept: "application/json",
          "Paddle-Version": "1",
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
      const upstreamDetail = extractErrorMessage(
        json,
        `Paddle Billing API returned HTTP ${response.status}.`,
      );
      options.logger?.warn(
        {
          provider: "paddle",
          path,
          status: response.status,
          detail: upstreamDetail,
        },
        "Paddle Billing API request failed",
      );
      throw new HTTPException(502, {
        message: `Paddle Billing API returned HTTP ${response.status}.`,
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

    const quantity =
      Number.isInteger(input.quantity) && input.quantity > 0
        ? input.quantity
        : 1;
    const body: Record<string, unknown> = {
      items: [
        {
          price_id: priceId,
          quantity,
        },
      ],
      custom_data: {
        ...input.metadata,
        organizationId: input.organizationId,
        userId: input.userId,
        plan: input.plan,
        interval: input.interval,
        ...(input.userEmail ? { email: input.userEmail } : {}),
        successUrl: input.successUrl,
      },
    };

    if (input.customerId) {
      const cleanCustomerId = stripPaddlePrefix(input.customerId);
      if (cleanCustomerId) {
        body.customer_id = cleanCustomerId;
      }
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
      .update(`${parsedSig.tsRaw}:${rawBody}`)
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
    const plan: PaidPlanId | null =
      fromPrice?.plan ?? (planFromCustom.success ? planFromCustom.data : null);

    const intervalFromCustom = billingIntervalSchema.safeParse(
      customData.interval,
    );
    const interval: BillingInterval | null =
      fromPrice?.interval ??
      mapPaddleInterval(itemBillingCycle) ??
      mapPaddleInterval(dataBillingCycle) ??
      (intervalFromCustom.success ? intervalFromCustom.data : null);

    const quantity = asPositiveInt(firstItem?.quantity);
    const itemAmount = parseNonNegativeMinorAmount(itemUnitPrice?.amount);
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

    if (eventType === "transaction.paid") {
      // Paddle emits both transaction.paid and transaction.completed for every
      // settled payment; fulfill exclusively on transaction.completed to avoid
      // duplicate order fulfillment, credits, or affiliate commissions.
      return {
        ok: true,
        event: null,
        ignoredReason: "Awaiting transaction.completed",
      };
    }

    if (
      eventType === "transaction.completed" ||
      eventType === "transaction.payment_failed"
    ) {
      const details = isRecord(data.details) ? data.details : null;
      const totals =
        details && isRecord(details.totals) ? details.totals : null;
      const payments = Array.isArray(data.payments) ? data.payments : [];
      const firstPayment =
        payments.length > 0 && isRecord(payments[0]) ? payments[0] : null;
      const amountMinor =
        parseNonNegativeMinorAmount(totals?.total) ??
        parseNonNegativeMinorAmount(firstPayment?.amount) ??
        itemAmount;
      const txCurrency =
        asString(data.currency_code)?.toLowerCase() ??
        asString(totals?.currency_code)?.toLowerCase() ??
        currency;
      // Always key by Paddle's txn_... ID so checkout, refunds (/adjustments),
      // and adjustment webhooks share one consistent identifier.
      const invoiceId = asString(data.id) ?? asString(data.invoice_id);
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
      if (action !== "refund" && action !== "chargeback") {
        return {
          ok: true,
          event: null,
          ignoredReason: `Ignored Paddle adjustment action: ${action ?? "unknown"}`,
        };
      }
      const adjStatus = asString(data.status);
      if (adjStatus !== "approved") {
        return {
          ok: true,
          event: null,
          ignoredReason: `Ignored Paddle adjustment with status: ${adjStatus ?? "unknown"}`,
        };
      }
      const adjId = asString(data.id);
      const totals = isRecord(data.totals) ? data.totals : null;
      const payoutTotals = isRecord(data.payout_totals)
        ? data.payout_totals
        : null;
      const amountMinor =
        parseAbsMinorAmount(totals?.total) ??
        parseAbsMinorAmount(payoutTotals?.total);
      const adjCurrency =
        asString(totals?.currency_code)?.toLowerCase() ??
        asString(payoutTotals?.currency_code)?.toLowerCase() ??
        currency;
      const invoiceId = asString(data.transaction_id) ?? adjId;
      const fullyRefunded = asString(data.type) === "full";

      const refundMeta = customData
        ? Object.fromEntries(
            Object.entries(customData)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;

      const event: NormalizedBillingEvent = {
        provider: "paddle",
        // Key by adjustment ID so adjustment.created(approved) and
        // adjustment.updated(approved) deduplicate cleanly.
        externalEventId: adjId ? `adjustment:${adjId}` : externalEventId,
        type: "payment.refunded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: asString(data.subscription_id),
        amountMinor,
        currency: adjCurrency,
        invoiceId,
        fullyRefunded,
        metadata: refundMeta,
        summary: `Paddle ${eventType} (${action})`,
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
    const customerId = stripPaddlePrefix(input.providerCustomerId).trim();
    if (!customerId) return [];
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
      const total = parseNonNegativeMinorAmount(totals?.total) ?? 0;
      const currency =
        asString(entry.currency_code)?.toLowerCase() ??
        asString(totals?.currency_code)?.toLowerCase() ??
        "gbp";
      const checkout = isRecord(entry.checkout) ? entry.checkout : null;
      const checkoutUrl = asString(checkout?.url);
      const paid = status === "completed" || status === "paid";
      const normalizedStatus = paid
        ? "paid"
        : status === "billed"
          ? "open"
          : status;
      invoices.push({
        id,
        number: asString(entry.invoice_number),
        status: normalizedStatus,
        total,
        amountPaid: paid ? total : 0,
        currency,
        createdAt: asString(entry.created_at) ?? now().toISOString(),
        hostedInvoiceUrl: paid ? null : checkoutUrl,
        invoicePdf: null,
      });
    }
    return invoices;
  }

  async function pauseSubscription(input: {
    providerSubscriptionId: string;
    resumesAt: Date;
  }): Promise<void> {
    const subId = stripPaddlePrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Paddle subscription ID.",
      });
    }
    if (Number.isNaN(input.resumesAt.getTime())) {
      throw new HTTPException(400, {
        message: "Invalid resume date for subscription pause.",
      });
    }
    await paddleRequest(`/subscriptions/${encodeURIComponent(subId)}/pause`, {
      effective_from: "next_billing_period",
      resume_at: input.resumesAt.toISOString(),
    });
  }

  function extractActivePaddleItems(current: JsonRecord): Array<{
    priceId: string;
    quantity: number;
    isPlanItem: boolean;
  }> {
    const rawItems = Array.isArray(current.items) ? current.items : [];
    const out: Array<{
      priceId: string;
      quantity: number;
      isPlanItem: boolean;
    }> = [];
    for (const item of rawItems) {
      if (!isRecord(item)) continue;
      if (asString(item.status) === "inactive") continue;
      const price = isRecord(item.price) ? item.price : null;
      const priceId = asString(price?.id) ?? asString(item.price_id);
      if (!priceId) continue;
      const quantity = asPositiveInt(item.quantity) ?? 1;
      out.push({
        priceId,
        quantity,
        isPlanItem: resolvePlanFromPriceId(priceId) !== null,
      });
    }
    return out;
  }

  async function updateSeats(input: {
    providerSubscriptionId: string;
    quantity: number;
  }): Promise<void> {
    const subId = stripPaddlePrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Paddle subscription ID.",
      });
    }
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new HTTPException(400, {
        message: "Seat quantity must be a positive integer.",
      });
    }
    const current = await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      undefined,
      "GET",
    );
    const activeItems = extractActivePaddleItems(current);
    if (activeItems.length === 0) {
      throw new HTTPException(502, {
        message: "Paddle subscription has no active price item to resize.",
      });
    }
    const targetIdx = activeItems.findIndex((item) => item.isPlanItem);
    const resizeIdx = targetIdx >= 0 ? targetIdx : 0;
    const nextItems = activeItems.map((item, idx) => ({
      price_id: item.priceId,
      quantity: idx === resizeIdx ? input.quantity : item.quantity,
    }));
    await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      {
        items: nextItems,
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
    const subId = stripPaddlePrefix(input.providerSubscriptionId).trim();
    if (!subId) {
      throw new HTTPException(400, {
        message: "Missing Paddle subscription ID.",
      });
    }
    const current = await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      undefined,
      "GET",
    );
    const activeItems = extractActivePaddleItems(current);
    const targetIdx = activeItems.findIndex((item) => item.isPlanItem);
    const swapIdx = targetIdx >= 0 ? targetIdx : 0;
    const nextItems =
      activeItems.length > 0
        ? activeItems.map((item, idx) => ({
            price_id: idx === swapIdx ? priceId : item.priceId,
            quantity: item.quantity,
          }))
        : [{ price_id: priceId, quantity: 1 }];
    await paddleRequest(
      `/subscriptions/${encodeURIComponent(subId)}`,
      {
        items: nextItems,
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
    const currencyCode = input.currency.trim().toUpperCase();
    if (!ISO_CURRENCY_RE.test(currencyCode)) {
      throw new HTTPException(400, {
        message: "Invalid ISO 4217 currency code for Paddle checkout.",
      });
    }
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
    const items = lines.map((line) => {
      const unitAmount = Math.round(line.unitAmount);
      if (!Number.isFinite(line.unitAmount) || unitAmount <= 0) {
        throw new HTTPException(400, {
          message: "Paddle one-time checkout requires positive line amounts.",
        });
      }
      const quantity =
        Number.isInteger(line.quantity) && line.quantity > 0
          ? line.quantity
          : 1;
      return {
        quantity,
        price: {
          description: line.description ?? line.name,
          name: line.name,
          unit_price: {
            amount: String(unitAmount),
            currency_code: currencyCode,
          },
          product: {
            name: line.name,
            tax_category: "standard",
          },
        },
      };
    });
    const body: Record<string, unknown> = {
      items,
      currency_code: currencyCode,
      custom_data: {
        ...input.metadata,
        ...(input.customerEmail ? { email: input.customerEmail } : {}),
        successUrl: input.successUrl,
      },
    };
    if (input.customerId) {
      const cleanCustomerId = stripPaddlePrefix(input.customerId).trim();
      if (cleanCustomerId) {
        body.customer_id = cleanCustomerId;
      }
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
    const transactionId = stripPaddlePrefix(input.providerPaymentId).trim();
    if (!transactionId) {
      throw new HTTPException(400, {
        message: "Missing Paddle transaction ID for refund.",
      });
    }
    let partialItems:
      | Array<{ item_id: string; type: "partial"; amount: string }>
      | undefined;
    if (input.amountMinor !== undefined) {
      const wanted = Math.round(input.amountMinor);
      if (!Number.isFinite(input.amountMinor) || wanted <= 0) {
        throw new HTTPException(400, {
          message: "Partial refund amount must be greater than zero.",
        });
      }
      // Paddle v1 POST /adjustments requires each partial item to name its
      // transaction line item ID (txnitm_...).
      const tx = await paddleRequest(
        `/transactions/${encodeURIComponent(transactionId)}`,
        undefined,
        "GET",
      );
      const details = isRecord(tx.details) ? tx.details : null;
      const rawLineItems =
        details && Array.isArray(details.line_items) ? details.line_items : [];
      const allocations: Array<{
        item_id: string;
        type: "partial";
        amount: string;
      }> = [];
      let remaining = wanted;
      for (const line of rawLineItems) {
        if (!isRecord(line) || remaining <= 0) continue;
        const itemId = asString(line.id);
        if (!itemId) continue;
        const lineTotals = isRecord(line.totals) ? line.totals : null;
        const lineMax =
          parseNonNegativeMinorAmount(lineTotals?.total) ?? remaining;
        const take = Math.min(remaining, Math.max(0, lineMax));
        if (take > 0) {
          allocations.push({
            item_id: itemId,
            type: "partial",
            amount: String(take),
          });
          remaining -= take;
        }
      }
      if (allocations.length === 0) {
        throw new HTTPException(502, {
          message:
            "Paddle transaction has no refundable line items for a partial refund.",
        });
      }
      partialItems = allocations;
    }

    const data = await paddleRequest("/adjustments", {
      action: "refund",
      transaction_id: transactionId,
      reason: input.reason ?? "requested_by_customer",
      type: partialItems ? "partial" : "full",
      ...(partialItems ? { items: partialItems } : {}),
    });
    const totals = isRecord(data.totals) ? data.totals : null;
    return {
      id: asString(data.id) ?? `adj_${transactionId}`,
      status: asString(data.status) ?? "approved",
      amount:
        parseAbsMinorAmount(totals?.total) ??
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
