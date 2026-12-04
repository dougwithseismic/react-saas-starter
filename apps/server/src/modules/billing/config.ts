import { isPerSeat, type PaidPlanId, paidPlanIds } from "@repo/contracts";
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

export type PlanPrices = Record<PaidPlanId, readonly string[]>;

// The Stripe prices behind each paid plan. Checkout offers the first; the
// rest still map existing subscribers to the plan. A plan without a price is
// not offered. Add a plan here, in packages/contracts and in the env files.
export function planPrices(env: Environment): PlanPrices {
  return { pro: env.STRIPE_PRICE_PRO, team: env.STRIPE_PRICE_TEAM };
}

// Each plan's metered prices (PRD 70), added to its checkout so Stripe
// bills the plan's meter events. They are never a plan's price: `planItem`
// and `priceRole` don't know them.
export function usagePrices(env: Environment): PlanPrices {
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
  return paidPlanIds.find((plan) => prices[plan].includes(priceId)) ?? null;
}

// What a Stripe price means for seats (PRD 63). "seat": the first price of a
// per-seat plan, the only price whose quantity follows the member count.
// "flat": any price of a flat plan, always one seat. null: anything else,
// including the older prices listed after a per-seat plan's first one (a
// flat Team price kept for its subscribers, say), whose quantity billing
// never changes.
export type PriceRole = "seat" | "flat";
export function priceRole(
  prices: PlanPrices,
  priceId: string | null | undefined,
): PriceRole | null {
  if (!priceId) return null;
  for (const plan of paidPlanIds) {
    const ids = prices[plan];
    if (isPerSeat(plan)) {
      if (ids[0] === priceId) return "seat";
    } else if (ids.includes(priceId)) return "flat";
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
