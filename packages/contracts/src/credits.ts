import { z } from "zod";
import { type PlanId, planCurrency, planIdSchema } from "./billing.js";

/**
 * Credit / token wallet & prepaid top-up packs (PRD 169).
 *
 * Each billing plan grants a monthly allowance of credits, and organisations
 * can buy one-off prepaid top-up packs in GBP via Stripe Checkout. All
 * mutations flow through an atomic Postgres ledger (`credit_ledger`) backed by
 * a non-negative balance row (`credit_balances`).
 */

export type CreditPlanAllowance = {
  /** Credits granted each billing month for the plan. */
  monthly: number;
  /** Whether unused monthly credits roll over cleanly across periods. */
  rollover: boolean;
};

export const creditPlanAllowances = {
  free: { monthly: 100, rollover: false },
  pro: { monthly: 2_500, rollover: false },
  team: { monthly: 10_000, rollover: true },
} as const satisfies Record<PlanId, CreditPlanAllowance>;

export const creditTopUpPackIds = [
  "pack_500",
  "pack_2500",
  "pack_10000",
] as const;
export const creditTopUpPackIdSchema = z.enum(creditTopUpPackIds);
export type CreditTopUpPackId = z.infer<typeof creditTopUpPackIdSchema>;

export const creditTopUpPackSchema = z.object({
  id: creditTopUpPackIdSchema,
  name: z.string(),
  credits: z.number().int().positive(),
  /** Price in minor units (GBP pence). */
  pricePence: z.number().int().positive(),
  priceLabel: z.string(),
  currency: z.string(),
  description: z.string(),
  popular: z.boolean().optional(),
});
export type CreditTopUpPack = z.infer<typeof creditTopUpPackSchema>;

export const creditTopUpPacks = {
  pack_500: {
    id: "pack_500",
    name: "500 credits",
    credits: 500,
    pricePence: 1_000,
    priceLabel: "£10",
    currency: planCurrency,
    description: "500 prepaid credits for light bursts.",
  },
  pack_2500: {
    id: "pack_2500",
    name: "2,500 credits",
    credits: 2_500,
    pricePence: 4_000,
    priceLabel: "£40",
    currency: planCurrency,
    description: "2,500 prepaid credits — save 20% per credit.",
    popular: true,
  },
  pack_10000: {
    id: "pack_10000",
    name: "10,000 credits",
    credits: 10_000,
    pricePence: 12_000,
    priceLabel: "£120",
    currency: planCurrency,
    description: "10,000 prepaid credits — save 40% per credit.",
  },
} as const satisfies Record<CreditTopUpPackId, CreditTopUpPack>;

export const creditTopUpPackList: readonly CreditTopUpPack[] =
  creditTopUpPackIds.map((id) => creditTopUpPacks[id]);

export const creditLedgerKinds = [
  "grant",
  "topup",
  "debit",
  "refund",
  "adjustment",
  "expire",
] as const;
export const creditLedgerKindSchema = z.enum(creditLedgerKinds);
export type CreditLedgerKind = z.infer<typeof creditLedgerKindSchema>;

export const creditLedgerKindLabels: Record<CreditLedgerKind, string> = {
  grant: "Plan grant",
  topup: "Top-up",
  debit: "Usage",
  refund: "Refund",
  adjustment: "Adjustment",
  expire: "Expired",
};

export const insufficientCreditsCode = "INSUFFICIENT_CREDITS";
export const defaultLowBalanceThreshold = 20;

export const creditLedgerEntrySchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  kind: creditLedgerKindSchema,
  delta: z.number().int(),
  balanceAfter: z.number().int().nonnegative(),
  reason: z.string(),
  idempotencyKey: z.string().nullable(),
  actorUserId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
});
export type CreditLedgerEntry = z.infer<typeof creditLedgerEntrySchema>;

export const creditSummarySchema = z.object({
  organizationId: z.string(),
  plan: planIdSchema,
  balance: z.number().int().nonnegative(),
  lifetimeGranted: z.number().int().nonnegative(),
  lifetimeSpent: z.number().int().nonnegative(),
  lowBalanceThreshold: z.number().int().nonnegative(),
  lowBalance: z.boolean(),
  monthlyAllowance: z.number().int().nonnegative(),
  rollover: z.boolean(),
  canTopUp: z.boolean(),
  topUpConfigured: z.boolean(),
  packs: z.array(creditTopUpPackSchema),
  recentLedger: z.array(creditLedgerEntrySchema),
  updatedAt: z.string().nullable(),
});
export type CreditSummary = z.infer<typeof creditSummarySchema>;

export const creditLedgerPageSchema = z.object({
  items: z.array(creditLedgerEntrySchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type CreditLedgerPage = z.infer<typeof creditLedgerPageSchema>;

export const creditTopUpCheckoutInputSchema = z.object({
  packId: creditTopUpPackIdSchema,
  returnPath: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site")
    .optional(),
});
export type CreditTopUpCheckoutInput = z.infer<
  typeof creditTopUpCheckoutInputSchema
>;

export const creditTopUpCheckoutResponseSchema = z.object({
  url: z.url(),
});
export type CreditTopUpCheckoutResponse = z.infer<
  typeof creditTopUpCheckoutResponseSchema
>;

export const adminCreditAdjustInputSchema = z.object({
  organizationId: z.string().trim().min(1, "Choose an organisation").max(200),
  delta: z
    .number()
    .int("Enter a whole number of credits")
    .refine((value) => value !== 0, "Adjustment cannot be zero"),
  reason: z
    .string()
    .trim()
    .min(1, "Enter a reason for this adjustment")
    .max(300),
});
export type AdminCreditAdjustInput = z.infer<
  typeof adminCreditAdjustInputSchema
>;

export const adminCreditAdjustResponseSchema = z.object({
  organizationId: z.string(),
  balance: z.number().int().nonnegative(),
  entry: creditLedgerEntrySchema,
});
export type AdminCreditAdjustResponse = z.infer<
  typeof adminCreditAdjustResponseSchema
>;

export const adminCreditWorkspaceSchema = z.object({
  organizationId: z.string(),
  organizationName: z.string(),
  plan: planIdSchema,
  balance: z.number().int().nonnegative(),
  lifetimeGranted: z.number().int().nonnegative(),
  lifetimeSpent: z.number().int().nonnegative(),
  lowBalanceThreshold: z.number().int().nonnegative(),
  lowBalance: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type AdminCreditWorkspace = z.infer<typeof adminCreditWorkspaceSchema>;

export const adminCreditLedgerEntrySchema = creditLedgerEntrySchema.extend({
  organizationName: z.string(),
});
export type AdminCreditLedgerEntry = z.infer<
  typeof adminCreditLedgerEntrySchema
>;

export const adminCreditsOverviewSchema = z.object({
  kpis: z.object({
    circulatingCredits: z.number().int().nonnegative(),
    granted30d: z.number().int().nonnegative(),
    spent30d: z.number().int().nonnegative(),
    lowBalanceWorkspaces: z.number().int().nonnegative(),
  }),
  workspaces: z.array(adminCreditWorkspaceSchema),
  recentLedger: z.array(adminCreditLedgerEntrySchema),
});
export type AdminCreditsOverview = z.infer<typeof adminCreditsOverviewSchema>;

/** Formats a credit quantity with commas and singular/plural unit: "2,500 credits", "1 credit". */
export function formatCredits(amount: number): string {
  const abs = Math.abs(amount);
  const formatted = amount.toLocaleString("en-GB");
  return `${formatted} ${abs === 1 ? "credit" : "credits"}`;
}

/** Monthly credit allowance and rollover rule for a given billing plan. */
export function monthlyAllowanceFor(plan: PlanId): CreditPlanAllowance {
  return creditPlanAllowances[plan];
}

/** Looks up a prepaid top-up pack definition by id. */
export function creditPackById(packId: CreditTopUpPackId): CreditTopUpPack {
  return creditTopUpPacks[packId];
}
