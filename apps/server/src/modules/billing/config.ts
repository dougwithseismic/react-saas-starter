import {
  type BillingInterval,
  billingIntervals,
  isPerSeat,
  type PaidPlanId,
  paidPlanIds,
  plans,
} from "@repo/contracts";
import type { Environment } from "../../config/env.js";

const billingSettings = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] as const;

// Billing runs only with both keys. Without them checkout, the portal and the
// webhook answer 503 and the billing page says billing is switched off.
export function missingBillingSettings(
  env: Pick<Environment, (typeof billingSettings)[number]>,
) {
  return billingSettings.filter((name) => !env[name]);
}

// The store's checkout (PRD 93) runs on billing's keys and needs the
// browser's too. Named in the logs, in Admin → Setup and, for an admin,
// in the checkout preview (PRD 104).
export function missingStoreCheckoutSettings(
  env: Pick<
    Environment,
    (typeof billingSettings)[number] | "STRIPE_PUBLISHABLE_KEY"
  >,
): string[] {
  return [
    ...missingBillingSettings(env),
    ...(env.STRIPE_PUBLISHABLE_KEY ? [] : ["STRIPE_PUBLISHABLE_KEY"]),
  ];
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
