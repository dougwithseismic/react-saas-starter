import type {
  AffiliateStatus,
  AffiliateTerms,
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

// The terms in plain words, for the affiliate page and the admin pages.
export function termsLines(terms: AffiliateTerms) {
  const minimums = Object.entries(terms.payoutMinimums)
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => formatMoney(amount, currency));
  return [
    `${terms.commissionPercent}% of what each customer you refer pays, after tax.`,
    terms.commissionMonths === null
      ? "For as long as the customer keeps paying."
      : `For the first ${plural(terms.commissionMonths, "month")} after the customer's first payment.`,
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
export function previousMonth(month: string) {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 2, 1)).toISOString().slice(0, 7);
}
