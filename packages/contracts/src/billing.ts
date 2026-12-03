import { z } from "zod";

// Plans and what each one allows. The web app and the API both read these, so
// a limit changes in one place. Stripe price ids are server configuration
// (STRIPE_PRICE_PRO, STRIPE_PRICE_TEAM); `price` is the label shown before
// Checkout, which always shows the real amount. Keep the two in step.
export const planIds = ["free", "pro", "team"] as const;
// The currency the plans' Stripe prices charge in, which their labels are
// written in. Admin → Store's settings say so when the shop sells in
// another, so the site doesn't show two currencies unawares.
export const planCurrency = "USD";
export const paidPlanIds = ["pro", "team"] as const;
export const planIdSchema = z.enum(planIds);
export const paidPlanIdSchema = z.enum(paidPlanIds);
export type PlanId = z.infer<typeof planIdSchema>;
export type PaidPlanId = z.infer<typeof paidPlanIdSchema>;

export const featureIds = ["apiAccess", "prioritySupport", "auditLog"] as const;
export type Feature = (typeof featureIds)[number];
export const entitlementsSchema = z.object({
  // null means no limit.
  seats: z.number().int().positive().nullable(),
  projects: z.number().int().positive().nullable(),
  features: z.array(z.enum(featureIds)),
});
export type Entitlements = z.infer<typeof entitlementsSchema>;
// How a plan charges (PRD 63). A flat plan costs the same for any team up to
// its seat limit. A per-seat plan charges for each member: checkout sends the
// member count as the quantity, and joining or leaving changes it in Stripe,
// prorated. Its `seats` entitlement is a cap (null for none).
export const planPricings = ["flat", "perSeat"] as const;
export type PlanPricing = (typeof planPricings)[number];
export type Plan = {
  id: PlanId;
  name: string;
  description: string;
  pricing: PlanPricing;
  price: string;
  // Free trial for an organisation's first subscription. 0 turns it off.
  trialDays: number;
  entitlements: Entitlements;
};
export const plans = {
  free: {
    id: "free",
    name: "Free",
    description: "For trying the app on your own.",
    pricing: "flat",
    price: "$0",
    trialDays: 0,
    entitlements: { seats: 1, projects: 3, features: [] },
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "For small teams doing real work.",
    pricing: "flat",
    price: "$19 a month",
    trialDays: 14,
    entitlements: { seats: 5, projects: 25, features: ["apiAccess"] },
  },
  team: {
    id: "team",
    name: "Team",
    description: "For growing teams that need more control.",
    pricing: "perSeat",
    price: "$10 a seat a month",
    trialDays: 14,
    entitlements: {
      seats: 100,
      projects: null,
      features: ["apiAccess", "prioritySupport", "auditLog"],
    },
  },
} as const satisfies Record<PlanId, Plan>;

// Stripe subscription statuses, mirrored as Stripe sends them.
export const subscriptionStatuses = [
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "canceled",
  "incomplete",
  "incomplete_expired",
  "paused",
] as const;
export type SubscriptionStatus = (typeof subscriptionStatuses)[number];
// Statuses that grant the plan. past_due keeps the plan while Stripe retries a
// failed payment; when the retries run out Stripe moves the subscription to
// unpaid or canceled (your Stripe retry settings decide which) and the
// organisation drops to Free. Remove past_due to cut access on the first
// failed payment instead.
export const entitledStatuses: readonly string[] = [
  "active",
  "trialing",
  "past_due",
];
export function isEntitled(status: string) {
  return entitledStatuses.includes(status);
}
// A subscription Stripe may still charge. While one is open, plan changes go
// through the Customer Portal rather than a new Checkout. Incomplete ones
// expire by themselves.
export function isOpen(status: string) {
  return !["canceled", "incomplete", "incomplete_expired"].includes(status);
}
// True while a failed payment still matters: Stripe is retrying it, or gave
// up and left the subscription unpaid. Not once the subscription has ended.
export function isPaymentFailing(subscription: {
  status: string;
  paymentFailedAt: string | Date | null;
}) {
  if (["canceled", "incomplete_expired"].includes(subscription.status))
    return false;
  return (
    subscription.paymentFailedAt !== null ||
    subscription.status === "past_due" ||
    subscription.status === "unpaid"
  );
}
export function resolvePlan(
  subscription: { plan: string | null; status: string } | null,
): PlanId {
  if (!subscription || !isEntitled(subscription.status)) return "free";
  const parsed = paidPlanIdSchema.safeParse(subscription.plan);
  return parsed.success ? parsed.data : "free";
}
// The larger of two plans, by their place in planIds (Free, Pro, Team).
// planIds must be ordered so each plan includes everything the ones before
// it give: a prepaid term and a subscription are combined this way.
export function higherPlan(a: PlanId, b: PlanId): PlanId {
  return planIds.indexOf(b) > planIds.indexOf(a) ? b : a;
}
// Whether a running prepaid term of `prepaid` already gives `plan` (PRD 93,
// part D2): the same plan or one before it. A subscription to it would
// charge for what's paid for.
export function prepaidCovers(prepaid: PlanId, plan: PlanId) {
  return higherPlan(prepaid, plan) === prepaid;
}
// "Pro is prepaid until 2 Mar 2027." The day is UTC's, as on the server.
export function prepaidMessage(plan: PaidPlanId, endsAt: Date | string) {
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(endsAt));
  return `${plans[plan].name} is prepaid until ${day}.`;
}

// A plan in a store bundle (PRD 93, part D2): "3 months of Pro", prepaid
// and ending on its date, or "Pro membership", which starts the
// subscription at checkout.
export function planItemTitle(plan: PaidPlanId, months: number | null) {
  const name = plans[plan].name;
  if (months === null) return `${name} membership`;
  return `${months} ${months === 1 ? "month" : "months"} of ${name}`;
}
// The row an order shows for the plan's first period, which a bundle's
// subscription charged with it (PRD 93, part D2): "Pro, first period".
export function firstPeriodTitle(plan: string) {
  const id = paidPlanIdSchema.safeParse(plan).data;
  return `${id ? plans[id].name : plan}, first period`;
}
// When a prepaid term of this many months, starting then, ends: the same
// day that many months on, or the month's last day when it's shorter.
export function planTermEnd(start: Date, months: number) {
  const end = new Date(start.getTime());
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
  ).getUTCDate();
  end.setUTCDate(Math.min(day, last));
  return end;
}

export function entitlementsFor(plan: PlanId): Entitlements {
  const { seats, projects, features } = plans[plan].entitlements;
  return { seats, projects, features: [...features] };
}
export function hasFeature(entitlements: Entitlements, feature: Feature) {
  return entitlements.features.includes(feature);
}
export function withinLimit(
  entitlements: Entitlements,
  limit: "seats" | "projects",
  count: number,
) {
  const max = entitlements[limit];
  return max === null || count <= max;
}

export function isPerSeat(plan: PlanId) {
  return plans[plan].pricing === "perSeat";
}
// The price label without its period, for pricing cards that print the
// period beside it: "$10" and "/seat/month".
export function priceParts(plan: Plan) {
  return {
    amount: plan.price.replace(/ a (seat a )?month$/, ""),
    unit: plan.pricing === "perSeat" ? "/seat/month" : "/month",
  };
}

// Seats (PRD 63). Members and open invitations both take a seat, so an
// invitation can't be sent past the plan's limit and accepted later.
export const seatLimitCode = "SEAT_LIMIT_REACHED";
// The first plan with more seats than this one, to point an owner at.
export function roomierPlan(plan: PlanId): PlanId | null {
  const seats = plans[plan].entitlements.seats;
  if (seats === null) return null;
  return (
    planIds.find((id) => {
      const more = plans[id].entitlements.seats;
      return more === null || more > seats;
    }) ?? null
  );
}
// Why an invitation was refused, and what the owner can do about it.
export function seatLimitMessage(plan: PlanId) {
  const { name, entitlements } = plans[plan];
  const seats = entitlements.seats ?? 0;
  const count = `${seats} ${seats === 1 ? "seat" : "seats"}`;
  const next = roomierPlan(plan);
  return next
    ? `${name} includes ${count}, and every one is taken by a member or an open invitation. Upgrade to ${plans[next].name} in Billing to invite more people.`
    : `${name} includes up to ${count}, and every one is taken by a member or an open invitation. Remove a member or cancel an invitation to invite someone new.`;
}
// Why a per-seat checkout was refused: the organisation has more members
// than the plan bills for.
export function seatCheckoutMessage(plan: PlanId, members: number) {
  const { name, entitlements } = plans[plan];
  const seats = entitlements.seats ?? 0;
  return `${name} bills up to ${seats} ${seats === 1 ? "seat" : "seats"}, and this organisation has ${members} members. Remove members until there are ${seats} or fewer, then choose ${name} again.`;
}

// A member change as billing recorded it. "recorded": nothing was sent to
// Stripe (billing is off, the organisation isn't on a per-seat price, or a
// newer change replaced it before it was sent). "requested": the new
// quantity went to Stripe, which confirms it through the webhook. "failed":
// Stripe refused or couldn't be reached; the next change or the sweep sends
// the count again.
export const seatChangeStates = ["recorded", "requested", "failed"] as const;
export type SeatChangeState = (typeof seatChangeStates)[number];
export const seatChangeReasons = [
  "member_added",
  "member_removed",
  "reconcile",
] as const;
export type SeatChangeReason = (typeof seatChangeReasons)[number];
export const seatSummarySchema = z.object({
  pricing: z.enum(planPricings),
  // Members now.
  used: z.number().int().nonnegative(),
  // Open invitations, each holding a seat until accepted, cancelled or expired.
  invited: z.number().int().nonnegative(),
  // The plan's seat limit, or a per-seat plan's cap; null for none.
  limit: z.number().int().positive().nullable(),
  // false while billing is off: invitations aren't limited then, because no
  // plan can be bought.
  enforced: z.boolean(),
  // Seats Stripe has confirmed on a per-seat subscription; null otherwise.
  paid: z.number().int().nonnegative().nullable(),
  // true once Stripe refused the seat count so many times in a row that
  // billing stopped retrying: the bill may not match the team until a
  // member change gets through.
  gaveUp: z.boolean(),
  // The latest member change billing recorded.
  lastChange: z
    .object({
      seats: z.number().int().nonnegative(),
      state: z.enum(seatChangeStates),
      at: z.string(),
    })
    .nullable(),
});
export type SeatSummary = z.infer<typeof seatSummarySchema>;

// A running prepaid plan term (PRD 93, part D2): its plan and when it ends.
export const prepaidTermSchema = z.object({
  plan: paidPlanIdSchema,
  endsAt: z.string(),
});

export const billingSubscriptionSchema = z.object({
  plan: planIdSchema.nullable(),
  status: z.string(),
  cancelAtPeriodEnd: z.boolean(),
  // When a scheduled cancellation takes effect, however it was scheduled.
  cancelAt: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  trialEnd: z.string().nullable(),
  endedAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  paymentFailedAt: z.string().nullable(),
});
export const billingSummarySchema = z.object({
  // false when the server has no Stripe keys; every organisation is on Free.
  enabled: z.boolean(),
  organization: z.object({ id: z.string(), name: z.string() }),
  canManage: z.boolean(),
  plan: planIdSchema,
  entitlements: entitlementsSchema,
  // The live subscription, or the most recent one when none is live.
  subscription: billingSubscriptionSchema.nullable(),
  paymentFailed: z.boolean(),
  hasBillingAccount: z.boolean(),
  trialAvailable: z.boolean(),
  // Paid plans with a configured Stripe price.
  purchasable: z.array(paidPlanIdSchema),
  seats: seatSummarySchema,
  // A prepaid term a store bundle granted (PRD 93, part D2) running now,
  // the furthest-reaching of the best plan's: the plan and when it ends.
  prepaid: prepaidTermSchema.nullable().optional(),
});
export const checkoutInputSchema = z.object({
  plan: paidPlanIdSchema,
  // The language of the site page the visitor last read (PRD 54), so
  // Stripe Checkout opens in it. Unknown codes leave Stripe to choose.
  language: z.string().max(20).optional(),
});
/**
 * Optional with the portal (PRD 101): the site page to come back to
 * (members' home), and `cancel`, which opens Stripe's own cancel step for
 * the open subscription. Without a body it returns to the Billing tab.
 */
export const billingPortalInputSchema = z.strictObject({
  returnPath: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site")
    .optional(),
  flow: z.enum(["manage", "cancel"]).optional(),
});
export type BillingPortalInput = z.infer<typeof billingPortalInputSchema>;
export const billingRedirectSchema = z.object({ url: z.url() });
export const invoiceSchema = z.object({
  id: z.string(),
  number: z.string().nullable(),
  status: z.string().nullable(),
  total: z.number().int(),
  amountPaid: z.number().int(),
  currency: z.string(),
  createdAt: z.string(),
  hostedInvoiceUrl: z.url().nullable(),
  invoicePdf: z.url().nullable(),
});
export const invoiceListSchema = z.object({ invoices: z.array(invoiceSchema) });
export type BillingSubscription = z.infer<typeof billingSubscriptionSchema>;
export type BillingSummary = z.infer<typeof billingSummarySchema>;
export type Invoice = z.infer<typeof invoiceSchema>;
