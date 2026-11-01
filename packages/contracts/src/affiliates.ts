import { z } from "zod";

// The affiliate program's terms. The web app and the API both read these, so
// the page an affiliate reads and the commission the server writes agree.
// They are example values: set your own before you invite anyone. A change
// applies to commissions earned after it; earned ones keep the rate and
// approval date they were written with.
export const payoutMethods = ["bank", "paypal", "wise"] as const;
export const payoutMethodSchema = z.enum(payoutMethods);
export type PayoutMethod = z.infer<typeof payoutMethodSchema>;
export type AffiliateTerms = {
  // Percent of each paid invoice, after tax, that the affiliate earns.
  commissionPercent: number;
  // How many months of payments earn, counted from the organisation's first
  // payment. null means for as long as the organisation pays.
  commissionMonths: number | null;
  // How long a visit through an affiliate's link counts.
  cookieDays: number;
  // Days a commission waits as pending before it is approved, so a refund
  // can reverse it before anyone is paid.
  refundWindowDays: number;
  // The smallest payout per currency, in the currency's smallest unit (5000
  // is $50.00). Smaller balances wait for a later month. A currency that
  // isn't listed has no minimum.
  payoutMinimums: Record<string, number>;
};
export const affiliateTerms: AffiliateTerms = {
  commissionPercent: 20,
  commissionMonths: 12,
  cookieDays: 60,
  refundWindowDays: 30,
  payoutMinimums: { usd: 5000, eur: 5000, gbp: 5000 },
};

export const affiliateTermsSchema = z.object({
  commissionPercent: z.number().positive().max(100),
  commissionMonths: z.number().int().positive().nullable(),
  cookieDays: z.number().int().positive(),
  refundWindowDays: z.number().int().nonnegative(),
  payoutMinimums: z.record(z.string(), z.number().int().nonnegative()),
});

// The commission on a payment: the rate on the amount paid net of tax, in the
// currency's smallest unit. Basis points keep fractional rates exact.
export function commissionBasisPoints(terms: AffiliateTerms) {
  return Math.round(terms.commissionPercent * 100);
}
export function commissionFor(base: number, basisPoints: number) {
  return Math.max(0, Math.round((base * basisPoints) / 10_000));
}
export function payoutMinimum(terms: AffiliateTerms, currency: string) {
  return terms.payoutMinimums[currency.toLowerCase()] ?? 0;
}
// An amount in the currency's smallest unit as a plain decimal, for exports:
// 8400 USD is "84.00", 8400 JPY is "8400".
export function decimalAmount(amount: number, currency: string) {
  const digits =
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return (amount / 10 ** digits).toFixed(digits);
}

// Statement months are calendar months in UTC, written YYYY-MM.
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month like 2026-10");
export function monthOf(date: Date) {
  return date.toISOString().slice(0, 7);
}
export function monthBounds(month: string) {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, index - 1, 1)),
    end: new Date(Date.UTC(year, index, 1)),
  };
}

// closed: the affiliate deleted their account. The row stays, without their
// personal details, so the commissions and payouts it holds add up.
export const affiliateStatuses = [
  "applied",
  "approved",
  "rejected",
  "suspended",
  "closed",
] as const;
export const affiliateStatusSchema = z.enum(affiliateStatuses);
export type AffiliateStatus = z.infer<typeof affiliateStatusSchema>;
export const commissionStatuses = [
  "pending",
  "approved",
  "paid",
  "reversed",
] as const;
export const commissionStatusSchema = z.enum(commissionStatuses);
export type CommissionStatus = z.infer<typeof commissionStatusSchema>;

export const affiliateCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{3,40}$/);
const currencySchema = z.string().regex(/^[a-z]{3}$/);

export const affiliateApplicationSchema = z.object({
  website: z
    .union([
      z.url({ protocol: /^https?$/, error: "Use a web address (https://…)" }),
      z.literal(""),
    ])
    .optional(),
  pitch: z
    .string()
    .trim()
    .min(1, "Say how you'll share it")
    .max(1000, "Keep it under 1,000 characters"),
  payoutMethod: payoutMethodSchema,
  payoutDetails: z
    .string()
    .trim()
    .min(1, "Say where payouts should go")
    .max(500, "Keep it under 500 characters"),
});
export type AffiliateApplication = z.infer<typeof affiliateApplicationSchema>;
export const payoutSettingsSchema = affiliateApplicationSchema.pick({
  payoutMethod: true,
  payoutDetails: true,
});
export const referralVisitSchema = z.object({ code: z.string().max(100) });
export const referralVisitResultSchema = z.object({ accepted: z.boolean() });

// Money per currency, in each currency's smallest unit.
export const earningsSchema = z.object({
  currency: z.string(),
  pending: z.number().int(),
  approved: z.number().int(),
  paid: z.number().int(),
});
export const affiliateStatsSchema = z.object({
  visits: z.number().int(),
  signups: z.number().int(),
  // Referred organisations that have paid at least once.
  customers: z.number().int(),
  earnings: z.array(earningsSchema),
  lastEarnedAt: z.string().nullable(),
});
export const commissionSchema = z.object({
  id: z.string(),
  affiliateId: z.string(),
  organizationId: z.string().nullable(),
  invoiceId: z.string(),
  currency: z.string(),
  // The invoice's amount paid, the tax in it and the rest, which earns.
  amountPaid: z.number().int(),
  tax: z.number().int(),
  base: z.number().int(),
  rateBasisPoints: z.number().int(),
  // The commission as earned, and what is left of it after refunds.
  earned: z.number().int(),
  amount: z.number().int(),
  // How much of the payment has been refunded.
  refunded: z.number().int(),
  status: commissionStatusSchema,
  earnedAt: z.string(),
  approvesAt: z.string(),
  approvedAt: z.string().nullable(),
  reversedAt: z.string().nullable(),
  payoutId: z.string().nullable(),
  paidAt: z.string().nullable(),
  // Who recorded the payout that paid it.
  paidBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type Commission = z.infer<typeof commissionSchema>;

export const ownAffiliateSchema = z.object({
  id: z.string(),
  status: affiliateStatusSchema,
  code: z.string().nullable(),
  link: z.string().nullable(),
  website: z.string().nullable(),
  pitch: z.string(),
  payoutMethod: payoutMethodSchema,
  payoutDetails: z.string(),
  appliedAt: z.string(),
  decidedAt: z.string().nullable(),
});
export const affiliateOverviewSchema = z.object({
  terms: affiliateTermsSchema,
  affiliate: ownAffiliateSchema.nullable(),
  stats: affiliateStatsSchema.nullable(),
  // The latest commissions, newest first.
  commissions: z.array(commissionSchema),
});
export type AffiliateOverview = z.infer<typeof affiliateOverviewSchema>;

// What admins and the read token see of an affiliate. Payout details are
// left out; admins fetch them one affiliate at a time when paying. A closed
// affiliate has no account, so no user id or email, and a placeholder name.
export const adminAffiliateSchema = z.object({
  id: z.string(),
  userId: z.string().nullable(),
  name: z.string(),
  email: z.string().nullable(),
  status: affiliateStatusSchema,
  code: z.string().nullable(),
  link: z.string().nullable(),
  website: z.string().nullable(),
  pitch: z.string(),
  payoutMethod: payoutMethodSchema,
  appliedAt: z.string(),
  decidedAt: z.string().nullable(),
  stats: affiliateStatsSchema,
});
export type AdminAffiliate = z.infer<typeof adminAffiliateSchema>;
export const adminAffiliateListSchema = z.object({
  affiliates: z.array(adminAffiliateSchema),
});
export const applicationListSchema = z.object({
  applications: z.array(adminAffiliateSchema),
});
export const affiliateDecisions = [
  "approve",
  "reject",
  "suspend",
  "reinstate",
] as const;
export const affiliateDecisionSchema = z.object({
  decision: z.enum(affiliateDecisions),
});
export type AffiliateDecision = (typeof affiliateDecisions)[number];
// Commissions across affiliates, newest first, for the admin pages.
export const adminCommissionSchema = commissionSchema.extend({
  affiliate: z.object({ id: z.string(), name: z.string() }),
});
export type AdminCommission = z.infer<typeof adminCommissionSchema>;
export const adminCommissionListSchema = z.object({
  commissions: z.array(adminCommissionSchema),
});
export const commissionQuerySchema = z.object({
  status: commissionStatusSchema.optional(),
  affiliateId: z.string().min(1).max(200).optional(),
});
export const payoutDetailsSchema = z.object({
  payoutMethod: payoutMethodSchema,
  payoutDetails: z.string(),
});

// A month's statement, one row per affiliate and currency. `owed` is approved
// and unpaid by the end of the month, including balances carried over from
// earlier months. `paid` is what payouts for this month paid. `pending` is
// earned by the end of the month but still inside the refund window.
export const statementRowSchema = z.object({
  affiliate: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string().nullable(),
    code: z.string().nullable(),
    status: affiliateStatusSchema,
    payoutMethod: payoutMethodSchema,
  }),
  currency: z.string(),
  owed: z.number().int(),
  paid: z.number().int(),
  pending: z.number().int(),
  minimum: z.number().int(),
  // false when `owed` is under the payout minimum, so it waits.
  payable: z.boolean(),
  // The approved and paid commissions behind `owed` and `paid`.
  commissions: z.array(commissionSchema),
});
export type StatementRow = z.infer<typeof statementRowSchema>;
export const statementSchema = z.object({
  month: monthSchema,
  // true once the month has ended, so `owed` won't grow.
  closed: z.boolean(),
  terms: affiliateTermsSchema,
  rows: z.array(statementRowSchema),
  totals: z.array(
    z.object({
      currency: z.string(),
      owed: z.number().int(),
      paid: z.number().int(),
      pending: z.number().int(),
    }),
  ),
});
export type Statement = z.infer<typeof statementSchema>;
export const statementQuerySchema = z.object({ month: monthSchema });

// A payout a person made outside the app and recorded here. `amount` must be
// what the month's statement says is owed, so a refund that lands while the
// person pays is noticed rather than paid.
export const recordPayoutSchema = z.object({
  affiliateId: z.string().min(1).max(200),
  month: monthSchema,
  currency: currencySchema,
  amount: z.number().int().positive(),
  method: payoutMethodSchema,
  reference: z.string().trim().max(200).optional(),
});
export type RecordPayout = z.infer<typeof recordPayoutSchema>;
export const payoutSchema = z.object({
  id: z.string(),
  affiliate: z.object({ id: z.string(), name: z.string() }),
  month: z.string(),
  currency: z.string(),
  amount: z.number().int(),
  method: payoutMethodSchema,
  reference: z.string().nullable(),
  paidAt: z.string(),
  recordedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  commissionIds: z.array(z.string()),
});
export type Payout = z.infer<typeof payoutSchema>;
export const payoutListSchema = z.object({ payouts: z.array(payoutSchema) });
export const payoutQuerySchema = z.object({ month: monthSchema.optional() });
