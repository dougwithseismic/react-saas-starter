import type {
  AffiliateStatus,
  AffiliateTerms,
  CommissionCap,
  CommissionCaps,
  CommissionRate,
  CommissionStatus,
  GroupApplicationMode,
  InviteStatus,
  PayoutMethod,
} from "@repo/contracts";
import { formatMoney } from "../billing/copy";

export { formatDate, formatMoney } from "../billing/copy";

export const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;
export const formatCount = (value: number) => value.toLocaleString("en-GB");

export function rateCopy(rate: CommissionRate) {
  return `${rate.commissionPercent}% ${
    rate.commissionMonths === null
      ? "for as long as the customer pays"
      : `for ${plural(rate.commissionMonths, "month")}`
  }`;
}

// A group's commission caps (PRD 138) in plain words; null when it has none.
export function capsLine(caps: CommissionCaps | null | undefined) {
  if (!caps) return null;
  const money = (amount: number) => formatMoney(amount, caps.currency);
  const parts = [
    caps.perCustomer !== null &&
      `up to ${money(caps.perCustomer)} from each customer you refer`,
    caps.perMonth !== null && `up to ${money(caps.perMonth)} a calendar month`,
  ].filter((part): part is string => Boolean(part));
  if (!parts.length) return null;
  return `You can earn ${parts.join(", and ")}. A commission past ${
    parts.length > 1 ? "either limit" : "the limit"
  } is cut to what's left of it.`;
}
// The caps in a few words for admin summaries: "capped at £50.00 a customer
// and £400.00 a month"; null when there are none.
export function capsCopy(caps: CommissionCaps | null | undefined) {
  if (!caps) return null;
  const parts = [
    caps.perCustomer !== null &&
      `${formatMoney(caps.perCustomer, caps.currency)} a customer`,
    caps.perMonth !== null &&
      `${formatMoney(caps.perMonth, caps.currency)} a month`,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? `capped at ${parts.join(" and ")}` : null;
}
// Why a cap cut a commission: "This month's limit of £500.00 was reached".
export function capReason(cap: CommissionCap, currency: string) {
  const limit = formatMoney(cap.limit, currency);
  return cap.kind === "month"
    ? `This month's limit of ${limit} was reached`
    : `This customer's limit of ${limit} was reached`;
}
// The reason with what it would have earned, for a commission's facts.
export function capFact(cap: CommissionCap, currency: string) {
  return `${capReason(cap, currency)}; it would have been ${formatMoney(cap.uncapped, currency)}`;
}
// A commission's status for the affiliate: one a cap cut to nothing is kept
// as reversed, so it's never paid, but it reads as capped.
export function commissionLabel(commission: {
  status: CommissionStatus;
  earned: number;
  cap?: CommissionCap | null;
}) {
  return commission.cap && commission.earned === 0
    ? "Capped"
    : commissionLabels[commission.status];
}

// The terms in plain words, for the affiliate page and the admin pages.
export function termsLines(terms: AffiliateTerms) {
  const minimums = Object.entries(terms.payoutMinimums)
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => formatMoney(amount, currency));
  const caps = capsLine(terms.caps);
  return [
    `${terms.commissionPercent}% of what each customer you refer pays, after tax.`,
    terms.commissionMonths === null
      ? "For as long as the customer keeps paying."
      : `For the first ${plural(terms.commissionMonths, "month")} after the customer's first payment.`,
    ...(caps ? [caps] : []),
    `Your link counts for ${plural(terms.cookieDays, "day")} after someone follows it. The first affiliate link they followed is the one that counts.`,
    `Commission waits ${plural(terms.refundWindowDays, "day")} in case of a refund, then it's approved. A refund reverses it.`,
    minimums.length
      ? `Approved commission is paid once a month, by bank transfer, PayPal or Wise, once it reaches ${minimums.join(", ")}. Smaller balances carry over.`
      : "Approved commission is paid once a month, by bank transfer, PayPal or Wise.",
    "You can't earn on your own organisations.",
  ];
}

export const statusLabels: Record<AffiliateStatus, string> = {
  applied: "Waiting for a decision",
  approved: "Approved",
  rejected: "Not approved",
  suspended: "Paused",
  closed: "Account deleted",
};
export const commissionLabels: Record<CommissionStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  paid: "Paid",
  reversed: "Reversed",
};
export const applicationModeLabels: Record<GroupApplicationMode, string> = {
  review: "Apply, then an admin decides",
  auto: "Approved on applying",
  invite: "Invite only",
};
export const inviteStatusLabels: Record<InviteStatus, string> = {
  pending: "Waiting",
  accepted: "Joined",
  expired: "Expired",
  revoked: "Withdrawn",
};
export const payoutMethodLabels: Record<PayoutMethod, string> = {
  bank: "Bank transfer",
  paypal: "PayPal",
  wise: "Wise",
};
export const payoutDetailsHint: Record<PayoutMethod, string> = {
  bank: "Account name, bank, IBAN or account and sort code",
  paypal: "The email address of your PayPal account",
  wise: "The email address or Wise tag to pay",
};

export function rateLabel(basisPoints: number) {
  return `${basisPoints / 100}%`;
}
// The current UTC month, YYYY-MM, which statements use.
export function currentMonth(date = new Date()) {
  return date.toISOString().slice(0, 7);
}
// A YYYY-MM month in words: "December 2026".
export function monthCopy(month: string) {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, index - 1, 1)));
}
export function previousMonth(month: string) {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 2, 1)).toISOString().slice(0, 7);
}
