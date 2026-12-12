import {
  checkManagedPaymentsEligibility,
  type ManagedPaymentsCartItem,
  type ManagedPaymentsEligibility,
} from "@repo/contracts";
import type { Environment } from "../../../config/env.js";

/**
 * Stripe Managed Payments (Merchant of Record) helper (PRD 154, Part A).
 *
 * When `STRIPE_MANAGED_PAYMENTS=on` or `PAYMENT_PROVIDER=stripe_managed` is set:
 * - SaaS plan subscriptions are eligible digital software and enable
 *   `managed_payments: { enabled: true }` on Stripe Checkout Sessions.
 * - Store carts check every item via `checkManagedPaymentsEligibility(...)`:
 *   pure digital / course / license carts use Managed Payments; physical goods,
 *   coaching/bookings, in-person event tickets, instalments, or mixed carts
 *   automatically fall back to standard Stripe Checkout.
 */
export function isStripeManagedPaymentsEnabled(
  env: Pick<Environment, "PAYMENT_PROVIDER" | "STRIPE_MANAGED_PAYMENTS">,
): boolean {
  return (
    env.PAYMENT_PROVIDER === "stripe_managed" ||
    (env.PAYMENT_PROVIDER === "stripe" && Boolean(env.STRIPE_MANAGED_PAYMENTS))
  );
}

export function resolveStoreManagedPayments(
  env: Pick<Environment, "PAYMENT_PROVIDER" | "STRIPE_MANAGED_PAYMENTS">,
  items: readonly ManagedPaymentsCartItem[],
): ManagedPaymentsEligibility & { enabled: boolean } {
  if (!isStripeManagedPaymentsEnabled(env)) {
    return {
      enabled: false,
      eligible: false,
      reason: "Stripe Managed Payments is switched off.",
    };
  }
  const eligibility = checkManagedPaymentsEligibility(items);
  return {
    ...eligibility,
    enabled: eligibility.eligible,
  };
}
