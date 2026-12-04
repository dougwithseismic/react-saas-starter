/*
 * Return on ad spend from Stripe revenue (PRD 103, part B). Spend comes
 * from the imported Insights rows. Revenue is what Stripe took for paid
 * store orders and invoices, less refunds and lost chargebacks, each
 * credited to the Meta visit nearest before it within the attribution
 * window (the buyer's visitor id or account), or, for an order with no
 * such visit, to Meta's click cookie (`fbc`) when it was set in that
 * window. A visit's campaign and content tags name the campaign and ad by
 * id (Meta's {{campaign.id}} and {{ad.id}}) or by name. Everything is
 * converted to the store's currency at each day's rate. Nothing here
 * reads Stripe or Meta.
 */
import {
  type AdCampaignRow,
  type AdResults,
  type AdReturnsReport,
  type AdRow,
  adLimits,
  type MoneyTotals,
} from "@repo/contracts";
import type { Convert } from "./rates.js";

const dayMs = 24 * 60 * 60 * 1000;

/** A UTC date, as Postgres and Meta write them. */
export const utcDay = (at: Date) => at.toISOString().slice(0, 10);
export const addDays = (day: string, days: number) =>
  utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs));

export type SpendRow = {
  day: string;
  campaignId: string;
  adId: string;
  currency: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
};

/** Every ad imported, with the names it had on its latest day. */
export type AdCatalogue = {
  adId: string;
  adName: string;
  adSetName: string;
  campaignId: string;
  campaignName: string;
  day: string;
}[];

/** A paid order or invoice credited to Meta, with the visit's tags. */
export type CreditedSale = {
  day: string;
  currency: string;
  /** What Stripe took, and what has come back (smallest unit). */
  paid: number;
  refunded: number;
  campaign: string | null;
  content: string | null;
};

/**
 * Whether Meta's click cookie (`fb.<n>.<created ms>.<fbclid>`) was set
 * within the attribution window before a payment.
 */
export function clickedBefore(fbc: string | null, paidAt: Date) {
  const created = Number(fbc?.split(".")[2]);
  if (!Number.isFinite(created)) return false;
  const paid = paidAt.getTime();
  return created <= paid && created >= paid - adLimits.attributionDays * dayMs;
}

/** Finds the campaign and ad a visit's tags name, by id or by name. */
export function tagResolver(catalogue: AdCatalogue) {
  const ads = new Map<string, AdCatalogue[number]>();
  const adNames = new Map<string, AdCatalogue[number]>();
  const campaigns = new Map<string, { id: string; day: string }>();
  const campaignNames = new Map<string, { id: string; day: string }>();
  // Latest first, so a reused name means its most recent campaign or ad.
  for (const ad of [...catalogue].sort((a, b) => b.day.localeCompare(a.day))) {
    ads.set(ad.adId, ad);
    if (!adNames.has(ad.adName.toLowerCase()))
      adNames.set(ad.adName.toLowerCase(), ad);
    const campaign = { id: ad.campaignId, day: ad.day };
    if (!campaigns.has(ad.campaignId)) campaigns.set(ad.campaignId, campaign);
    const name = ad.campaignName.toLowerCase();
    if (!campaignNames.has(name)) campaignNames.set(name, campaign);
  }
  const clean = (tag: string | null) => tag?.trim() || null;
  return function resolve(
    campaignTag: string | null,
    contentTag: string | null,
  ) {
    const campaignText = clean(campaignTag);
    const contentText = clean(contentTag);
    let ad = contentText
      ? (ads.get(contentText) ?? adNames.get(contentText.toLowerCase()))
      : undefined;
    const campaignId =
      (campaignText
        ? (
            campaigns.get(campaignText) ??
            campaignNames.get(campaignText.toLowerCase())
          )?.id
        : undefined) ?? ad?.campaignId;
    // An ad from another campaign than the one named isn't this one's.
    if (ad && ad.campaignId !== campaignId) ad = undefined;
    return { campaignId: campaignId ?? null, adId: ad?.adId ?? null };
  };
}

type Builder = {
  spend: number;
  impressions: number;
  clicks: number;
  sales: number;
  revenue: number;
  refunded: number;
  purchases: number;
  metaValue: number;
};
const builder = (): Builder => ({
  spend: 0,
  impressions: 0,
  clicks: 0,
  sales: 0,
  revenue: 0,
  refunded: 0,
  purchases: 0,
  metaValue: 0,
});
const ratio = (value: number, spend: number) =>
  spend > 0 ? Math.round((value / spend) * 100) / 100 : null;
const results = (from: Builder): AdResults => ({
  spend: from.spend,
  impressions: from.impressions,
  clicks: from.clicks,
  sales: from.sales,
  revenue: from.revenue,
  refunded: from.refunded,
  roas: ratio(from.revenue, from.spend),
  meta: {
    purchases: from.purchases,
    value: from.metaValue,
    roas: ratio(from.metaValue, from.spend),
  },
});

function addTo(totals: Map<string, number>, currency: string, amount: number) {
  totals.set(currency, (totals.get(currency) ?? 0) + amount);
}
const moneyTotals = (totals: Map<string, number>): MoneyTotals =>
  [...totals]
    .filter(([, amount]) => amount !== 0)
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount);

/** Spend, revenue and their ratio per campaign and ad, in the store's currency. */
export function tallyReturns(input: {
  days: number;
  today: string;
  currency: string;
  spend: SpendRow[];
  sales: CreditedSale[];
  catalogue: AdCatalogue;
  convert: Convert;
}): Pick<AdReturnsReport, "totals" | "campaigns" | "daily" | "unconverted"> {
  const { currency, convert } = input;
  const startDay = addDays(input.today, -(input.days - 1));
  const names = new Map(input.catalogue.map((ad) => [ad.adId, ad]));
  const campaignNames = new Map<string, { name: string; day: string }>();
  for (const ad of input.catalogue) {
    const seen = campaignNames.get(ad.campaignId);
    if (!seen || ad.day > seen.day)
      campaignNames.set(ad.campaignId, { name: ad.campaignName, day: ad.day });
  }
  const total = builder();
  const campaigns = new Map<
    string | null,
    { totals: Builder; ads: Map<string | null, Builder> }
  >();
  const into = (campaignId: string | null, adId: string | null) => {
    let campaign = campaigns.get(campaignId);
    if (!campaign) {
      campaign = { totals: builder(), ads: new Map() };
      campaigns.set(campaignId, campaign);
    }
    let ad = campaign.ads.get(adId);
    if (!ad) {
      ad = builder();
      campaign.ads.set(adId, ad);
    }
    return [total, campaign.totals, ad];
  };
  const daily = new Map<string, { spend: number; revenue: number }>();
  for (let day = startDay; day <= input.today; day = addDays(day, 1))
    daily.set(day, { spend: 0, revenue: 0 });
  const accountSpend = new Map<string, number>();
  const unconvertedSpend = new Map<string, number>();
  const unconvertedRevenue = new Map<string, number>();

  for (const row of input.spend) {
    addTo(accountSpend, row.currency, row.spend);
    const spend = convert(row.spend, row.currency, currency, row.day);
    const value = convert(row.purchaseValue, row.currency, currency, row.day);
    if (spend === null) addTo(unconvertedSpend, row.currency, row.spend);
    for (const each of into(row.campaignId, row.adId)) {
      each.spend += spend ?? 0;
      each.impressions += row.impressions;
      each.clicks += row.clicks;
      each.purchases += row.purchases;
      each.metaValue += value ?? 0;
    }
    const day = daily.get(row.day);
    if (day) day.spend += spend ?? 0;
  }

  const resolve = tagResolver(input.catalogue);
  for (const sale of input.sales) {
    const refunded = Math.min(Math.max(sale.refunded, 0), sale.paid);
    const net = convert(
      sale.paid - refunded,
      sale.currency,
      currency,
      sale.day,
    );
    const back = convert(refunded, sale.currency, currency, sale.day);
    if (net === null || back === null) {
      addTo(unconvertedRevenue, sale.currency, sale.paid - refunded);
      continue;
    }
    const { campaignId, adId } = resolve(sale.campaign, sale.content);
    for (const each of into(campaignId, adId)) {
      each.sales += 1;
      each.revenue += net;
      each.refunded += back;
    }
    const day = daily.get(sale.day);
    if (day) day.revenue += net;
  }

  const rows: AdCampaignRow[] = [...campaigns].map(([id, campaign]) => {
    const ads: AdRow[] = [...campaign.ads].map(([adId, ad]) => {
      const known = adId ? names.get(adId) : undefined;
      return {
        id: adId,
        name: known?.adName || (adId ? `Ad ${adId}` : "Not matched to an ad"),
        adSetName: known?.adSetName || null,
        ...results(ad),
      };
    });
    ads.sort(
      (a, b) =>
        Number(a.id === null) - Number(b.id === null) ||
        b.spend - a.spend ||
        b.revenue - a.revenue,
    );
    return {
      id,
      name: id
        ? campaignNames.get(id)?.name || `Campaign ${id}`
        : "Not matched to a campaign",
      ...results(campaign.totals),
      ads: ads.slice(0, adLimits.ads),
    };
  });
  rows.sort(
    (a, b) =>
      Number(a.id === null) - Number(b.id === null) ||
      b.spend - a.spend ||
      b.revenue - a.revenue,
  );
  return {
    totals: { ...results(total), accountSpend: moneyTotals(accountSpend) },
    campaigns: rows.slice(0, adLimits.campaigns),
    daily: [...daily].map(([day, values]) => ({ day, ...values })),
    unconverted: [
      ...moneyTotals(unconvertedSpend).map((each) => ({
        ...each,
        kind: "spend" as const,
      })),
      ...moneyTotals(unconvertedRevenue).map((each) => ({
        ...each,
        kind: "revenue" as const,
      })),
    ],
  };
}
