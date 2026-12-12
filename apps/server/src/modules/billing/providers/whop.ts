import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type BillingInterval,
  billingIntervalSchema,
  type Invoice,
  type NormalizedBillingEvent,
  normalizedBillingEventSchema,
  type PaidPlanId,
  paidPlanIdSchema,
  paymentProviderMeta,
  plans,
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

const WHOP_API_BASE = "https://api.whop.com/api/v2";
const WEBHOOK_TOLERANCE_SECONDS = 300;
const ZERO_DECIMAL_CURRENCIES = new Set([
  "bif",
  "clp",
  "djf",
  "gnf",
  "jpy",
  "kmf",
  "krw",
  "mga",
  "pyg",
  "rwf",
  "ugx",
  "vnd",
  "vuv",
  "xaf",
  "xof",
  "xpf",
]);

export type WhopAdapterEnv = Pick<
  Environment,
  | "WHOP_API_KEY"
  | "WHOP_COMPANY_ID"
  | "WHOP_WEBHOOK_SECRET"
  | "WHOP_PLAN_PRO"
  | "WHOP_PLAN_TEAM"
  | "WHOP_PLAN_PRO_YEARLY"
  | "WHOP_PLAN_TEAM_YEARLY"
>;

export type WhopAdapterOptions = {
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
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function asIsoDate(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Whop timestamps may arrive as Unix seconds (10 digits) or ms (13 digits).
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      return asIsoDate(Number(trimmed));
    }
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function asMinorUnits(
  data: JsonRecord,
  currency: string | null,
  preferRefund = false,
): number | null {
  const minorKeys = preferRefund
    ? [
        "refunded_amount_cents",
        "amount_cents",
        "final_amount_cents",
        "subtotal_cents",
      ]
    : ["amount_cents", "final_amount_cents", "subtotal_cents"];
  for (const key of minorKeys) {
    const raw = data[key];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return Math.max(0, Math.round(raw));
    }
    if (typeof raw === "string" && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) {
      return Math.max(0, Math.round(Number(raw.trim())));
    }
  }

  const majorKeys = preferRefund
    ? ["refunded_amount", "final_amount", "amount", "total", "usd_total"]
    : ["final_amount", "amount", "total", "subtotal", "usd_total"];
  const multiplier =
    currency && ZERO_DECIMAL_CURRENCIES.has(currency.toLowerCase()) ? 1 : 100;
  for (const key of majorKeys) {
    const raw = data[key];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return Math.max(0, Math.round(raw * multiplier));
    }
    if (typeof raw === "string" && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) {
      return Math.max(0, Math.round(Number(raw.trim()) * multiplier));
    }
  }

  return null;
}

function standardWebhookKey(secret: string): Buffer {
  if (secret.startsWith("whsec_")) {
    const decoded = Buffer.from(secret.slice("whsec_".length), "base64");
    if (decoded.length > 0) {
      return decoded;
    }
  }
  return Buffer.from(secret, "utf8");
}

function safeEqualText(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Signs a raw Whop webhook payload using Standard Webhooks headers
 * (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>`).
 * Used in signed-fixture tests and local webhook replay tooling.
 */
export function signWhopWebhook(
  rawBody: string,
  secret: string,
  options: { webhookId?: string; timestampSec?: number } = {},
): {
  "webhook-id": string;
  "webhook-timestamp": string;
  "webhook-signature": string;
} {
  const webhookId =
    options.webhookId ?? `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const timestamp = String(
    options.timestampSec ?? Math.floor(Date.now() / 1000),
  );
  const digest = createHmac("sha256", standardWebhookKey(secret))
    .update(`${webhookId}.${timestamp}.${rawBody}`)
    .digest("base64");
  return {
    "webhook-id": webhookId,
    "webhook-timestamp": timestamp,
    "webhook-signature": `v1,${digest}`,
  };
}

function verifyStandardHeaders(
  rawBody: string,
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  webhookSignature: string,
  nowSec: number,
): { ok: true } | { ok: false; code: string; message: string } {
  if (!/^\d+$/.test(webhookTimestamp)) {
    return {
      ok: false,
      code: "INVALID_SIGNATURE",
      message: "Invalid Whop webhook timestamp header.",
    };
  }
  const tsSec = Number.parseInt(webhookTimestamp, 10);
  if (Math.abs(nowSec - tsSec) > WEBHOOK_TOLERANCE_SECONDS) {
    return {
      ok: false,
      code: "SIGNATURE_EXPIRED",
      message: "Whop webhook timestamp is outside the 5-minute replay window.",
    };
  }

  const expected = createHmac("sha256", standardWebhookKey(secret))
    .update(`${webhookId}.${webhookTimestamp}.${rawBody}`)
    .digest("base64");

  const candidates = webhookSignature
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,"))
    .map((part) => part.slice(3));

  if (candidates.length === 0) {
    return {
      ok: false,
      code: "INVALID_SIGNATURE",
      message: "Missing v1 signature in Whop webhook-signature header.",
    };
  }

  for (const candidate of candidates) {
    if (safeEqualText(candidate, expected)) {
      return { ok: true };
    }
  }

  return {
    ok: false,
    code: "INVALID_SIGNATURE",
    message: "Invalid Whop Standard Webhooks signature.",
  };
}

function verifyLegacySignature(
  rawBody: string,
  secret: string,
  headerValue: string,
  nowSec: number,
): { ok: true } | { ok: false; code: string; message: string } {
  const trimmed = headerValue.trim();

  // Bare 64-char hex HMAC-SHA256 over rawBody
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const expected = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(rawBody)
      .digest("hex");
    if (safeEqualText(trimmed.toLowerCase(), expected.toLowerCase())) {
      return { ok: true };
    }
    return {
      ok: false,
      code: "INVALID_SIGNATURE",
      message: "Invalid Whop legacy webhook signature.",
    };
  }

  // Structured format: t=<unix>,v1=<hex>
  const parts = trimmed.split(",").map((part) => part.trim());
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === "t") timestamp = val;
    if (key === "v1" && val.length > 0) signatures.push(val);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return {
      ok: false,
      code: "INVALID_SIGNATURE",
      message: "Malformed x-whop-signature header.",
    };
  }

  const tsSec = Number.parseInt(timestamp, 10);
  if (Math.abs(nowSec - tsSec) > WEBHOOK_TOLERANCE_SECONDS) {
    return {
      ok: false,
      code: "SIGNATURE_EXPIRED",
      message: "Whop webhook timestamp is outside the 5-minute replay window.",
    };
  }

  const expected = createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  for (const candidate of signatures) {
    if (
      /^[0-9a-fA-F]{64}$/.test(candidate) &&
      safeEqualText(candidate.toLowerCase(), expected.toLowerCase())
    ) {
      return { ok: true };
    }
  }

  return {
    ok: false,
    code: "INVALID_SIGNATURE",
    message: "Invalid Whop legacy webhook signature.",
  };
}

function normalizeEventAction(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const aliasMap: Record<string, string> = {
    membership_went_valid: "membership.went_valid",
    membership_activated: "membership.activated",
    membership_updated: "membership.updated",
    membership_went_invalid: "membership.went_invalid",
    membership_deactivated: "membership.deactivated",
    membership_canceled: "membership.canceled",
    membership_cancelled: "membership.canceled",
    "membership.cancelled": "membership.canceled",
    payment_succeeded: "payment.succeeded",
    payment_failed: "payment.failed",
    payment_refunded: "payment.refunded",
  };
  return aliasMap[cleaned] ?? cleaned;
}

function mapWhopStatus(
  rawStatus: string | null,
  fallback: SubscriptionStatus,
): SubscriptionStatus {
  switch (rawStatus?.toLowerCase()) {
    case "trialing":
      return "trialing";
    case "active":
    case "completed":
    case "valid":
      return "active";
    case "past_due":
      return "past_due";
    case "canceled":
    case "cancelled":
    case "expired":
    case "invalid":
      return "canceled";
    case "paused":
      return "paused";
    case "unpaid":
      return "unpaid";
    default:
      return fallback;
  }
}

/**
 * Whop Payments Merchant of Record adapter (PRD 178).
 *
 * Uses Whop's v2 REST API (`https://api.whop.com/api/v2`) for checkout
 * configurations and membership portal links, and verifies both Standard
 * Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`) and
 * legacy `x-whop-signature` payloads with `crypto.timingSafeEqual` and a
 * strict 5-minute replay window.
 */
export function createWhopAdapter(
  env: WhopAdapterEnv,
  options: WhopAdapterOptions = {},
): PaymentProviderAdapter {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  function missingEnvVars(): string[] {
    const record = env as unknown as Record<string, unknown>;
    return paymentProviderMeta.whop.requiredEnvVars.filter((key) => {
      const val = record[key];
      return val === undefined || val === null || val === "";
    });
  }

  function isConfigured(): boolean {
    return missingEnvVars().length === 0;
  }

  function planIdFor(
    plan: PaidPlanId,
    interval: BillingInterval,
  ): string | null {
    if (interval === "year" && plans[plan].yearlyPrice === null) {
      return null;
    }
    if (plan === "pro") {
      return interval === "year"
        ? (env.WHOP_PLAN_PRO_YEARLY ?? null)
        : (env.WHOP_PLAN_PRO ?? null);
    }
    return interval === "year"
      ? (env.WHOP_PLAN_TEAM_YEARLY ?? null)
      : (env.WHOP_PLAN_TEAM ?? null);
  }

  function reverseLookupPlan(
    whopPlanId: string | null,
  ): { plan: PaidPlanId; interval: BillingInterval } | null {
    if (!whopPlanId) return null;
    if (env.WHOP_PLAN_PRO && whopPlanId === env.WHOP_PLAN_PRO) {
      return { plan: "pro", interval: "month" };
    }
    if (env.WHOP_PLAN_PRO_YEARLY && whopPlanId === env.WHOP_PLAN_PRO_YEARLY) {
      return { plan: "pro", interval: "year" };
    }
    if (env.WHOP_PLAN_TEAM && whopPlanId === env.WHOP_PLAN_TEAM) {
      return { plan: "team", interval: "month" };
    }
    if (env.WHOP_PLAN_TEAM_YEARLY && whopPlanId === env.WHOP_PLAN_TEAM_YEARLY) {
      return { plan: "team", interval: "year" };
    }
    return null;
  }

  function soldPlans(): { sold: PaidPlanId[]; yearly: PaidPlanId[] } {
    const sold: PaidPlanId[] = [];
    const yearly: PaidPlanId[] = [];
    for (const plan of ["pro", "team"] as const) {
      const hasMonthly = planIdFor(plan, "month") !== null;
      const hasYearly = planIdFor(plan, "year") !== null;
      if (hasMonthly || hasYearly) sold.push(plan);
      if (hasYearly) yearly.push(plan);
    }
    return { sold, yearly };
  }

  async function createPlanCheckout(
    input: ProviderCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    if (!env.WHOP_API_KEY || !env.WHOP_COMPANY_ID) {
      throw new HTTPException(503, {
        message: "Whop Payments is not configured.",
      });
    }
    const planId = planIdFor(input.plan, input.interval);
    if (!planId) {
      throw new HTTPException(400, {
        message: `Whop plan ID is not configured for ${input.plan} (${input.interval}).`,
      });
    }

    const response = await fetchImpl(
      `${WHOP_API_BASE}/checkout_configurations`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHOP_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          plan_id: planId,
          company_id: env.WHOP_COMPANY_ID,
          redirect_url: input.successUrl,
          metadata: {
            ...input.metadata,
            organizationId: input.organizationId,
            userId: input.userId,
            plan: input.plan,
            interval: input.interval,
          },
        }),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new HTTPException(502, {
        message: `Whop checkout creation failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : "."}`,
      });
    }

    const body = (await response.json()) as unknown;
    const record = isRecord(body) ? body : {};
    const purchaseUrl =
      asString(record.purchase_url) ??
      asString(record.checkout_url) ??
      asString(record.url);
    if (!purchaseUrl) {
      throw new HTTPException(502, {
        message: "Whop did not return a purchase_url for checkout.",
      });
    }

    return {
      url: purchaseUrl,
      providerSessionId: asString(record.id),
    };
  }

  async function createCustomerPortal(
    input: ProviderPortalInput,
  ): Promise<ProviderPortalResult> {
    const membershipId =
      input.providerSubscriptionId?.replace(/^whop:/, "").trim() || null;
    if (!membershipId) {
      return { url: "https://whop.com/orders/" };
    }

    if (env.WHOP_API_KEY) {
      try {
        const response = await fetchImpl(
          `${WHOP_API_BASE}/memberships/${encodeURIComponent(membershipId)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${env.WHOP_API_KEY}`,
              Accept: "application/json",
            },
          },
        );
        if (response.ok) {
          const body = (await response.json()) as unknown;
          const manageUrl = isRecord(body) ? asString(body.manage_url) : null;
          if (manageUrl?.startsWith("https://")) {
            return { url: manageUrl };
          }
        }
      } catch {
        // Fall through to deterministic Whop hub URL.
      }
    }

    return { url: `https://whop.com/hub/${encodeURIComponent(membershipId)}` };
  }

  async function verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Headers,
  ): Promise<WebhookVerificationResult> {
    const secret = env.WHOP_WEBHOOK_SECRET;
    if (!secret) {
      return {
        ok: false,
        status: 503,
        code: "PROVIDER_NOT_CONFIGURED",
        message: "Whop webhook secret is not configured.",
      };
    }

    const nowSec = Math.floor(now().getTime() / 1000);
    const webhookId = headers.get("webhook-id")?.trim() ?? "";
    const webhookTimestamp = headers.get("webhook-timestamp")?.trim() ?? "";
    const webhookSignature = headers.get("webhook-signature")?.trim() ?? "";
    const legacySignature = headers.get("x-whop-signature")?.trim() ?? "";

    const hasAnyStandard =
      webhookId.length > 0 ||
      webhookTimestamp.length > 0 ||
      webhookSignature.length > 0;

    if (hasAnyStandard) {
      if (!webhookId || !webhookTimestamp || !webhookSignature) {
        return {
          ok: false,
          status: 401,
          code: "INVALID_SIGNATURE",
          message:
            "Incomplete Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature are all required).",
        };
      }
      const checked = verifyStandardHeaders(
        rawBody,
        secret,
        webhookId,
        webhookTimestamp,
        webhookSignature,
        nowSec,
      );
      if (!checked.ok) {
        return {
          ok: false,
          status: 401,
          code: checked.code,
          message: checked.message,
        };
      }
    } else if (legacySignature) {
      const checked = verifyLegacySignature(
        rawBody,
        secret,
        legacySignature,
        nowSec,
      );
      if (!checked.ok) {
        return {
          ok: false,
          status: 401,
          code: checked.code,
          message: checked.message,
        };
      }
    } else {
      return {
        ok: false,
        status: 401,
        code: "MISSING_SIGNATURE",
        message: "Missing Whop webhook signature header.",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return {
        ok: false,
        status: 400,
        code: "INVALID_JSON",
        message: "Invalid Whop webhook JSON payload.",
      };
    }

    if (!isRecord(parsed)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message: "Whop webhook payload must be a JSON object.",
      };
    }

    const rawAction = asString(parsed.action) ?? asString(parsed.type) ?? "";
    const action = normalizeEventAction(rawAction);
    const data = isRecord(parsed.data) ? parsed.data : {};

    const membershipObj = isRecord(data.membership) ? data.membership : null;
    const planObj = isRecord(data.plan) ? data.plan : null;
    const userObj = isRecord(data.user) ? data.user : null;

    const metadata = isRecord(data.metadata)
      ? data.metadata
      : isRecord(membershipObj?.metadata)
        ? membershipObj.metadata
        : isRecord(parsed.metadata)
          ? parsed.metadata
          : {};

    const organizationId =
      asString(metadata.organizationId) ??
      asString(metadata.organization_id) ??
      null;
    const userId =
      asString(metadata.userId) ?? asString(metadata.user_id) ?? null;

    const whopPlanId = asString(data.plan_id) ?? asString(planObj?.id) ?? null;
    const mappedPlan = reverseLookupPlan(whopPlanId);

    const metadataPlan = paidPlanIdSchema.safeParse(metadata.plan);
    const plan: PaidPlanId | null = metadataPlan.success
      ? metadataPlan.data
      : (mappedPlan?.plan ?? null);

    const metadataInterval = billingIntervalSchema.safeParse(metadata.interval);
    const billingPeriodDays = asPositiveInt(planObj?.billing_period);
    const interval: BillingInterval | null = metadataInterval.success
      ? metadataInterval.data
      : (mappedPlan?.interval ??
        (billingPeriodDays !== null
          ? billingPeriodDays >= 360
            ? "year"
            : "month"
          : null));

    const providerCustomerId =
      asString(data.user_id) ??
      asString(userObj?.id) ??
      asString(data.customer_id) ??
      null;

    const occurredAt =
      asIsoDate(parsed.created_at) ??
      asIsoDate(parsed.timestamp) ??
      asIsoDate(data.updated_at) ??
      asIsoDate(data.created_at) ??
      (webhookTimestamp ? asIsoDate(webhookTimestamp) : null) ??
      now().toISOString();

    const bodyDigest = createHash("sha256")
      .update(rawBody)
      .digest("hex")
      .slice(0, 16);
    const externalEventId =
      webhookId ||
      asString(parsed.id) ||
      `${action || "event"}:${asString(data.id) ?? bodyDigest}`;

    const currency = asString(data.currency)?.toLowerCase() ?? null;

    let normalized: NormalizedBillingEvent;

    if (
      action === "membership.went_valid" ||
      action === "membership.activated" ||
      action === "membership.updated"
    ) {
      const membershipId =
        asString(data.id) ?? asString(data.membership_id) ?? null;
      const status = mapWhopStatus(asString(data.status), "active");
      const quantity =
        asPositiveInt(data.quantity) ?? asPositiveInt(metadata.quantity) ?? 1;
      const amountMinor = asMinorUnits(data, currency);

      normalized = normalizedBillingEventSchema.parse({
        provider: "whop",
        externalEventId,
        type: "subscription.upserted",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: membershipId,
        providerPriceId: whopPlanId,
        plan,
        status,
        interval,
        quantity,
        amountMinor,
        currency,
        cancelAtPeriodEnd: Boolean(data.cancel_at_period_end),
        currentPeriodStart: asIsoDate(data.renewal_period_start),
        currentPeriodEnd: asIsoDate(data.renewal_period_end),
        trialStart: asIsoDate(data.trial_start),
        trialEnd: asIsoDate(data.trial_end),
        canceledAt: asIsoDate(data.canceled_at),
        endedAt: asIsoDate(data.expires_at),
        summary: `Whop ${action} (${status}${plan ? `, ${plan}` : ""})`,
      });
    } else if (
      action === "membership.went_invalid" ||
      action === "membership.deactivated" ||
      action === "membership.canceled"
    ) {
      const membershipId =
        asString(data.id) ?? asString(data.membership_id) ?? null;

      normalized = normalizedBillingEventSchema.parse({
        provider: "whop",
        externalEventId,
        type: "subscription.canceled",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: membershipId,
        providerPriceId: whopPlanId,
        plan,
        status: "canceled",
        interval,
        cancelAtPeriodEnd: true,
        currentPeriodStart: asIsoDate(data.renewal_period_start),
        currentPeriodEnd: asIsoDate(data.renewal_period_end),
        canceledAt: asIsoDate(data.canceled_at) ?? occurredAt,
        endedAt: asIsoDate(data.expires_at) ?? occurredAt,
        summary: `Whop ${action}`,
      });
    } else if (action === "payment.succeeded") {
      const paymentId = asString(data.id) ?? externalEventId;
      const membershipId =
        asString(data.membership_id) ?? asString(membershipObj?.id) ?? null;
      const paymentCurrency = currency ?? "usd";
      const amountMinor = asMinorUnits(data, paymentCurrency);

      const whopMeta = metadata
        ? Object.fromEntries(
            Object.entries(metadata)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;

      normalized = normalizedBillingEventSchema.parse({
        provider: "whop",
        externalEventId,
        type: "payment.succeeded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: membershipId,
        providerPriceId: whopPlanId,
        plan,
        amountMinor,
        currency: paymentCurrency,
        invoiceId: paymentId,
        creditPackId: whopMeta?.packId ?? null,
        metadata: whopMeta,
        summary: `Whop payment succeeded (${paymentId})`,
      });
    } else if (action === "payment.failed") {
      const paymentId = asString(data.id) ?? externalEventId;
      const membershipId =
        asString(data.membership_id) ?? asString(membershipObj?.id) ?? null;
      const paymentCurrency = currency ?? "usd";
      const amountMinor = asMinorUnits(data, paymentCurrency);

      normalized = normalizedBillingEventSchema.parse({
        provider: "whop",
        externalEventId,
        type: "payment.failed",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: membershipId,
        providerPriceId: whopPlanId,
        plan,
        amountMinor,
        currency: paymentCurrency,
        invoiceId: paymentId,
        summary: `Whop payment failed (${paymentId})`,
      });
    } else if (action === "payment.refunded") {
      const invoiceId =
        asString(data.payment_id) ?? asString(data.id) ?? externalEventId;
      const membershipId =
        asString(data.membership_id) ?? asString(membershipObj?.id) ?? null;
      const paymentCurrency = currency ?? "usd";
      const amountMinor = asMinorUnits(data, paymentCurrency, true);

      const whopRefundMeta = metadata
        ? Object.fromEntries(
            Object.entries(metadata)
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          )
        : undefined;

      normalized = normalizedBillingEventSchema.parse({
        provider: "whop",
        externalEventId,
        type: "payment.refunded",
        occurredAt,
        organizationId,
        userId,
        providerCustomerId,
        providerSubscriptionId: membershipId,
        providerPriceId: whopPlanId,
        plan,
        amountMinor,
        currency: paymentCurrency,
        invoiceId,
        metadata: whopRefundMeta,
        summary: `Whop payment refunded (${invoiceId})`,
      });
    } else {
      return {
        ok: true,
        event: null,
        ignoredReason: `Unmapped Whop event: ${rawAction || "unknown"}`,
      };
    }

    return { ok: true, event: normalized };
  }

  async function listInvoices(input: {
    providerCustomerId: string;
    providerSubscriptionId?: string | null;
  }): Promise<Invoice[]> {
    if (!env.WHOP_API_KEY) return [];
    const membershipId =
      input.providerSubscriptionId?.replace(/^whop:/, "").trim() || null;
    if (!membershipId) return [];

    let response: Response;
    try {
      response = await fetchImpl(
        `${WHOP_API_BASE}/payments?membership_id=${encodeURIComponent(membershipId)}&per=24`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${env.WHOP_API_KEY}`,
            Accept: "application/json",
          },
        },
      );
    } catch {
      throw new HTTPException(502, {
        message: "Unable to reach Whop Payments API.",
      });
    }
    if (!response.ok) return [];
    const json = (await response.json().catch(() => null)) as unknown;
    const data = isRecord(json) && Array.isArray(json.data) ? json.data : [];
    const invoices: Invoice[] = [];
    for (const entry of data) {
      if (!isRecord(entry)) continue;
      const id = asString(entry.id);
      if (!id) continue;
      const currency = asString(entry.currency)?.toLowerCase() ?? "usd";
      const total = asMinorUnits(entry, currency) ?? 0;
      const status = asString(entry.status);
      const paid = status === "paid" || status === "succeeded";
      const receiptUrl =
        asString(entry.receipt_url) ?? asString(entry.invoice_url);
      invoices.push({
        id,
        number: asString(entry.invoice_number) ?? id,
        status: paid ? "paid" : status,
        total,
        amountPaid: paid ? total : 0,
        currency,
        createdAt: asIsoDate(entry.created_at) ?? now().toISOString(),
        hostedInvoiceUrl: receiptUrl,
        invoicePdf: null,
      });
    }
    return invoices;
  }

  async function pauseSubscription(input: {
    providerSubscriptionId: string;
    resumesAt: Date;
  }): Promise<void> {
    if (!env.WHOP_API_KEY) {
      throw new HTTPException(503, {
        message: "Whop Payments is not configured.",
      });
    }
    const membershipId = input.providerSubscriptionId
      .replace(/^whop:/, "")
      .trim();
    const response = await fetchImpl(
      `${WHOP_API_BASE}/memberships/${encodeURIComponent(membershipId)}/pause`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHOP_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          void_payments: true,
          resume_at: Math.floor(input.resumesAt.getTime() / 1000),
        }),
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new HTTPException(502, {
        message: `Whop membership pause failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : "."}`,
      });
    }
  }

  async function createOneTimeCheckout(
    input: ProviderOneTimeCheckoutInput,
  ): Promise<ProviderCheckoutResult> {
    if (!env.WHOP_API_KEY || !env.WHOP_COMPANY_ID) {
      throw new HTTPException(503, {
        message: "Whop Payments is not configured.",
      });
    }
    const currency = input.currency.toLowerCase();
    const initialPrice = Number((input.amountMinor / 100).toFixed(2));
    const response = await fetchImpl(
      `${WHOP_API_BASE}/checkout_configurations`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHOP_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          company_id: env.WHOP_COMPANY_ID,
          redirect_url: input.successUrl,
          plan: {
            plan_type: "one_time",
            currency,
            initial_price: initialPrice,
            title: input.title,
            ...(input.description ? { description: input.description } : {}),
          },
          metadata: input.metadata,
        }),
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new HTTPException(502, {
        message: `Whop one-time checkout creation failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : "."}`,
      });
    }
    const body = (await response.json()) as unknown;
    const record = isRecord(body) ? body : {};
    const purchaseUrl =
      asString(record.purchase_url) ??
      asString(record.checkout_url) ??
      asString(record.url);
    if (!purchaseUrl) {
      throw new HTTPException(502, {
        message: "Whop did not return a purchase_url for one-time checkout.",
      });
    }
    return {
      url: purchaseUrl,
      providerSessionId: asString(record.id),
    };
  }

  async function refundPayment(
    input: ProviderRefundInput,
  ): Promise<ProviderRefundResult> {
    if (!env.WHOP_API_KEY) {
      throw new HTTPException(503, {
        message: "Whop Payments is not configured.",
      });
    }
    const paymentId = input.providerPaymentId.replace(/^whop:/, "").trim();
    const response = await fetchImpl(
      `${WHOP_API_BASE}/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHOP_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(
          input.amountMinor !== undefined
            ? { partial_amount: Number((input.amountMinor / 100).toFixed(2)) }
            : {},
        ),
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new HTTPException(502, {
        message: `Whop refund failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : "."}`,
      });
    }
    const body = (await response.json().catch(() => ({}))) as unknown;
    const record = isRecord(body) ? body : {};
    return {
      id: asString(record.id) ?? paymentId,
      status: asString(record.status) ?? "refunded",
      amount: Math.max(0, Math.round(input.amountMinor ?? 0)),
    };
  }

  return {
    id: "whop",
    isConfigured,
    missingEnvVars,
    soldPlans,
    createPlanCheckout,
    createCustomerPortal,
    verifyAndNormalizeWebhook,
    listInvoices,
    pauseSubscription,
    createOneTimeCheckout,
    refundPayment,
  };
}
