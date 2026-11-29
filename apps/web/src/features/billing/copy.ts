import {
  type BillingSummary,
  currencyDecimals,
  type Entitlements,
  type Feature,
  type PlanPricing,
  plans,
} from "@repo/contracts";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
export const formatDate = (value: string) => dateFormat.format(new Date(value));
// Stripe amounts are in the currency's smallest unit as Stripe counts it
// (cents for USD, yen for JPY), which isn't always Intl's: 500 ISK from
// Stripe is 5 krónur.
// precise keeps two more decimals below ten minor units, for small averages
// such as revenue per visitor, which would otherwise round to the same
// figure ("$0.00" for both 0.3¢ and 0.4¢).
export function formatMoney(amount: number, currency: string, precise = false) {
  const decimals = currencyDecimals(currency);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency.toUpperCase(),
    ...(precise && Math.abs(amount) < 10
      ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals + 2 }
      : {}),
  }).format(amount / 10 ** decimals);
}

const featureNames: Record<Feature, string> = {
  apiAccess: "API access",
  prioritySupport: "Priority support",
  auditLog: "Audit log",
};
export function entitlementLines(
  entitlements: Entitlements,
  pricing: PlanPricing = "flat",
) {
  const { seats, projects, features } = entitlements;
  return [
    pricing === "perSeat"
      ? seats === null
        ? "Billed per member"
        : `Billed per member, up to ${seats}`
      : seats === null
        ? "Unlimited members"
        : `${seats} ${seats === 1 ? "member" : "members"}`,
    projects === null ? "Unlimited projects" : `${projects} projects`,
    ...features.map((feature) => featureNames[feature]),
  ];
}

const endings: Record<string, string> = {
  payment_failed: " because a payment failed",
  payment_disputed: " because a payment was disputed",
  cancellation_requested: " because it was cancelled",
};
// One sentence on where the subscription stands, for everyone who can see it.
export function subscriptionStatus({ subscription }: BillingSummary) {
  if (!subscription) return "No subscription.";
  const date = (value: string | null) => (value ? formatDate(value) : null);
  const cancelAt = date(subscription.cancelAt);
  switch (subscription.status) {
    case "trialing":
      if (cancelAt)
        return `Free trial. It ends on ${cancelAt} and won't renew.`;
      return subscription.trialEnd
        ? `Free trial until ${date(subscription.trialEnd)}.`
        : "Free trial.";
    case "active": {
      if (cancelAt) return `Cancelled. The plan stays until ${cancelAt}.`;
      const renews = date(subscription.currentPeriodEnd);
      return renews ? `Renews on ${renews}.` : "Active.";
    }
    case "past_due":
      return "The last payment failed. It is being retried, and the plan stays until the retries run out.";
    case "unpaid":
      return "Unpaid. Retries have stopped, so the organisation is on Free until the open invoice is paid.";
    case "canceled": {
      const ended = date(subscription.endedAt);
      const reason = endings[subscription.cancellationReason ?? ""] ?? "";
      return `The subscription ended${ended ? ` on ${ended}` : ""}${reason}.`;
    }
    case "incomplete":
      return "Waiting for the first payment to go through.";
    case "incomplete_expired":
      return "The first payment didn't go through, so the subscription didn't start.";
    case "paused":
      return "Paused. The organisation is on Free until it resumes.";
    default:
      return `Status: ${subscription.status}.`;
  }
}
// What went wrong with a payment and what an owner or admin can do about it.
export function paymentProblem({ organization, subscription }: BillingSummary) {
  const plan = subscription?.plan ? plans[subscription.plan].name : "the plan";
  if (subscription?.status === "unpaid")
    return `Payments for ${organization.name} failed and retries have stopped, so it is on Free. Pay the open invoice to get ${plan} back.`;
  return `A payment for ${organization.name} failed. Update the card to keep ${plan}; the payment is retried automatically.`;
}
const invoiceStatuses: Record<string, string> = {
  paid: "Paid",
  open: "Due",
  void: "Void",
  uncollectible: "Uncollectible",
};
export const invoiceStatus = (status: string | null) =>
  invoiceStatuses[status ?? ""] ?? status ?? "";

const seatCount = (count: number) =>
  `${count} ${count === 1 ? "seat" : "seats"}`;
// Seats used against the plan's limit, what Stripe bills for on a per-seat
// plan, and where the latest member change stands (PRD 63).
export function seatStatus(summary: BillingSummary) {
  const { seats } = summary;
  const name = plans[summary.plan].name;
  const perSeat = seats.pricing === "perSeat";
  const headline =
    perSeat && seats.paid !== null
      ? `${seatCount(seats.used)} used · ${seats.paid} paid`
      : seats.limit !== null
        ? `${seats.used} of ${seatCount(seats.limit)} used`
        : `${seatCount(seats.used)} used`;
  const lines: string[] = [];
  if (seats.invited > 0)
    lines.push(
      seats.invited === 1
        ? "1 open invitation holds a seat until it's accepted, cancelled or expires."
        : `${seats.invited} open invitations each hold a seat until they're accepted, cancelled or expire.`,
    );
  if (perSeat)
    lines.push(
      seats.limit === null
        ? `${name} is billed for each member. Joining or leaving changes the bill, prorated.`
        : `${name} is billed for each member, up to ${seatCount(seats.limit)}. Joining or leaving changes the bill, prorated.`,
    );
  else if (seats.limit !== null)
    lines.push(
      `${name} includes ${seatCount(seats.limit)}. Members and open invitations each take one.`,
    );
  const change = seats.lastChange;
  // A failed change can be a per-seat count or a flat plan going back to one
  // seat, so it's shown on any plan.
  if (seats.gaveUp)
    lines.push(
      "We couldn't update your seats in Stripe after several tries, so your bill may not match your team. Check Manage billing or contact support.",
    );
  else if (change?.state === "failed")
    lines.push(
      `Stripe didn't take the change to ${seatCount(change.seats)}. It's sent again shortly.`,
    );
  else if (
    perSeat &&
    change?.state === "requested" &&
    seats.paid !== null &&
    change.seats !== seats.paid
  )
    lines.push(
      `A change to ${seatCount(change.seats)} has gone to Stripe and shows here once Stripe confirms it.`,
    );
  if (!seats.enforced)
    lines.push(
      "Billing is off, so invitations aren't limited. Member changes are recorded and reach Stripe once billing is on.",
    );
  const full =
    seats.enforced &&
    seats.limit !== null &&
    seats.used + seats.invited >= seats.limit;
  return {
    headline,
    lines,
    full,
    // How full the plan is, for a meter; null when nothing limits it.
    share:
      seats.limit === null
        ? null
        : Math.min(100, ((seats.used + seats.invited) / seats.limit) * 100),
  };
}
