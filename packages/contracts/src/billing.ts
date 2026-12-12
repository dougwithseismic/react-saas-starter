import { z } from "zod";

// Plans and what each one allows. The web app and the API both read these, so
// a limit changes in one place. Stripe price ids are server configuration
// (STRIPE_PRICE_PRO, STRIPE_PRICE_TEAM, and STRIPE_PRICE_<PLAN>_YEARLY for
// a yearly price); `price` and `yearlyPrice` are the labels shown before
// Checkout, which always shows the real amount. Keep them in step.
export const planIds = ["free", "pro", "team"] as const;
// The currency the plans' Stripe prices charge in, which their labels are
// written in. Admin → Store's settings say so when the shop sells in
// another, so the site doesn't show two currencies unawares.
export const planCurrency = "GBP";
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
// Monthly or yearly (PRD 125). A paid plan can have a Stripe price for
// each, or for one of them; entitlements are the plan's, whichever is paid.
export const billingIntervals = ["month", "year"] as const;
export const billingIntervalSchema = z.enum(billingIntervals);
export type BillingInterval = z.infer<typeof billingIntervalSchema>;
export type Plan = {
  id: PlanId;
  name: string;
  description: string;
  pricing: PlanPricing;
  // The monthly price's label.
  price: string;
  // The yearly price's label (PRD 125), or null for a plan not sold
  // yearly. With it, pricing cards offer Monthly and Yearly.
  yearlyPrice: string | null;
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
    price: "£0",
    yearlyPrice: null,
    trialDays: 0,
    entitlements: { seats: 1, projects: 3, features: [] },
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "For small teams doing real work.",
    pricing: "flat",
    price: "£15 a month",
    yearlyPrice: "£150 a year",
    trialDays: 14,
    entitlements: { seats: 5, projects: 25, features: ["apiAccess"] },
  },
  team: {
    id: "team",
    name: "Team",
    description: "For growing teams that need more control.",
    pricing: "perSeat",
    price: "£8 a seat a month",
    yearlyPrice: "£80 a seat a year",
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
/**
 * The last days of a prepaid term (a gift's or a store bundle's, PRD 121):
 * a subscription to a plan it gives can start now, billed from the term's
 * end, so nothing is paid twice and there's no gap.
 */
export const prepaidRenewDays = 7;
// Stripe starts a deferred first payment no sooner than 48 hours away.
export const deferredBillingMinMs = 48 * 60 * 60 * 1000 + 5 * 60 * 1000;
export function prepaidRenewable(endsAt: Date | string, at = new Date()) {
  const ends = new Date(endsAt).getTime();
  return ends > at.getTime() && ends - at.getTime() <= prepaidRenewDays * 864e5;
}
/** When a subscription bought in a term's last days first pays: its end, or 48 hours away. */
export function deferredBillingStart(endsAt: Date | string, at = new Date()) {
  return new Date(
    Math.max(new Date(endsAt).getTime(), at.getTime() + deferredBillingMinMs),
  );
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
// period beside it: "£8" and "/seat/month", or "£80" and "/seat/year". A
// plan not sold yearly gives its monthly price.
export function priceParts(plan: Plan, interval: BillingInterval = "month") {
  const yearly = interval === "year" && plan.yearlyPrice !== null;
  const period = yearly ? "year" : "month";
  return {
    amount: (yearly ? (plan.yearlyPrice ?? "") : plan.price).replace(
      / a (seat a )?(month|year)$/,
      "",
    ),
    unit: plan.pricing === "perSeat" ? `/seat/${period}` : `/${period}`,
  };
}
// The number in a price label, in minor units: "£1,250.50 a year" and
// "€1.250,50 a year" are 125050. The last "." or "," is the decimal point
// when one or two digits follow it; any other is a thousands separator.
// null for a label without one.
export function labelAmount(label: string): number | null {
  const match = /\d[\d.,]*/.exec(label);
  if (!match) return null;
  const number = match[0].replace(/[.,]$/, "");
  const decimal = /[.,](\d{1,2})$/.exec(number);
  const whole = (decimal ? number.slice(0, decimal.index) : number).replace(
    /[.,]/g,
    "",
  );
  return Math.round(Number(`${whole}.${decimal?.[1] ?? "0"}`) * 100);
}
// What a year costs less on the yearly price than on twelve monthly
// payments, as a whole percent rounded down so it's never overstated
// (PRD 125). null when it costs the same or more. Both in minor units of
// one currency.
export function yearlySaving(monthly: number, yearly: number): number | null {
  if (monthly <= 0 || yearly <= 0) return null;
  const saving = Math.floor(((monthly * 12 - yearly) * 100) / (monthly * 12));
  return saving > 0 ? saving : null;
}
// A plan's saving on its labels: Pro's £150 a year against £15 a month.
export function planYearlySaving(plan: Plan): number | null {
  const monthly = labelAmount(plan.price);
  const yearly = plan.yearlyPrice ? labelAmount(plan.yearlyPrice) : null;
  return monthly && yearly ? yearlySaving(monthly, yearly) : null;
}
// "Save 16%".
export const savingLabel = (saving: number) => `Save ${saving}%`;
// A formatted total for a month or a year (PRD 125): "£150 a year", or
// "£800 a year for 10 seats". Each side formats the total its own way.
export const periodCost = (
  total: string,
  quantity: number,
  per: BillingInterval,
) =>
  quantity > 1
    ? `${total} a ${per} for ${quantity} seats`
    : `${total} a ${per}`;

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

// Usage-based billing (PRD 70). A meter counts something an organisation
// uses (API calls in the example), and each plan says how much of it is
// included each billing period and what happens past that: pay as you go
// at `overage` (a label for the projection: Stripe's metered price charges
// the real amount), or, with `overage` null, a hard cap that refuses more
// until the period starts again. `included` null means no limit. Every
// unit is reported to Stripe as a meter event named `eventName`; the
// plan's metered price in Stripe (STRIPE_USAGE_PRICE_<PLAN>) bills what's
// past the included amount.
export const meterIds = ["apiCalls"] as const;
export const meterIdSchema = z.enum(meterIds);
export type MeterId = z.infer<typeof meterIdSchema>;
export type MeterAllowance = {
  included: number | null;
  // Minor units of `planCurrency` for each `per` units past `included`.
  overage: { amount: number; per: number } | null;
};
export type Meter = {
  id: MeterId;
  name: string;
  // The unit, one and many: "call", "calls".
  unit: string;
  units: string;
  // The Stripe meter's event name.
  eventName: string;
  allowances: Record<PlanId, MeterAllowance>;
};
export const meters = {
  apiCalls: {
    id: "apiCalls",
    name: "API calls",
    unit: "call",
    units: "calls",
    eventName: "api_calls",
    allowances: {
      free: { included: 0, overage: null },
      pro: { included: 10_000, overage: null },
      team: { included: 100_000, overage: { amount: 50, per: 1000 } },
    },
  },
} as const satisfies Record<MeterId, Meter>;
export function meterAllowance(plan: PlanId, meter: MeterId): MeterAllowance {
  return meters[meter].allowances[plan];
}
// Owners hear at 80% of an included amount, and again when it's used up.
export const usageLevels = ["ok", "warning", "exhausted"] as const;
export type UsageLevel = (typeof usageLevels)[number];
export const usageWarningShare = 0.8;
export function usageLevel(used: number, included: number | null): UsageLevel {
  if (included === null) return "ok";
  if (used >= included) return "exhausted";
  return used >= included * usageWarningShare ? "warning" : "ok";
}
// The level a recording crossed into, when it crossed one.
export function usageCrossed(
  before: number,
  after: number,
  included: number | null,
): UsageLevel | null {
  const from = usageLevel(before, included);
  const to = usageLevel(after, included);
  return to !== from && to !== "ok" ? to : null;
}
// What units past the included amount cost, in minor units, as the
// projection shows it.
export function overageCost(units: number, allowance: MeterAllowance) {
  if (!allowance.overage || units <= 0) return 0;
  return Math.round((units * allowance.overage.amount) / allowance.overage.per);
}
export const usageLimitCode = "USAGE_LIMIT_REACHED";
// The first plan after this one that gives more of the meter: more
// included, no limit, or pay as you go past it.
export function liftingPlan(plan: PlanId, meter: MeterId): PlanId | null {
  const now = meterAllowance(plan, meter);
  if (now.included === null || now.overage) return null;
  const included = now.included;
  return (
    planIds.slice(planIds.indexOf(plan) + 1).find((id) => {
      const next = meterAllowance(id, meter);
      return (
        next.included === null || next.included > included || !!next.overage
      );
    }) ?? null
  );
}
const counted = (count: number, meter: Meter) =>
  `${count.toLocaleString("en-GB")} ${count === 1 ? meter.unit : meter.units}`;
// "10,000 calls", "1 call".
export const meterCount = (count: number, meter: MeterId) =>
  counted(count, meters[meter]);
// A usage warning's headline, for the owners' email and the banner.
export function usageAlertTitle(
  organizationName: string,
  meter: MeterId,
  level: Exclude<UsageLevel, "ok">,
) {
  const what = meters[meter].name.toLowerCase();
  return level === "warning"
    ? `${organizationName} has used ${usageWarningShare * 100}% of its ${what}`
    : `${organizationName} has used all its ${what}`;
}
// Why usage past a hard cap was refused, naming the plan that lifts it.
export function usageLimitMessage(plan: PlanId, meter: MeterId) {
  const m: Meter = meters[meter];
  const { included } = meterAllowance(plan, meter);
  const name = plans[plan].name;
  const has =
    included === 0
      ? `${name} doesn't include ${m.name.toLowerCase()}`
      : `${name} includes ${counted(included ?? 0, m)} a billing period, and this organisation has used them`;
  const next = liftingPlan(plan, meter);
  if (!next) return `${has}. More can be used when the next period starts.`;
  const more = meterAllowance(next, meter);
  const lift =
    more.included === null
      ? "with no limit"
      : more.overage
        ? `for ${counted(more.included, m)} a period and more as you go`
        : `for ${counted(more.included, m)} a period`;
  return `${has}. Upgrade to ${plans[next].name} in Billing ${lift}.`;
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

// Subscriptions that already bill in this Stripe account, from before the
// site (PRD 100, part C3), by where each stands: linked to a workspace,
// asked of Stripe, waiting for its person, or refused by Stripe. The states
// are on subscription_claims in packages/db.
const claimCount = z.number().int().nonnegative().default(0);
export const subscriptionClaimCountsSchema = z.object({
  linked: claimCount,
  requested: claimCount,
  waiting: claimCount,
  failed: claimCount,
});
export type SubscriptionClaimCounts = z.infer<
  typeof subscriptionClaimCountsSchema
>;
export const emptySubscriptionClaimCounts = (): SubscriptionClaimCounts =>
  subscriptionClaimCountsSchema.parse({});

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

// One meter this billing period (PRD 70): what's used against what's
// included, and where it's heading at this rate.
export const meterUsageSchema = z.object({
  meter: meterIdSchema,
  name: z.string(),
  unit: z.string(),
  units: z.string(),
  used: z.number().int().nonnegative(),
  // null: no limit.
  included: z.number().int().nonnegative().nullable(),
  // true when usage past `included` is refused rather than billed.
  capped: z.boolean(),
  level: z.enum(usageLevels),
  // Units past the included amount so far, and what they cost (minor
  // units of `currency`).
  overage: z.number().int().nonnegative(),
  overageCost: z.number().int().nonnegative(),
  // Overage pricing as a label's numbers, or null on a capped plan.
  price: z.object({ amount: z.number(), per: z.number() }).nullable(),
  // At this rate by the period's end, and what the overage would cost;
  // null until a day of the period has passed.
  projected: z
    .object({
      used: z.number().int().nonnegative(),
      overageCost: z.number().int().nonnegative(),
    })
    .nullable(),
  currency: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
});
export type MeterUsage = z.infer<typeof meterUsageSchema>;

// A running prepaid plan term (PRD 93, part D2): its plan and when it ends.
export const prepaidTermSchema = z.object({
  plan: paidPlanIdSchema,
  endsAt: z.string(),
  /**
   * In its last prepaidRenewDays (PRD 121): a plan it gives can be
   * subscribed to now, first paid when it ends.
   */
  renewable: z.boolean().optional(),
});

export const billingSubscriptionSchema = z.object({
  plan: planIdSchema.nullable(),
  // How often its plan price bills (PRD 125), as the webhook last wrote
  // it; null for a price that's neither monthly nor yearly, or not known
  // yet.
  interval: billingIntervalSchema.nullable().default(null),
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
  // false when the server has no active payment provider keys; every organisation is on Free.
  enabled: z.boolean(),
  // Active payment provider id & display name (PRD 179).
  provider: z.string().optional(),
  providerName: z.string().optional(),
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
  // The prices checkout offers (PRD 125): each purchasable plan's monthly
  // and yearly ones that are set up.
  checkoutPrices: z
    .array(
      z.object({ plan: paidPlanIdSchema, interval: billingIntervalSchema }),
    )
    .default([]),
  // A monthly subscription's way to yearly (PRD 125), for owners and
  // admins while its plan has a yearly price: Stripe's two prices, in
  // minor units of `currency` for each seat, the seats billed, the saving,
  // and the offer made before this renewal, if there's one standing.
  yearly: z
    .object({
      monthlyAmount: z.number().int().nonnegative(),
      yearlyAmount: z.number().int().nonnegative(),
      currency: z.string(),
      quantity: z.number().int().positive(),
      saving: z.number().int().positive().nullable(),
      offer: z.object({ id: z.string(), renewsAt: z.string() }).nullable(),
    })
    .nullable()
    .default(null),
  seats: seatSummarySchema,
  // A prepaid term a store bundle granted (PRD 93, part D2) running now,
  // the furthest-reaching of the best plan's: the plan and when it ends.
  prepaid: prepaidTermSchema.nullable().optional(),
  // Each meter this billing period (PRD 70).
  usage: z.array(meterUsageSchema).optional(),
});
export const checkoutInputSchema = z.object({
  plan: paidPlanIdSchema,
  // The plan's monthly or yearly price (PRD 125); monthly when left out,
  // or the only one the plan has.
  interval: billingIntervalSchema.optional(),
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
  flow: z.enum(["manage", "cancel", "payment_method_update"]).optional(),
});
export type BillingPortalInput = z.infer<typeof billingPortalInputSchema>;
export const billingRedirectSchema = z.object({ url: z.url() });
// Switch to yearly (PRD 125): asked of Stripe, which confirms it through
// the webhook; Billing shows the yearly plan once that's written.
export const yearlySwitchSchema = z.object({ requested: z.literal(true) });
// The plans checkout sells yearly, for the site's pricing cards and paywalls
// (PRD 125). Public: a plan's yearlyPrice label alone doesn't make it
// sellable, as its STRIPE_PRICE_*_YEARLY may not be set. `sold` is every
// paid plan checkout sells at all, so the sign-up page promises checkout
// only when there's one to open (and Billing otherwise); an older server
// leaves it out, which reads as selling, as before. `samples` is true on
// the starter's demo (DEMO_EMAIL set, starter-demo.ts), whose plans show
// how a buyer's product bills; left out, they're the site's own.
export const billingPlansSchema = z.object({
  sold: z.array(paidPlanIdSchema).optional(),
  yearly: z.array(paidPlanIdSchema),
  samples: z.boolean().optional(),
});
export type BillingPlans = z.infer<typeof billingPlansSchema>;
// How long before a monthly renewal the yearly offer is made, and how
// long after one before another (PRD 125): once a term at most.
export const yearlyOfferDays = 7;
export const yearlyOfferGapDays = 365;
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

// Dunning & failed-payment recovery (PRD 165): three escalating emails per
// failed invoice (Day 0, Day 3, Day 7), auto-cancelled once paid or ended.
export const dunningSteps = [1, 2, 3] as const;
export type DunningStep = (typeof dunningSteps)[number];
export const dunningDelaysDays: Record<DunningStep, number> = {
  1: 0,
  2: 3,
  3: 7,
};
export const dunningStatuses = [
  "pending",
  "sent",
  "cancelled",
  "failed",
] as const;
export type DunningStatus = (typeof dunningStatuses)[number];

// Cancel-save exit survey & retention offers (PRD 165).
export const cancelReasons = [
  "too_expensive",
  "missing_features",
  "not_using",
  "switching",
  "temporary_pause",
  "other",
] as const;
export type CancelReason = (typeof cancelReasons)[number];
export const cancelReasonSchema = z.enum(cancelReasons);
export const cancelReasonLabels: Record<CancelReason, string> = {
  too_expensive: "Too expensive for what we use",
  missing_features: "Missing features we need",
  not_using: "We aren't using it enough",
  switching: "Switching to another tool",
  temporary_pause: "Taking a temporary break",
  other: "Something else",
};

export const retentionActions = ["pause", "keep", "cancel"] as const;
export type RetentionAction = (typeof retentionActions)[number];
export const retentionOutcomes = [
  "paused",
  "kept",
  "proceeded_to_cancel",
] as const;
export type RetentionOutcome = (typeof retentionOutcomes)[number];

export const retentionActionInputSchema = z.object({
  reason: cancelReasonSchema,
  comment: z.string().trim().max(1000).optional(),
  action: z.enum(retentionActions),
  returnPath: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site")
    .optional(),
});
export type RetentionActionInput = z.infer<typeof retentionActionInputSchema>;

export const retentionActionResultSchema = z.object({
  outcome: z.enum(retentionOutcomes),
  /** Set when `outcome === "paused"`: ISO timestamp when billing resumes. */
  resumesAt: z.string().nullable(),
  /** Set when `outcome === "proceeded_to_cancel"`: Stripe portal cancel URL. */
  portalUrl: z.url().nullable(),
});
export type RetentionActionResult = z.infer<typeof retentionActionResultSchema>;

export const dunningNoticeItemSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  invoiceId: z.string(),
  step: z.number().int().min(1).max(3),
  amountDue: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.enum(dunningStatuses),
  dueAt: z.string(),
  sentAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
});
export type DunningNoticeItem = z.infer<typeof dunningNoticeItemSchema>;

export const cancellationFeedbackItemSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  plan: z.string(),
  monthlyValue: z.number().int().nonnegative(),
  currency: z.string(),
  reason: cancelReasonSchema,
  comment: z.string().nullable(),
  outcome: z.enum(retentionOutcomes),
  createdAt: z.string(),
});
export type CancellationFeedbackItem = z.infer<
  typeof cancellationFeedbackItemSchema
>;

export const adminRetentionReportSchema = z.object({
  surveys: z.number().int().nonnegative(),
  saved: z.number().int().nonnegative(),
  paused: z.number().int().nonnegative(),
  kept: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  saveRate: z.number().min(0).max(100),
  savedMonthlyMinor: z.number().int().nonnegative(),
  currency: z.string(),
  activeDunning: z.number().int().nonnegative(),
  byReason: z.array(
    z.object({
      reason: cancelReasonSchema,
      count: z.number().int().nonnegative(),
      saved: z.number().int().nonnegative(),
    }),
  ),
  recentFeedback: z.array(cancellationFeedbackItemSchema),
  recentDunning: z.array(dunningNoticeItemSchema),
});
export type AdminRetentionReport = z.infer<typeof adminRetentionReportSchema>;

// B2B Stripe Tax & VAT/GST ID collection (PRD 168, Part B).
export const taxIdTypes = [
  "eu_vat",
  "gb_vat",
  "us_ein",
  "au_abn",
  "ca_gst_hst",
  "other",
] as const;
export type TaxIdType = (typeof taxIdTypes)[number];
export const taxIdTypeSchema = z.enum(taxIdTypes);

export const taxIdTypeLabels: Record<TaxIdType, string> = {
  eu_vat: "EU VAT",
  gb_vat: "UK VAT",
  us_ein: "US EIN",
  au_abn: "Australian ABN",
  ca_gst_hst: "Canadian GST / HST",
  other: "Other tax ID",
};

export const billingTaxProfileSchema = z.object({
  legalName: z.string().nullable(),
  taxId: z.string().nullable(),
  taxIdType: taxIdTypeSchema.nullable(),
  billingCountry: z.string().nullable(),
  billingAddress: z.string().nullable(),
  automaticTaxEnabled: z.boolean(),
  taxIdCollectionEnabled: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type BillingTaxProfile = z.infer<typeof billingTaxProfileSchema>;

export const billingTaxProfileInputSchema = z.object({
  legalName: z.string().trim().max(200).nullable().optional(),
  taxId: z
    .string()
    .trim()
    .max(64)
    .regex(
      /^[A-Za-z0-9.\-/\s]*$/,
      "Tax ID may only include letters, numbers, spaces, dots, slashes or hyphens",
    )
    .nullable()
    .optional(),
  taxIdType: taxIdTypeSchema.nullable().optional(),
  billingCountry: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine(
      (value) => value === "" || /^[A-Z]{2}$/.test(value),
      "Use a two-letter ISO country code (for example GB, DE or US)",
    )
    .nullable()
    .optional(),
  billingAddress: z.string().trim().max(500).nullable().optional(),
});
export type BillingTaxProfileInput = z.infer<
  typeof billingTaxProfileInputSchema
>;
