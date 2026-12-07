/*
 * A plan's checkout from the site's pricing cards (PRD 125). A card's button
 * goes to Billing with the plan and the period the card showed
 * (`/organisation/billing?plan=pro&interval=year`), and Billing opens that
 * checkout as soon as it knows the workspace can buy it. Signed out, the
 * button signs them up first (or in) and comes back here, through
 * onboarding's one workspace step, the way a paywall's plan does: the
 * Yearly choice is in the address all the way to Stripe. Where checkout
 * can't open (payments not connected, already on the plan), Billing says
 * why, with the plan's period chosen.
 */
import {
  type BillingInterval,
  type BillingSummary,
  billingIntervalSchema,
  isOpen,
  type PaidPlanId,
  paidPlanIdSchema,
  plans,
  prepaidCovers,
  prepaidMessage,
} from "@repo/contracts";
import { safeRedirect } from "../auth/queries";

export const billingPagePath = "/organisation/billing";
/** Billing's param naming the plan whose checkout opens on arrival. */
export const checkoutPlanParam = "plan";

/** Billing, opening the plan's checkout at the period; yearly only when asked. */
export function planCheckoutPath(
  plan: PaidPlanId,
  interval: BillingInterval = "month",
) {
  const search = new URLSearchParams({ [checkoutPlanParam]: plan });
  if (interval === "year") search.set("interval", interval);
  return `${billingPagePath}?${search}`;
}

/** Sign up, then on to the address. */
export const signUpFor = (path: string) =>
  `/sign-up?redirect=${encodeURIComponent(path)}`;

/** The plan checkout a safe `redirect` is on its way to, or null. */
export function planCheckoutOf(
  redirect: string | null | undefined,
): { plan: PaidPlanId; interval: BillingInterval } | null {
  if (!redirect || safeRedirect(redirect) !== redirect) return null;
  let url: URL;
  try {
    url = new URL(redirect, "http://site.invalid");
  } catch {
    return null;
  }
  if (url.pathname !== billingPagePath) return null;
  const plan = paidPlanIdSchema.safeParse(
    url.searchParams.get(checkoutPlanParam),
  );
  if (!plan.success) return null;
  return {
    plan: plan.data,
    interval:
      billingIntervalSchema.safeParse(url.searchParams.get("interval")).data ??
      "month",
  };
}

/**
 * Why Billing can't open the plan's checkout at the period on arrival, in
 * the buyer's words, or null when it can: only where its own card for the
 * plan would (billing on, an owner or admin, no open subscription, no
 * prepaid term covering it) and checkout sells it at that period. Never
 * the other period in its place: Billing shows the plans instead, with the
 * plan's period chosen.
 */
export function checkoutBlocker(
  summary: BillingSummary,
  plan: PaidPlanId,
  interval: BillingInterval,
): string | null {
  const name = plans[plan].name;
  if (summary.plan === plan)
    return `${summary.organization.name} is already on ${name}.`;
  if (!summary.enabled)
    return `Payments aren't connected on this site yet, so ${name} can't be bought here today.`;
  if (!summary.canManage)
    return "Only the workspace's owners and admins can change its plan.";
  if (summary.subscription !== null && isOpen(summary.subscription.status))
    return "To change plans, use Manage billing.";
  if (summary.prepaid && prepaidCovers(summary.prepaid.plan, plan))
    return prepaidMessage(summary.prepaid.plan, summary.prepaid.endsAt);
  const sells = (period: BillingInterval) =>
    summary.purchasable.includes(plan) &&
    summary.checkoutPrices.some(
      (price) => price.plan === plan && price.interval === period,
    );
  if (sells(interval)) return null;
  return sells(interval === "year" ? "month" : "year")
    ? `${name} isn't sold ${interval === "year" ? "yearly" : "monthly"} here. Choose it below.`
    : `${name} isn't for sale here yet.`;
}

/** Whether Billing opens the plan's checkout at the period on arrival. */
export const opensCheckout = (
  summary: BillingSummary,
  plan: PaidPlanId,
  interval: BillingInterval,
) => checkoutBlocker(summary, plan, interval) === null;

/** The plan as the buyer picked it: "Pro", or "Pro, billed yearly". */
export const pickedPlan = (plan: PaidPlanId, interval: BillingInterval) =>
  `${plans[plan].name}${interval === "year" ? ", billed yearly" : ""}`;

/** Whether a card's button goes to sign-up, which a plan's checkout replaces. */
export const goesToSignUp = (href: string | undefined) =>
  !!href && /^\/sign-up(?:[?#]|$)/.test(href);
