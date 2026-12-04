/*
 * Ad spend and return on ad spend (PRD 103, part B). Meta's Insights API
 * gives spend, impressions and clicks by campaign, ad set, ad and day; the
 * server credits Stripe revenue (paid store orders and invoices, less
 * refunds) to the Meta visit nearest before it, and divides. Meta's own
 * reported purchases sit beside it for comparison, never instead of it.
 * Money is in the smallest unit of the store's currency unless a field
 * says otherwise.
 */
import { z } from "zod";
import { moneyTotalsSchema } from "./newsletter.js";

export const adLimits = {
  /** Days re-fetched on every import: Meta's figures settle late. */
  refetchDays: 28,
  /** How long after a Meta visit a payment is credited to it (Meta's own default click window). */
  attributionDays: 7,
  /** Days of exchange rates kept: the longest window plus the attribution window. */
  rateDays: 120,
  /** Campaigns in a report, most spend first. */
  campaigns: 100,
  /** Ads listed under each campaign, most spend first. */
  ads: 50,
} as const;

/**
 * The `utm_source` values that mean a visit came from Meta's apps or
 * network. `meta` is what product feeds put on catalogue links (part A).
 * A visit with Meta's click id (`fbclid`) counts too, whatever its tags.
 */
export const metaAdSources = [
  "facebook",
  "fb",
  "meta",
  "instagram",
  "ig",
  "messenger",
  "threads",
  "an",
  "audience_network",
] as const;

/** Whether a `utm_source` tag is one of Meta's. */
export function isMetaAdSource(source: unknown) {
  return (
    typeof source === "string" &&
    (metaAdSources as readonly string[]).includes(source.trim().toLowerCase())
  );
}

/**
 * The URL parameters to paste into each Meta ad (Ads Manager, the ad's
 * Tracking section), so its visits name the campaign and ad they came
 * from. Meta fills in the `{{...}}` values itself.
 */
export const metaAdUrlParameters =
  "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}";

const amount = z.number().int();

/** Meta's own count, beside ours: what its pixel and Conversions API reported. */
const metaReportedSchema = z.object({
  purchases: z.number().int(),
  /** Their value, converted to the store's currency. */
  value: amount,
  roas: z.number().nullable(),
});

const resultsSchema = z.object({
  /** Spend in the store's currency, each day at that day's rate. */
  spend: amount,
  impressions: z.number().int(),
  clicks: z.number().int(),
  /** Paid orders and invoices credited, each counted once. */
  sales: z.number().int(),
  /** What those took, less refunds, in the store's currency. */
  revenue: amount,
  /** What refunds and lost chargebacks took back from them. */
  refunded: amount,
  /** Revenue over spend; null without spend. */
  roas: z.number().nullable(),
  meta: metaReportedSchema,
});
export type AdResults = z.infer<typeof resultsSchema>;

export const adRowSchema = resultsSchema.extend({
  /** Meta's ad id; null for the revenue matched to no ad. */
  id: z.string().nullable(),
  name: z.string(),
  adSetName: z.string().nullable(),
});
export type AdRow = z.infer<typeof adRowSchema>;

export const adCampaignRowSchema = resultsSchema.extend({
  /** Meta's campaign id; null for Meta visits matched to no campaign. */
  id: z.string().nullable(),
  name: z.string(),
  ads: z.array(adRowSchema),
});
export type AdCampaignRow = z.infer<typeof adCampaignRowSchema>;

export const adReturnsReportSchema = z.object({
  /** The window it covers: 7, 30 or 90 UTC days, today included. */
  days: z.number().int(),
  /** The store's currency: every amount without its own is in it. */
  currency: z.string(),
  setup: z.object({
    /** A token and an ad account are set: the daily import runs. */
    connected: z.boolean(),
    /** The environment variables still unset, by name (never values). */
    missing: z.array(z.string()),
    accountId: z.string().nullable(),
    /** The ad account's currency, once an import has read it. */
    accountCurrency: z.string().nullable(),
    importedAt: z.string().nullable(),
    /** Why the latest import failed, while it's the latest. */
    error: z.string().nullable(),
  }),
  totals: resultsSchema.extend({
    /** Spend as Meta billed it, in the ad account's currency. */
    accountSpend: moneyTotalsSchema,
  }),
  campaigns: z.array(adCampaignRowSchema),
  /** Spend and revenue each day of the window, oldest first. */
  daily: z.array(z.object({ day: z.string(), spend: amount, revenue: amount })),
  /**
   * Spend or credited revenue in a currency with no exchange rate for its
   * day: shown apart, and left out of spend, revenue and return on ad
   * spend.
   */
  unconverted: z.array(
    z.object({
      kind: z.enum(["spend", "revenue"]),
      currency: z.string(),
      amount,
    }),
  ),
});
export type AdReturnsReport = z.infer<typeof adReturnsReportSchema>;

/** `days` is read with `analyticsWindowSchema`: anything else reads as 30. */
export const adReturnsQuerySchema = z.object({
  days: z.string().optional(),
});

/** What "Import now" says. */
export const adImportResultSchema = z.object({
  /** Rows of spend (an ad on a day) now held for the window re-fetched. */
  rows: z.number().int(),
  importedAt: z.string(),
});
export type AdImportResult = z.infer<typeof adImportResultSchema>;
