import { z } from "zod";
import { planCurrency } from "./billing.js";
import { currencyDecimals } from "./money.js";

// Commission caps (PRD 138): the most one referred customer can ever earn an
// affiliate, and the most one affiliate can earn in a calendar month (UTC, by
// when the payment was made). They live on a group, beside its rate; the
// default group's are the program's. Amounts are in the program's currency,
// the one plans are billed in, in its smallest unit; commissions in other
// currencies are neither capped nor counted, as nothing converts them.
export const capCurrency = planCurrency.toLowerCase();
export const capKinds = ["customer", "month"] as const;
export const capKindSchema = z.enum(capKinds);
export type CapKind = z.infer<typeof capKindSchema>;
// Up to 100 million in the currency, so a typo can't overflow anything.
const capAmountSchema = z
  .number()
  .int("Use a whole amount")
  .positive("Use an amount above 0")
  .max(10_000_000_000, "Use a smaller amount");
// What an admin sets on a group: null leaves that cap off.
export const capsInputSchema = z.object({
  perCustomer: capAmountSchema.nullable(),
  perMonth: capAmountSchema.nullable(),
});
export type CapsInput = z.infer<typeof capsInputSchema>;
// A group's caps as stored, with the currency they're in.
export const commissionCapsSchema = capsInputSchema.extend({
  currency: z.string().regex(/^[a-z]{3}$/),
});
export type CommissionCaps = z.infer<typeof commissionCapsSchema>;
// The room under one cap: its limit, less what the affiliate has already
// earned under it (what's left of each commission after refunds).
export type CapRoom = { kind: CapKind; limit: number; used: number };
// A commission under the caps on it: when it is more than the room left
// under one, it is cut to the smallest room (never below 0) and names that
// cap; on a tie the customer's. `uncapped` is what it would have earned.
export function capCommission(earned: number, rooms: CapRoom[]) {
  const [binding] = rooms
    .map((room) => ({ ...room, left: Math.max(0, room.limit - room.used) }))
    .filter((room) => room.left < earned)
    .sort(
      (a, b) =>
        a.left - b.left || capKinds.indexOf(a.kind) - capKinds.indexOf(b.kind),
    );
  if (!binding) return { earned, cap: null };
  return {
    earned: binding.left,
    cap: { kind: binding.kind, limit: binding.limit, uncapped: earned },
  };
}
// Caps with neither amount set are no caps.
export function capsOrNull(caps: CommissionCaps | null | undefined) {
  return caps && (caps.perCustomer !== null || caps.perMonth !== null)
    ? caps
    : null;
}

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
  // The group's commission caps; null or missing: none.
  caps?: CommissionCaps | null;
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
  caps: commissionCapsSchema.nullable().optional(),
});

// The commission on a payment: the rate on the amount paid net of tax, in the
// currency's smallest unit. Basis points keep fractional rates exact.
export function commissionBasisPoints(
  terms: Pick<AffiliateTerms, "commissionPercent">,
) {
  return Math.round(terms.commissionPercent * 100);
}
export function commissionFor(base: number, basisPoints: number) {
  return Math.max(0, Math.round((base * basisPoints) / 10_000));
}
export function payoutMinimum(terms: AffiliateTerms, currency: string) {
  return terms.payoutMinimums[currency.toLowerCase()] ?? 0;
}
// An amount in the currency's smallest unit as a plain decimal, for exports:
// 8400 USD is "84.00", 8400 JPY is "8400", and 8400 ISK is "84.00", as
// Stripe counts it.
export function decimalAmount(amount: number, currency: string) {
  const digits = currencyDecimals(currency);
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

// The group from a join link (/affiliates?group=<slug>), and the token
// from an invite (/affiliates?invite=<token>). An invite wins.
export const joinQuerySchema = z.object({
  group: z.string().trim().toLowerCase().max(40).optional(),
  invite: z.string().trim().max(100).optional(),
});
export type JoinQuery = z.infer<typeof joinQuerySchema>;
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
  ...joinQuerySchema.shape,
});
export type AffiliateApplication = z.infer<typeof affiliateApplicationSchema>;
export const payoutSettingsSchema = affiliateApplicationSchema.pick({
  payoutMethod: true,
  payoutDetails: true,
});
export const referralVisitSchema = z.object({
  code: z.string().max(100),
  // The campaign tag from `?via=`. Kept as given; the server drops one that
  // isn't a valid tag rather than refusing the visit.
  via: z.string().max(200).optional(),
});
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
  // How much of the payment has been refunded or lost to a chargeback.
  refunded: z.number().int(),
  status: commissionStatusSchema,
  // The campaign tag the customer came through, if any.
  tag: z.string().nullable(),
  earnedAt: z.string(),
  approvesAt: z.string(),
  approvedAt: z.string().nullable(),
  reversedAt: z.string().nullable(),
  payoutId: z.string().nullable(),
  paidAt: z.string().nullable(),
  // Who recorded the payout that paid it.
  paidBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  // Set when a cap cut it (PRD 138): which one, its limit then, and what it
  // would have earned without it. `earned` is the commission after the cap.
  cap: z
    .object({
      kind: capKindSchema,
      limit: z.number().int(),
      uncapped: z.number().int(),
    })
    .nullable()
    .optional(),
});
export type Commission = z.infer<typeof commissionSchema>;
export type CommissionCap = NonNullable<Commission["cap"]>;

// The group an affiliate is in, as other DTOs mention it.
export const groupRefSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
});
export type GroupRef = z.infer<typeof groupRefSchema>;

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
  group: groupRefSchema,
  // The main short link, /r/<code>, which lands on the group's landing page.
  shortLink: z.string().nullable(),
});
export const affiliateOverviewSchema = z.object({
  // The terms that apply to this person: their group's (or their own rate)
  // over the program's. Before applying, the default group's.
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
  group: groupRefSchema,
  stats: affiliateStatsSchema,
  // The percent they earn now, and whether an admin set it for them.
  commissionPercent: z.number(),
  customRate: z.boolean(),
  openFlags: z.number().int(),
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
  // On approve: the group to put them in. Without it they stay in the group
  // they applied to.
  groupId: z.string().min(1).max(200).optional(),
});
export type AffiliateDecision = (typeof affiliateDecisions)[number];
// Commissions across affiliates for the admin table (PRD 86), with who earned
// each, the customer that paid, and the payout that covered it.
export const adminCommissionSchema = commissionSchema.extend({
  affiliate: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string().nullable(),
    code: z.string().nullable(),
    group: groupRefSchema.nullable(),
  }),
  // Null once the organisation is deleted; the commission stays.
  organization: z.object({ id: z.string(), name: z.string() }).nullable(),
  // The store order a course sale's commission came from (PRD 99, part
  // C1); null for a subscription's invoice.
  order: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  payout: z
    .object({
      id: z.string(),
      month: z.string(),
      method: z.string(),
      reference: z.string().nullable(),
    })
    .nullable(),
  // The invoice (or a course sale's payment) in Stripe's dashboard, when
  // billing runs on Stripe and the id is one of Stripe's.
  invoiceUrl: z.string().nullable(),
});
export type AdminCommission = z.infer<typeof adminCommissionSchema>;
export const commissionSorts = [
  "earned",
  "amount",
  "affiliate",
  "status",
  "approves",
  "paid",
] as const;
export type CommissionSort = (typeof commissionSorts)[number];
export const commissionPageSizes = [25, 50, 100] as const;
// One line per currency and status, over every commission the filter matches
// apart from its status, so each status shows its figure while one is picked.
export const commissionTotalSchema = z.object({
  currency: z.string(),
  status: commissionStatusSchema,
  count: z.number().int(),
  amount: z.number().int(),
});
export type CommissionTotal = z.infer<typeof commissionTotalSchema>;
export const adminCommissionListSchema = z.object({
  commissions: z.array(adminCommissionSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  totals: z.array(commissionTotalSchema),
  // Every campaign tag commissions carry, for the filter.
  tags: z.array(z.string()),
});
export type AdminCommissionList = z.infer<typeof adminCommissionListSchema>;
// A real calendar day: 2026-13-01 and 2026-02-30 are refused.
const commissionDay = z.iso.date("Use a date like 2026-11-30");
// Status takes one or several, comma-separated (`pending,approved`). Dates
// are UTC days, both ends included.
export const commissionQuerySchema = z.object({
  status: z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? value.split(",").filter(Boolean)
          : Array.isArray(value)
            ? value.flatMap((item) => String(item).split(",")).filter(Boolean)
            : value,
      z.array(commissionStatusSchema).max(commissionStatuses.length),
    )
    .optional(),
  affiliateId: z.string().min(1).max(200).optional(),
  groupId: z.string().min(1).max(200).optional(),
  tag: z.string().trim().min(1).max(100).optional(),
  from: commissionDay.optional(),
  to: commissionDay.optional(),
  q: z.string().trim().max(200).optional(),
  sort: z.enum(commissionSorts).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce
    .number()
    .int()
    .refine((size) => (commissionPageSizes as readonly number[]).includes(size))
    .optional(),
});
export type CommissionQuery = z.infer<typeof commissionQuerySchema>;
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

// ---------------------------------------------------------------------------
// Growth (PRD 27): campaign tags, per-affiliate rates, dashboards, fraud
// flags and notifications.

// How many days the dashboards chart, ending today (UTC).
export const growthDays = 30;

// A campaign tag (sub-ID) from `?via=<tag>` on a link: a short slug. An
// unknown or malformed tag is dropped, never rejected, so the visit counts.
export const campaignTagSchema = z
  .string()
  .regex(/^[a-z0-9-]{1,32}$/, "Use up to 32 lowercase letters, digits or -");
export function parseCampaignTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = campaignTagSchema.safeParse(value.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}

// Fraud signals are flags for an admin to judge, never automatic rejections.
// refund_rate is raised when at least `minimumCommissions` of an affiliate's
// commissions exist and `refundShare` of them were refunded or disputed.
export const flagThresholds = { refundShare: 0.3, minimumCommissions: 3 };
export const flagKinds = ["email_match", "same_ip", "refund_rate"] as const;
export const flagKindSchema = z.enum(flagKinds);
export type FlagKind = z.infer<typeof flagKindSchema>;
export const flagStatuses = ["open", "dismissed", "reversed"] as const;
export const flagStatusSchema = z.enum(flagStatuses);
export type FlagStatus = z.infer<typeof flagStatusSchema>;

// Statements are monthly and a month is paid once it has ended, so the next
// payout is the first day of the next UTC month.
export function nextPayoutDate(now: Date) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  ).toISOString();
}

// The terms that decide a commission. A per-affiliate rate replaces both.
export const commissionRateSchema = z.object({
  commissionPercent: z.number().positive().max(100),
  commissionMonths: z.number().int().positive().max(1200).nullable(),
});
export type CommissionRate = z.infer<typeof commissionRateSchema>;
// Where a rate comes from: the affiliate's own, their group's, or the terms.
export const rateSources = ["affiliate", "group", "program"] as const;
// The rate in force for an affiliate, and whether it's their own.
export const affiliateRateSchema = commissionRateSchema.extend({
  custom: z.boolean(),
  source: z.enum(rateSources),
  changedAt: z.string().nullable(),
  changedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AffiliateRate = z.infer<typeof affiliateRateSchema>;
// null goes back to the program's terms.
export const setRateSchema = z.object({
  rate: commissionRateSchema.nullable(),
});
export const rateChangeSchema = z.object({
  id: z.string(),
  rate: commissionRateSchema.nullable(),
  // A group's caps from this change on (PRD 138); missing on an
  // affiliate's own rate, which has none.
  caps: commissionCapsSchema.nullable().optional(),
  changedAt: z.string(),
  changedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});

export const notificationSettingsSchema = z.object({
  decisions: z.boolean(),
  commissions: z.boolean(),
  payouts: z.boolean(),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

// A daily series per currency, in the currency's smallest unit.
export const moneySeriesSchema = z.object({
  currency: z.string(),
  total: z.number().int(),
  values: z.array(z.number().int()),
});
export type MoneySeries = z.infer<typeof moneySeriesSchema>;
export const countSeriesSchema = z.object({
  total: z.number().int(),
  values: z.array(z.number().int()),
});
export const tagStatsSchema = z.object({
  // null: links without a tag.
  tag: z.string().nullable(),
  visits: z.number().int(),
  signups: z.number().int(),
  customers: z.number().int(),
  earnings: z.array(
    z.object({ currency: z.string(), amount: z.number().int() }),
  ),
});
export type TagStats = z.infer<typeof tagStatsSchema>;
// A published site page an affiliate can send people to.
export const landingPageSchema = z.object({
  path: z.string(),
  title: z.string(),
});
// ---------------------------------------------------------------------------
// Groups, short links and invites (PRD 30).

// A path on this site: starts with one /, no spaces or backslashes. It may
// carry a query and a fragment, so a link can land deep in a page.
// A link may not point at another short link or the API.
export const shortLinkPrefix = "/r/";
export function unusableDestination(path: string) {
  return (
    path.startsWith(shortLinkPrefix) ||
    path === "/r" ||
    path === "/api" ||
    path.startsWith("/api/") ||
    path.startsWith("/api?")
  );
}
export const sitePathSchema = z
  .string()
  .trim()
  .max(500, "Keep it under 500 characters")
  .regex(/^\/(?![/\\])[^\s\\]*$/, "Use a path on this site, starting with /")
  .refine(
    (path) => !unusableDestination(path),
    "Point it at a page, not a short link or the API",
  );
// Short links live at /r/<key>. A key is also the link's campaign tag, so
// it is a valid tag, at least three characters long and not starting with -.
export const linkKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    campaignTagSchema.regex(
      /^[a-z0-9][a-z0-9-]{2,}$/,
      "Use 3 to 32 lowercase letters, digits or -, starting with a letter or digit",
    ),
  );
export const affiliateLinkSchema = tagStatsSchema.omit({ tag: true }).extend({
  id: z.string(),
  key: z.string(),
  // The full short link, ready to share.
  url: z.string(),
  destination: z.string(),
  createdAt: z.string(),
});
export type AffiliateLink = z.infer<typeof affiliateLinkSchema>;
export const linkListSchema = z.object({
  links: z.array(affiliateLinkSchema),
  // How many links the affiliate may make themselves (their group's limit).
  maxLinks: z.number().int(),
});
export const createLinkSchema = z.object({
  key: linkKeySchema,
  destination: sitePathSchema,
});
export type CreateLink = z.infer<typeof createLinkSchema>;
export const updateLinkSchema = z.object({ destination: sitePathSchema });

export const affiliateDashboardSchema = z.object({
  // UTC days, oldest first; every series has one value per day.
  days: z.array(z.string()),
  visits: countSeriesSchema,
  signups: countSeriesSchema,
  customers: countSeriesSchema,
  earnings: z.array(moneySeriesSchema),
  // Shares over the same days; null when there is nothing to divide by.
  conversion: z.object({
    visitToSignup: z.number().nullable(),
    signupToPaid: z.number().nullable(),
  }),
  balances: z.array(earningsSchema),
  nextPayoutAt: z.string(),
  rate: affiliateRateSchema,
  tags: z.array(tagStatsSchema),
  pages: z.array(landingPageSchema),
  notifications: notificationSettingsSchema,
  group: groupRefSchema,
  links: z.array(affiliateLinkSchema),
  maxLinks: z.number().int(),
});
export type AffiliateDashboard = z.infer<typeof affiliateDashboardSchema>;

export const affiliateFlagSchema = z.object({
  id: z.string(),
  kind: flagKindSchema,
  status: flagStatusSchema,
  reason: z.string(),
  affiliate: z.object({ id: z.string(), name: z.string() }),
  // The referral it's about; null for flags on the affiliate as a whole.
  organizationId: z.string().nullable(),
  organizationName: z.string().nullable(),
  // Or the course sale's store order it's about (PRD 99, part C1).
  order: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  raisedAt: z.string(),
  resolvedAt: z.string().nullable(),
  resolvedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AffiliateFlag = z.infer<typeof affiliateFlagSchema>;
export const flagListSchema = z.object({ flags: z.array(affiliateFlagSchema) });
export const flagQuerySchema = z.object({
  status: flagStatusSchema.optional(),
  affiliateId: z.string().min(1).max(200).optional(),
});
// dismiss: the flag was fine. reverse: the referral was not; its unpaid
// commissions are reversed and its later invoices earn nothing, nor do its
// person's course sales through the affiliate (PRD 99, part C1).
export const flagActions = ["dismiss", "reverse"] as const;
export const flagActionSchema = z.object({ action: z.enum(flagActions) });
export type FlagAction = (typeof flagActions)[number];

export const programOverviewSchema = z.object({
  days: z.array(z.string()),
  visits: countSeriesSchema,
  signups: countSeriesSchema,
  // What referred organisations paid, before tax, and the commission on it.
  revenue: z.array(moneySeriesSchema),
  commissions: z.array(moneySeriesSchema),
  top: z.array(
    z.object({
      affiliate: z.object({ id: z.string(), name: z.string() }),
      revenue: z.array(
        z.object({ currency: z.string(), amount: z.number().int() }),
      ),
      customers: z.number().int(),
    }),
  ),
  applications: z.number().int(),
  // Every open flag; the list holds the newest of them.
  openFlags: z.number().int(),
  flags: z.array(affiliateFlagSchema),
  terms: affiliateTermsSchema,
});
export type ProgramOverview = z.infer<typeof programOverviewSchema>;

// The room under one cap: its limit, what the affiliate has earned under it
// (after refunds), and what's left.
export const capRoomSchema = z.object({
  limit: z.number().int(),
  earned: z.number().int(),
  left: z.number().int(),
});
// Room under an affiliate's caps (PRD 138): this month's, and each referred
// customer's, tightest first. A customer is the person who came through the
// affiliate (their organisations' invoices and their course purchases
// together), or an organisation with nobody behind it.
export const capRoomsSchema = z.object({
  currency: z.string(),
  month: monthSchema,
  perMonth: capRoomSchema.nullable(),
  customers: z.array(
    capRoomSchema.extend({
      customer: z.object({ id: z.string(), name: z.string() }),
    }),
  ),
});
export type CapRooms = z.infer<typeof capRoomsSchema>;

// One affiliate in full, for the admin's affiliate page.
export const adminAffiliateDetailSchema = z.object({
  affiliate: adminAffiliateSchema,
  rate: affiliateRateSchema,
  rateHistory: z.array(rateChangeSchema),
  flags: z.array(affiliateFlagSchema),
  tags: z.array(tagStatsSchema),
  links: z.array(affiliateLinkSchema),
  // Their group's caps now, the room under them, and the latest
  // commissions a cap cut (PRD 138).
  caps: commissionCapsSchema.nullable().optional(),
  capRoom: capRoomsSchema.nullable().optional(),
  capped: z.array(commissionSchema).optional(),
});
export type AdminAffiliateDetail = z.infer<typeof adminAffiliateDetailSchema>;

// How people join a group. review: they apply and an admin decides. auto:
// they're approved on applying. invite: only people with an invite join.
export const groupApplicationModes = ["review", "auto", "invite"] as const;
export const groupApplicationModeSchema = z.enum(groupApplicationModes);
export type GroupApplicationMode = z.infer<typeof groupApplicationModeSchema>;
export const groupSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,39}$/,
    "Use 2 to 40 lowercase letters, digits or -, starting with a letter or digit",
  );
// Coupon codes (PRD 45). A group's discount for codes its members make: a
// percentage off, for a number of months (null: every payment). null on the
// group means members can't make codes.
export const couponDiscountSchema = z.object({
  percentOff: z.number().int().min(1).max(100),
  months: z.number().int().min(1).max(36).nullable(),
});
export type CouponDiscount = z.infer<typeof couponDiscountSchema>;
export const groupSettingsSchema = z.object({
  name: z.string().trim().min(1, "Name the group").max(80),
  description: z.string().trim().max(500),
  // null: the program's terms.
  rate: commissionRateSchema.nullable(),
  cookieDays: z.number().int().positive().max(3650).nullable(),
  applications: groupApplicationModeSchema,
  landingPath: sitePathSchema,
  maxLinks: z.number().int().min(0).max(100),
  couponDiscount: couponDiscountSchema.nullable(),
  // In the program's currency (capCurrency); null: no caps (PRD 138).
  caps: capsInputSchema.nullable(),
});
export type GroupSettings = z.infer<typeof groupSettingsSchema>;
export const createGroupSchema = groupSettingsSchema.partial().extend({
  name: groupSettingsSchema.shape.name,
  slug: groupSlugSchema,
});
export type CreateGroup = z.infer<typeof createGroupSchema>;
export const updateGroupSchema = groupSettingsSchema.partial();
export type UpdateGroup = z.infer<typeof updateGroupSchema>;
export const affiliateGroupSchema = groupRefSchema.extend({
  description: z.string(),
  rate: commissionRateSchema.nullable(),
  cookieDays: z.number().int().nullable(),
  applications: groupApplicationModeSchema,
  landingPath: z.string(),
  maxLinks: z.number().int(),
  couponDiscount: couponDiscountSchema.nullable(),
  // Missing from groups written before caps (PRD 138) is the same as null.
  caps: commissionCapsSchema.nullable().optional(),
  isDefault: z.boolean(),
  archivedAt: z.string().nullable(),
  // Affiliates in the group now, by status that counts (not closed).
  members: z.number().int(),
  // Where people apply to this group.
  joinLink: z.string(),
  // What a member earns, with the program's terms filled in.
  effective: z.object({
    commissionPercent: z.number(),
    commissionMonths: z.number().int().nullable(),
    cookieDays: z.number().int(),
  }),
});
export type AffiliateGroup = z.infer<typeof affiliateGroupSchema>;
export const groupListSchema = z.object({
  groups: z.array(affiliateGroupSchema),
});
export const groupDetailSchema = z.object({
  group: affiliateGroupSchema,
  rateHistory: z.array(rateChangeSchema),
  members: z.array(adminAffiliateSchema),
});
export type GroupDetail = z.infer<typeof groupDetailSchema>;
export const setGroupSchema = z.object({ groupId: z.string().min(1).max(200) });

export const inviteStatuses = [
  "pending",
  "accepted",
  "expired",
  "revoked",
] as const;
export const inviteStatusSchema = z.enum(inviteStatuses);
export type InviteStatus = z.infer<typeof inviteStatusSchema>;
// Invites last this many days.
export const inviteDays = 30;
export const affiliateInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  group: groupRefSchema,
  // The join link with the invite's token, to copy or resend.
  link: z.string(),
  status: inviteStatusSchema,
  createdAt: z.string(),
  expiresAt: z.string(),
  acceptedAt: z.string().nullable(),
  invitedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AffiliateInvite = z.infer<typeof affiliateInviteSchema>;
export const inviteListSchema = z.object({
  invites: z.array(affiliateInviteSchema),
});
export const createInviteSchema = z.object({
  email: z.email("Use an email address").max(200),
  // Without one, the default group.
  groupId: z.string().min(1).max(200).optional(),
});
export type CreateInvite = z.infer<typeof createInviteSchema>;

// The program as someone about to apply sees it, from a join link or an
// invite (`joinQuerySchema`). Public: no names or addresses beyond the
// group's own.
export const publicProgramSchema = z.object({
  terms: affiliateTermsSchema,
  group: z
    .object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      applications: groupApplicationModeSchema,
    })
    .nullable(),
  // Set when the request carried an invite: whether it can still be used.
  invite: z
    .object({ status: inviteStatusSchema, expiresAt: z.string() })
    .nullable(),
});
export type PublicProgram = z.infer<typeof publicProgramSchema>;

// A code a customer types at checkout, like ADA20: a Stripe promotion code on
// the group's coupon. Paying with it credits the affiliate, even without a
// referral cookie, and it beats one. Codes are stored upper case; customers
// can type them in any case.
export const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{3,20}$/, "Use 3 to 20 letters or digits");
// Codes one affiliate may have, active or not.
export const couponLimit = 5;
export const affiliateCouponSchema = z.object({
  id: z.string(),
  code: z.string(),
  // The discount when the code was made; a later change to the group's
  // discount applies to new codes.
  discount: couponDiscountSchema,
  active: z.boolean(),
  // Organisations whose attribution came from the code.
  customers: z.number().int(),
  createdAt: z.string(),
  deactivatedAt: z.string().nullable(),
});
export type AffiliateCoupon = z.infer<typeof affiliateCouponSchema>;
export const couponListSchema = z.object({
  coupons: z.array(affiliateCouponSchema),
  // The discount a new code gets; null when the group has codes turned off.
  discount: couponDiscountSchema.nullable(),
  limit: z.number().int(),
  // False while Stripe isn't set up, so codes can't be made yet.
  available: z.boolean(),
});
export type CouponList = z.infer<typeof couponListSchema>;
export const createCouponSchema = z.object({ code: couponCodeSchema });
export type CreateCoupon = z.infer<typeof createCouponSchema>;
export const updateCouponSchema = z.object({ active: z.boolean() });
export type UpdateCoupon = z.infer<typeof updateCouponSchema>;

/** "20% off for 3 months", "20% off every payment", "20% off the first payment". */
export function describeDiscount(discount: CouponDiscount) {
  const off = `${discount.percentOff}% off`;
  if (discount.months === null) return `${off} every payment`;
  if (discount.months === 1) return `${off} the first payment`;
  return `${off} for ${discount.months} months`;
}
