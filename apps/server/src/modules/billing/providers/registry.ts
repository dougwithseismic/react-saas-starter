import {
  type AdminPaymentProvidersOverview,
  type MorWebhookProviderId,
  normalizedBillingEventSchema,
  type PaymentProviderEventItem,
  type PaymentProviderId,
  type PaymentProviderStatus,
  paymentProviderIds,
  paymentProviderMeta,
} from "@repo/contracts";
import { count, type Database, desc, gte, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../../config/env.js";
import type { Logger } from "../../../lib/logger.js";
import { missingBillingSettings } from "../config.js";
import type { BillingHooks } from "../hooks.js";
import { applyNormalizedBillingEvent } from "./apply.js";
import { createLemonSqueezyAdapter } from "./lemonsqueezy.js";
import { createPaddleAdapter } from "./paddle.js";
import { isStripeManagedPaymentsEnabled } from "./stripe-managed.js";
import type { PaymentProviderAdapter } from "./types.js";
import { createWhopAdapter } from "./whop.js";

const DAY_MS = 86_400_000;
const activeSubStatuses = ["active", "trialing", "past_due"];

export type PaymentProviderRegistryOptions = {
  adapters?: Partial<Record<MorWebhookProviderId, PaymentProviderAdapter>>;
  hooks?: BillingHooks;
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
  giftPaid?: () => void;
};

export type PaymentProviderRegistry = ReturnType<
  typeof createPaymentProviderRegistry
>;

function missingForStripeEnv(
  provider: "stripe" | "stripe_managed",
  env: Environment,
): string[] {
  const missing: string[] = [...missingBillingSettings(env)];
  if (env.STRIPE_PRICE_PRO.length === 0) {
    missing.push("STRIPE_PRICE_PRO");
  }
  if (provider === "stripe_managed" && !isStripeManagedPaymentsEnabled(env)) {
    missing.push("STRIPE_MANAGED_PAYMENTS");
  }
  return missing;
}

/**
 * Central registry for all 5 payment providers (`stripe`, `stripe_managed`,
 * `paddle`, `lemonsqueezy`, `whop`, PRD 176–178).
 */
export function createPaymentProviderRegistry(
  db: Database,
  env: Environment,
  options: PaymentProviderRegistryOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const managedPaymentsEnabled = isStripeManagedPaymentsEnabled(env);
  const activeProvider: PaymentProviderId =
    env.PAYMENT_PROVIDER === "stripe" && managedPaymentsEnabled
      ? "stripe_managed"
      : env.PAYMENT_PROVIDER;

  const adapters: Record<MorWebhookProviderId, PaymentProviderAdapter> = {
    paddle:
      options.adapters?.paddle ??
      createPaddleAdapter(env, { now, logger: options.logger }),
    lemonsqueezy:
      options.adapters?.lemonsqueezy ??
      createLemonSqueezyAdapter(env, { now, logger: options.logger }),
    whop:
      options.adapters?.whop ??
      createWhopAdapter(env, { now, logger: options.logger }),
  };

  function getAdapter(provider: MorWebhookProviderId): PaymentProviderAdapter {
    return adapters[provider];
  }

  function activeMorAdapter(): PaymentProviderAdapter | null {
    if (
      activeProvider === "paddle" ||
      activeProvider === "lemonsqueezy" ||
      activeProvider === "whop"
    ) {
      return adapters[activeProvider];
    }
    return null;
  }

  async function receiveWebhook(
    provider: MorWebhookProviderId,
    rawBody: string,
    headers: Headers,
    hooks?: BillingHooks,
  ) {
    const adapter = adapters[provider];
    const verified = await adapter.verifyAndNormalizeWebhook(rawBody, headers);
    if (!verified.ok) {
      throw new HTTPException(verified.status, {
        message: verified.message,
        cause: { code: verified.code },
      });
    }
    if (!verified.event) {
      return {
        received: true,
        applied: false,
        duplicate: false,
        ignoredReason: verified.ignoredReason ?? "Unmapped event type",
      };
    }
    const parsedEvent = normalizedBillingEventSchema.safeParse(verified.event);
    if (!parsedEvent.success) {
      options.logger?.warn(
        {
          provider,
          issue: parsedEvent.error.issues[0]?.message,
        },
        "Normalized webhook event failed schema validation",
      );
      throw new HTTPException(400, {
        message: "Invalid payment provider webhook payload",
        cause: { code: "INVALID_PAYLOAD" },
      });
    }
    const outcome = await applyNormalizedBillingEvent(db, parsedEvent.data, {
      hooks: hooks ?? options.hooks,
      logger: options.logger,
      now,
      giftPaid: options.giftPaid,
    });
    return {
      received: true,
      applied: outcome.applied,
      duplicate: outcome.duplicate,
    };
  }

  async function adminOverview(): Promise<AdminPaymentProvidersOverview> {
    const since24h = new Date(now().getTime() - DAY_MS);

    const [subRows, eventCounts24h, stripeEvents24h, recentRows] =
      await Promise.all([
        db
          .select({
            provider: schema.subscriptions.provider,
            total: count(),
          })
          .from(schema.subscriptions)
          .where(inArray(schema.subscriptions.status, activeSubStatuses))
          .groupBy(schema.subscriptions.provider),
        db
          .select({
            provider: schema.paymentProviderEvents.provider,
            total: count(),
          })
          .from(schema.paymentProviderEvents)
          .where(gte(schema.paymentProviderEvents.receivedAt, since24h))
          .groupBy(schema.paymentProviderEvents.provider),
        db
          .select({ total: count() })
          .from(schema.billingEvents)
          .where(gte(schema.billingEvents.processedAt, since24h)),
        db
          .select()
          .from(schema.paymentProviderEvents)
          .orderBy(desc(schema.paymentProviderEvents.receivedAt))
          .limit(25),
      ]);

    const subsByProvider = new Map(subRows.map((r) => [r.provider, r.total]));
    const eventsByProvider = new Map(
      eventCounts24h.map((r) => [r.provider, r.total]),
    );
    const stripeCount24h = Number(stripeEvents24h[0]?.total ?? 0);
    if (stripeCount24h > 0) {
      const stripeBucket: PaymentProviderId = managedPaymentsEnabled
        ? "stripe_managed"
        : "stripe";
      eventsByProvider.set(
        stripeBucket,
        (eventsByProvider.get(stripeBucket) ?? 0) + stripeCount24h,
      );
    }

    const providers: PaymentProviderStatus[] = paymentProviderIds.map((id) => {
      const meta = paymentProviderMeta[id];
      const missingEnvVars =
        id === "paddle" || id === "lemonsqueezy" || id === "whop"
          ? adapters[id].missingEnvVars()
          : missingForStripeEnv(id, env);
      const configured =
        id === "paddle" || id === "lemonsqueezy" || id === "whop"
          ? adapters[id].isConfigured()
          : missingEnvVars.length === 0;
      return {
        id,
        name: meta.name,
        shortName: meta.shortName,
        isMerchantOfRecord: meta.isMerchantOfRecord,
        handlesGlobalTax: meta.handlesGlobalTax,
        handlesFraudAndDisputes: meta.handlesFraudAndDisputes,
        supportsLocalCurrency: meta.supportsLocalCurrency,
        active: id === activeProvider,
        configured,
        missingEnvVars,
        webhookPath: meta.webhookPath,
        activeSubscriptions: subsByProvider.get(id) ?? 0,
        events24h: eventsByProvider.get(id) ?? 0,
        description: meta.description,
      };
    });

    const recentEvents: PaymentProviderEventItem[] = recentRows.map((row) => ({
      id: row.id,
      provider: paymentProviderIds.includes(row.provider as PaymentProviderId)
        ? (row.provider as PaymentProviderId)
        : "stripe",
      externalEventId: row.externalEventId,
      eventType: row.eventType,
      organizationId: row.organizationId,
      status:
        row.status === "applied" ||
        row.status === "ignored" ||
        row.status === "failed"
          ? row.status
          : "ignored",
      summary: row.summary,
      receivedAt: row.receivedAt.toISOString(),
    }));

    const totalEvents24h = [...eventsByProvider.values()].reduce(
      (sum, n) => sum + n,
      0,
    );

    return {
      activeProvider,
      merchantOfRecordActive:
        paymentProviderMeta[activeProvider].isMerchantOfRecord,
      managedPaymentsEnabled,
      providers,
      recentEvents,
      totalEvents24h,
    };
  }

  return {
    activeProvider,
    managedPaymentsEnabled,
    getAdapter,
    activeMorAdapter,
    receiveWebhook,
    adminOverview,
  };
}
