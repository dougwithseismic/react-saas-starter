import {
  type BillingInterval,
  billingIntervals,
  isPerSeat,
  type PaidPlanId,
  type PaymentProviderId,
  paidPlanIds,
  paymentProviderMeta,
  plans,
} from "@repo/contracts";
import type { Environment } from "../../config/env.js";

const billingSettings = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] as const;

// Billing runs on Stripe only with both keys.
export function missingBillingSettings(
  env: Pick<Environment, (typeof billingSettings)[number]>,
) {
  return billingSettings.filter((name) => !env[name]);
}

export type ActivePaymentEnv = Partial<
  Pick<
    Environment,
    | "PAYMENT_PROVIDER"
    | "STRIPE_MANAGED_PAYMENTS"
    | "STRIPE_SECRET_KEY"
    | "STRIPE_WEBHOOK_SECRET"
    | "STRIPE_PUBLISHABLE_KEY"
    | "STRIPE_PRICE_PRO"
    | "STRIPE_PRICE_TEAM"
    | "PADDLE_API_KEY"
    | "PADDLE_WEBHOOK_SECRET"
    | "PADDLE_PRICE_PRO"
    | "PADDLE_PRICE_PRO_YEARLY"
    | "PADDLE_PRICE_TEAM"
    | "PADDLE_PRICE_TEAM_YEARLY"
    | "LEMONSQUEEZY_API_KEY"
    | "LEMONSQUEEZY_STORE_ID"
    | "LEMONSQUEEZY_WEBHOOK_SECRET"
    | "LEMONSQUEEZY_VARIANT_PRO"
    | "LEMONSQUEEZY_VARIANT_PRO_YEARLY"
    | "LEMONSQUEEZY_VARIANT_TEAM"
    | "LEMONSQUEEZY_VARIANT_TEAM_YEARLY"
    | "LEMONSQUEEZY_ONETIME_VARIANT_ID"
    | "WHOP_API_KEY"
    | "WHOP_COMPANY_ID"
    | "WHOP_WEBHOOK_SECRET"
    | "WHOP_PLAN_PRO"
    | "WHOP_PLAN_PRO_YEARLY"
    | "WHOP_PLAN_TEAM"
    | "WHOP_PLAN_TEAM_YEARLY"
  >
>;

/**
 * Resolves the active payment provider from environment settings (PRD 179).
 * Defaults to `"stripe"` (or `"stripe_managed"` when `STRIPE_MANAGED_PAYMENTS=on`).
 */
export function activePaymentProvider(
  env: Pick<ActivePaymentEnv, "PAYMENT_PROVIDER" | "STRIPE_MANAGED_PAYMENTS">,
): PaymentProviderId {
  const configured = env.PAYMENT_PROVIDER ?? "stripe";
  if (configured === "stripe" && env.STRIPE_MANAGED_PAYMENTS) {
    return "stripe_managed";
  }
  return configured;
}

/**
 * Missing environment variables required to run billing on the currently active
 * payment provider (`stripe`, `stripe_managed`, `paddle`, `lemonsqueezy`, or `whop`).
 * Zero Stripe keys are required when an MoR provider is selected (PRD 179).
 */
export function missingActivePaymentSettings(env: ActivePaymentEnv): string[] {
  const provider = activePaymentProvider(env);
  if (provider === "stripe" || provider === "stripe_managed") {
    const missing: string[] = [];
    if (!env.STRIPE_SECRET_KEY) missing.push("STRIPE_SECRET_KEY");
    if (!env.STRIPE_WEBHOOK_SECRET) missing.push("STRIPE_WEBHOOK_SECRET");
    return missing;
  }
  const meta = paymentProviderMeta[provider];
  const record = env as Record<string, unknown>;
  return meta.requiredEnvVars.filter((name) => {
    const value = record[name];
    return (
      value === undefined || value === null || value === "" || value === false
    );
  });
}

/** True when the active payment provider has its required credentials set. */
export function isBillingConfigured(env: ActivePaymentEnv): boolean {
  return missingActivePaymentSettings(env).length === 0;
}

/** True when at least one credential of the active payment provider is set. */
export function hasAnyActivePaymentSetting(env: ActivePaymentEnv): boolean {
  const provider = activePaymentProvider(env);
  if (provider === "stripe" || provider === "stripe_managed") {
    return Boolean(env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET);
  }
  const meta = paymentProviderMeta[provider];
  const record = env as Record<string, unknown>;
  return meta.requiredEnvVars.some((name) => Boolean(record[name]));
}

// The store's checkout (PRD 93, PRD 181): uses Stripe's keys + publishable key
// when on Stripe, or the active MoR provider's credentials when on Paddle/LS/Whop.
// Lemon Squeezy also requires a dedicated one-time variant so one-time purchases
// never fall back to a recurring subscription variant.
export function missingStoreCheckoutSettings(env: ActivePaymentEnv): string[] {
  const provider = activePaymentProvider(env);
  if (provider === "lemonsqueezy") {
    return [
      ...missingActivePaymentSettings(env),
      ...(env.LEMONSQUEEZY_ONETIME_VARIANT_ID?.trim()
        ? []
        : ["LEMONSQUEEZY_ONETIME_VARIANT_ID"]),
    ];
  }
  if (provider !== "stripe" && provider !== "stripe_managed") {
    return missingActivePaymentSettings(env);
  }
  return [
    ...missingActivePaymentSettings(env),
    ...(env.STRIPE_PUBLISHABLE_KEY ? [] : ["STRIPE_PUBLISHABLE_KEY"]),
  ];
}

function asPriceList(
  value: string | readonly string[] | undefined,
): readonly string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? [trimmed] : [];
}

/**
 * Plan price/variant/plan IDs for the currently active payment provider so
 * per-seat billing (`seats.ts`) and yearly switching (`yearly.ts`) work
 * identically with zero Stripe keys (PRD 179).
 */
export function activePlanPrices(
  env: PlanPriceEnv & ActivePaymentEnv,
): PlanPrices {
  const provider = activePaymentProvider(env);
  if (provider === "paddle") {
    return {
      pro: {
        month: asPriceList(env.PADDLE_PRICE_PRO),
        year: asPriceList(env.PADDLE_PRICE_PRO_YEARLY),
      },
      team: {
        month: asPriceList(env.PADDLE_PRICE_TEAM),
        year: asPriceList(env.PADDLE_PRICE_TEAM_YEARLY),
      },
    };
  }
  if (provider === "lemonsqueezy") {
    return {
      pro: {
        month: asPriceList(env.LEMONSQUEEZY_VARIANT_PRO),
        year: asPriceList(env.LEMONSQUEEZY_VARIANT_PRO_YEARLY),
      },
      team: {
        month: asPriceList(env.LEMONSQUEEZY_VARIANT_TEAM),
        year: asPriceList(env.LEMONSQUEEZY_VARIANT_TEAM_YEARLY),
      },
    };
  }
  if (provider === "whop") {
    return {
      pro: {
        month: asPriceList(env.WHOP_PLAN_PRO),
        year: asPriceList(env.WHOP_PLAN_PRO_YEARLY),
      },
      team: {
        month: asPriceList(env.WHOP_PLAN_TEAM),
        year: asPriceList(env.WHOP_PLAN_TEAM_YEARLY),
      },
    };
  }
  return planPrices(env);
}

// The Stripe prices behind each paid plan, monthly and yearly (PRD 125).
// Checkout offers the first of each; the rest still map existing
// subscribers to the plan. A plan without a price is not offered. Add a
// plan here, in packages/contracts and in the env files.
export type PlanPriceIds = Record<BillingInterval, readonly string[]>;
export type PlanPrices = Record<PaidPlanId, PlanPriceIds>;
export type PlanPriceEnv = Pick<
  Environment,
  | "STRIPE_PRICE_PRO"
  | "STRIPE_PRICE_TEAM"
  | "STRIPE_PRICE_PRO_YEARLY"
  | "STRIPE_PRICE_TEAM_YEARLY"
>;
export function planPrices(env: PlanPriceEnv): PlanPrices {
  return {
    pro: { month: env.STRIPE_PRICE_PRO, year: env.STRIPE_PRICE_PRO_YEARLY },
    team: { month: env.STRIPE_PRICE_TEAM, year: env.STRIPE_PRICE_TEAM_YEARLY },
  };
}
// Every price of a plan, monthly then yearly.
export const priceIdsOf = (ids: PlanPriceIds) => [...ids.month, ...ids.year];
// The price checkout offers for a plan and interval, or null. A plan is
// sold yearly only with a yearlyPrice label to show for it, so a card never
// shows the monthly label over a yearly checkout.
export const checkoutPrice = (
  prices: PlanPrices,
  plan: PaidPlanId,
  interval: BillingInterval,
) =>
  interval === "year" && plans[plan].yearlyPrice === null
    ? null
    : (prices[plan][interval][0] ?? null);
// The intervals a plan is sold in, monthly first.
export const planIntervals = (prices: PlanPrices, plan: PaidPlanId) =>
  billingIntervals.filter((interval) => checkoutPrice(prices, plan, interval));

// Each plan's metered prices (PRD 70), added to its checkout so Stripe
// bills the plan's meter events. They are never a plan's price: `planItem`
// and `priceRole` don't know them.
export type UsagePrices = Record<PaidPlanId, readonly string[]>;
export function usagePrices(env: Environment): UsagePrices {
  return {
    pro: env.STRIPE_USAGE_PRICE_PRO,
    team: env.STRIPE_USAGE_PRICE_TEAM,
  };
}

export function planForPrice(
  prices: PlanPrices,
  priceId: string | null | undefined,
): PaidPlanId | null {
  if (!priceId) return null;
  return (
    paidPlanIds.find((plan) => priceIdsOf(prices[plan]).includes(priceId)) ??
    null
  );
}

// What a Stripe price means for seats (PRD 63). "seat": the first monthly
// or yearly price of a per-seat plan, the only prices whose quantity
// follows the member count. "flat": any price of a flat plan, always one
// seat. null: anything else, including the older prices listed after a
// per-seat plan's first ones (a flat Team price kept for its subscribers,
// say), whose quantity billing never changes.
export type PriceRole = "seat" | "flat";
export function priceRole(
  prices: PlanPrices,
  priceId: string | null | undefined,
): PriceRole | null {
  if (!priceId) return null;
  for (const plan of paidPlanIds) {
    const ids = prices[plan];
    if (isPerSeat(plan)) {
      if (ids.month[0] === priceId || ids.year[0] === priceId) return "seat";
    } else if (priceIdsOf(ids).includes(priceId)) return "flat";
  }
  return null;
}

// The subscription item that carries the plan: the per-seat price's item,
// else the first item on a plan price, else the first item. Other items (an
// add-on, say) are never read for the plan or resized.
export function planItem<Item extends { price?: { id: string } | null }>(
  prices: PlanPrices,
  items: readonly Item[],
): Item | undefined {
  return (
    items.find((item) => priceRole(prices, item.price?.id) === "seat") ??
    items.find((item) => planForPrice(prices, item.price?.id) !== null) ??
    items[0]
  );
}

// How often a stored subscription's plan price bills (PRD 125): as the
// webhook wrote it, or, on a row written before it stored that, by which
// of the plan's lists its price is in. null for anything else.
export function billedInterval(
  prices: PlanPrices,
  row: {
    plan: string | null;
    stripePriceId: string | null;
    priceInterval: string | null;
    priceIntervalCount: number | null;
  },
): BillingInterval | null {
  if (row.priceInterval !== null)
    return (row.priceIntervalCount ?? 1) === 1
      ? (billingIntervals.find((each) => each === row.priceInterval) ?? null)
      : null;
  const plan = paidPlanIds.find((id) => id === row.plan);
  if (!plan || !row.stripePriceId) return null;
  return (
    billingIntervals.find((interval) =>
      prices[plan][interval].includes(row.stripePriceId ?? ""),
    ) ?? null
  );
}
