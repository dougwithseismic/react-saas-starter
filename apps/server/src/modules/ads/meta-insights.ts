/*
 * Meta's Insights API (PRD 103, part B): an ad account's spend,
 * impressions, clicks and Meta's own reported purchases, by ad and day.
 * The only code that reads ad spend from Meta; tests pass a fake. The
 * token travels in the Authorization header (createGraphCaller), never
 * the address.
 */
import { currencyDecimals } from "@repo/contracts";
import type { Environment } from "../../config/env.js";
import { createGraphCaller } from "../feeds/meta.js";

export type AdInsightRow = {
  day: string;
  campaignId: string;
  campaignName: string;
  adSetId: string;
  adSetName: string;
  adId: string;
  adName: string;
  /** In the ad account currency's smallest unit. */
  spend: number;
  impressions: number;
  clicks: number;
  /** Meta's reported purchases and their value (smallest unit). */
  purchases: number;
  purchaseValue: number;
};

export type MetaInsights = {
  /** Every ad with delivery on each day from `since` to `until` (UTC dates). */
  daily(range: { since: string; until: string }): Promise<{
    currency: string;
    rows: AdInsightRow[];
  }>;
};

export type MetaAdsConfig = {
  accountId: string | null;
  accessToken: string | null;
  graphVersion: string;
};

export function metaAdsConfig(env: Environment): MetaAdsConfig {
  return {
    accountId: env.META_AD_ACCOUNT_ID ?? null,
    accessToken:
      env.META_ADS_ACCESS_TOKEN ?? env.META_CAPI_ACCESS_TOKEN ?? null,
    graphVersion: env.META_GRAPH_VERSION,
  };
}

/** The variables ad spend still needs, by name, for Analytics → Ads. */
export function missingAdSettings(config: MetaAdsConfig) {
  return [
    config.accountId ? null : "META_AD_ACCOUNT_ID",
    config.accessToken ? null : "META_ADS_ACCESS_TOKEN",
  ].filter((name): name is string => name !== null);
}

// Meta reports a purchase under several action types that overlap: the
// first one present is taken, so none is counted twice.
const purchaseTypes = [
  "omni_purchase",
  "purchase",
  "offsite_conversion.fb_pixel_purchase",
];

const fields = [
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
  "spend",
  "impressions",
  "clicks",
  "actions",
  "action_values",
  "date_start",
].join(",");

// Pages of 500 rows; a runaway cursor stops here.
const pageSize = 500;
const maxPages = 400;

const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";
const number = (value: unknown) => {
  const parsed = Number.parseFloat(text(value));
  return Number.isFinite(parsed) ? parsed : 0;
};

/** A decimal amount Meta sends ("12.34") in the currency's smallest unit. */
export function minorUnits(value: unknown, currency: string) {
  return Math.round(number(value) * 10 ** currencyDecimals(currency));
}

/** The first purchase action type in Meta's list, and its value. */
function purchased(list: unknown) {
  const actions = Array.isArray(list)
    ? (list as { action_type?: unknown; value?: unknown }[])
    : [];
  for (const type of purchaseTypes) {
    const found = actions.find((action) => action?.action_type === type);
    if (found) return number(found.value);
  }
  return 0;
}

/** One Insights row, read defensively; null without an ad and a day. */
export function insightRow(
  raw: Record<string, unknown>,
  currency: string,
): AdInsightRow | null {
  const adId = text(raw.ad_id);
  const day = text(raw.date_start);
  if (!adId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return {
    day,
    campaignId: text(raw.campaign_id),
    campaignName: text(raw.campaign_name).slice(0, 300),
    adSetId: text(raw.adset_id),
    adSetName: text(raw.adset_name).slice(0, 300),
    adId,
    adName: text(raw.ad_name).slice(0, 300),
    spend: minorUnits(raw.spend, currency),
    impressions: Math.round(number(raw.impressions)),
    clicks: Math.round(number(raw.clicks)),
    purchases: Math.round(purchased(raw.actions)),
    purchaseValue: minorUnits(purchased(raw.action_values), currency),
  };
}

/** Insights over the Graph API; null without an ad account and a token. */
export function createMetaInsights(
  config: MetaAdsConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): MetaInsights | null {
  const { accountId, accessToken } = config;
  if (!accountId || !accessToken) return null;
  const call = createGraphCaller(
    { accessToken, graphVersion: config.graphVersion },
    { timeoutMs: 30_000, ...options },
  );
  return {
    async daily({ since, until }) {
      // The account first: it says the token reaches it, and its currency
      // even on days with no spend.
      const account = (await call(
        "GET",
        `act_${accountId}?fields=currency`,
      )) as {
        currency?: unknown;
      } | null;
      const currency = text(account?.currency).toUpperCase() || "USD";
      const rows: AdInsightRow[] = [];
      let after: string | null = null;
      for (let page = 0; page < maxPages; page++) {
        const query = new URLSearchParams({
          level: "ad",
          time_increment: "1",
          time_range: JSON.stringify({ since, until }),
          fields,
          limit: String(pageSize),
        });
        if (after) query.set("after", after);
        const answer = (await call(
          "GET",
          `act_${accountId}/insights?${query}`,
        )) as {
          data?: unknown;
          paging?: { cursors?: { after?: unknown }; next?: unknown };
        } | null;
        for (const raw of Array.isArray(answer?.data) ? answer.data : []) {
          const row = insightRow(raw as Record<string, unknown>, currency);
          if (row) rows.push(row);
        }
        const next = text(answer?.paging?.cursors?.after);
        if (!answer?.paging?.next || !next) break;
        after = next;
      }
      return { currency, rows };
    },
  };
}
