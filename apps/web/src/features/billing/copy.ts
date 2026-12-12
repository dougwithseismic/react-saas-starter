import {
  type BillingSummary,
  currencyDecimals,
  type Entitlements,
  type Feature,
  type MeterUsage,
  meterCount,
  type PlanId,
  type PlanPricing,
  periodCost,
  plans,
  usageAlertTitle,
  usageLimitMessage,
  usageWarningShare,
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
      const yearly = subscription.interval === "year" ? "Paid yearly. " : "";
      return renews ? `${yearly}Renews on ${renews}.` : `${yearly}Active.`;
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
// Switch to yearly's words (PRD 125), from Stripe's two prices: the
// heading (with the offer's renewal date while one stands), what a year
// costs against twelve months, and what the switch does.
export function yearlyCopy(summary: BillingSummary) {
  const { yearly, subscription, organization } = summary;
  if (!yearly) return null;
  const { monthlyAmount, yearlyAmount, currency, quantity, saving, offer } =
    yearly;
  const plan = plans[summary.plan].name;
  const pay = saving ? `Pay yearly and save ${saving}%` : "Pay yearly";
  const year = periodCost(
    formatMoney(yearlyAmount * quantity, currency),
    quantity,
    "year",
  );
  const twelve = formatMoney(monthlyAmount * 12 * quantity, currency);
  const trialEnd =
    subscription?.status === "trialing" && subscription.trialEnd
      ? formatDate(subscription.trialEnd)
      : null;
  const providerName = summary.providerName ?? "Your payment provider";
  return {
    heading: offer
      ? `${plan} renews on ${formatDate(offer.renewsAt)}. ${pay}.`
      : `${pay}.`,
    detail: `${year}, against ${twelve} for twelve months paid monthly.`,
    confirm: trialEnd
      ? `${organization.name}'s ${plan} moves to ${year}. The free trial carries on, and the first yearly payment is taken when it ends on ${trialEnd}.`
      : `${organization.name}'s ${plan} moves to ${year}, starting today. ${providerName} credits the unused part of this month toward the first payment and charges the rest to your payment method on file.`,
  };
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
  const providerName = summary.providerName ?? "your billing provider";
  const change = seats.lastChange;
  // A failed change can be a per-seat count or a flat plan going back to one
  // seat, so it's shown on any plan.
  if (seats.gaveUp)
    lines.push(
      `We couldn't update your seats with ${providerName} after several tries, so your bill may not match your team. Check Manage billing or contact support.`,
    );
  else if (change?.state === "failed")
    lines.push(
      `${providerName} didn't take the change to ${seatCount(change.seats)}. It's sent again shortly.`,
    );
  else if (
    perSeat &&
    change?.state === "requested" &&
    seats.paid !== null &&
    change.seats !== seats.paid
  )
    lines.push(
      `A change to ${seatCount(change.seats)} has gone to ${providerName} and shows here once confirmed.`,
    );
  if (!seats.enforced)
    lines.push(
      `Billing is off, so invitations aren't limited. Member changes are recorded and sync with ${providerName} once billing is on.`,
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

// One meter this billing period (PRD 70): used against what's included,
// what's past it so far and at this rate, and when it starts again. With
// billing off the server sends it uncapped and without warnings.
export function usageStatus(usage: MeterUsage, plan: PlanId) {
  const { used, included, price, projected, currency } = usage;
  const counted = (count: number) => meterCount(count, usage.meter);
  const name = plans[plan].name;
  const resets = formatDate(usage.periodEnd);
  const headline =
    included === null || included === 0
      ? `${counted(used)} used`
      : `${used.toLocaleString("en-GB")} of ${counted(included)} used`;
  const lines: string[] = [];
  if (included !== null && price)
    lines.push(
      `${name} includes ${counted(included)} a billing period, then ${formatMoney(price.amount, currency, true)} per ${counted(price.per)}.`,
    );
  else if (included !== null && usage.capped)
    lines.push(
      `${name} includes ${counted(included)} a billing period. Past that they're refused until it starts again.`,
    );
  if (usage.overage > 0)
    lines.push(
      `${counted(usage.overage)} past what's included so far: ${formatMoney(usage.overageCost, currency)} on the next invoice.`,
    );
  if (projected)
    lines.push(
      projected.overageCost > 0
        ? `At this rate, about ${counted(projected.used)} by ${resets}: ${formatMoney(projected.overageCost, currency)} on top of the plan.`
        : included !== null && projected.used > included && usage.capped
          ? `At this rate, the limit is reached before ${resets}.`
          : `At this rate, about ${counted(projected.used)} by ${resets}.`,
    );
  lines.push(`The count starts again on ${resets}.`);
  const warning =
    usage.level === "exhausted"
      ? usage.capped
        ? usageLimitMessage(plan, usage.meter)
        : `Everything ${name} includes is used. More is billed as you go.`
      : usage.level === "warning"
        ? `${usageWarningShare * 100}% of what ${name} includes is used.`
        : null;
  return {
    headline,
    lines,
    warning,
    share:
      included === null || included === 0
        ? null
        : Math.min(100, (used / included) * 100),
  };
}

// The banner owners and admins see on every other page once a meter passes
// 80% of what the plan includes (PRD 70).
export function usageAlert(summary: BillingSummary) {
  const meter = summary.usage?.find((each) => each.level !== "ok");
  if (!meter || meter.level === "ok") return null;
  const title = `${usageAlertTitle(summary.organization.name, meter.meter, meter.level)} this billing period`;
  if (meter.level === "warning") return `${title}.`;
  return meter.capped
    ? `${title}, so more are refused until ${formatDate(meter.periodEnd)}.`
    : `${title}. More are billed as you go.`;
}
