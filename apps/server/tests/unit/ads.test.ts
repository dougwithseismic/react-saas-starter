import assert from "node:assert/strict";
import test from "node:test";
import { eventProperties, isMetaAdSource } from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import {
  createMetaInsights,
  insightRow,
  metaAdsConfig,
  minorUnits,
  missingAdSettings,
} from "../../src/modules/ads/meta-insights.js";
import {
  converter,
  createFrankfurter,
  type DailyRate,
} from "../../src/modules/ads/rates.js";
import {
  type AdCatalogue,
  addDays,
  clickedBefore,
  type SpendRow,
  tagResolver,
  tallyReturns,
} from "../../src/modules/ads/report.js";
import { MetaGraphError } from "../../src/modules/feeds/meta.js";

/*
 * Ad spend and return on ad spend (PRD 103, part B): reading Meta's
 * Insights, converting currencies, crediting sales to campaigns and ads,
 * and adding it all up. Nothing here reaches Meta or the rates service.
 */

const base = {
  DATABASE_URL: "postgresql://starter:starter@127.0.0.1:5499/unused",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
};

test("the ad account id may be written with act_, and the token falls back to the CAPI one", () => {
  const env = readEnvironment({
    ...base,
    META_AD_ACCOUNT_ID: "act_1234567890",
    META_CAPI_ACCESS_TOKEN: "capi-token-with-twenty-plus-characters",
  });
  const config = metaAdsConfig(env);
  assert.equal(config.accountId, "1234567890");
  assert.equal(config.accessToken, "capi-token-with-twenty-plus-characters");
  assert.deepEqual(missingAdSettings(config), []);
  const own = metaAdsConfig(
    readEnvironment({
      ...base,
      META_AD_ACCOUNT_ID: "1234567890",
      META_ADS_ACCESS_TOKEN: "ads-token-with-twenty-plus-characters",
      META_CAPI_ACCESS_TOKEN: "capi-token-with-twenty-plus-characters",
    }),
  );
  assert.equal(own.accessToken, "ads-token-with-twenty-plus-characters");
  assert.deepEqual(missingAdSettings(metaAdsConfig(readEnvironment(base))), [
    "META_AD_ACCOUNT_ID",
    "META_ADS_ACCESS_TOKEN",
  ]);
  assert.throws(() =>
    readEnvironment({ ...base, META_AD_ACCOUNT_ID: "act_12ab" }),
  );
});

test("Meta's sources and a Meta click are told apart; page views keep the click id's name", () => {
  for (const source of ["facebook", "FB", " instagram ", "meta", "ig"])
    assert.equal(isMetaAdSource(source), true, source);
  for (const source of ["google", "newsletter", "", null, 3])
    assert.equal(isMetaAdSource(source), false, String(source));
  assert.deepEqual(
    eventProperties("page_viewed", {
      utm_source: "facebook",
      click_id: "fbclid",
      fbclid: "IwAR-not-kept",
    }),
    { utm_source: "facebook", click_id: "fbclid" },
  );
});

test("an Insights row is read in the account currency's smallest unit, purchases counted once", () => {
  assert.equal(minorUnits("12.345", "USD"), 1235);
  assert.equal(minorUnits("1500", "JPY"), 1500);
  assert.equal(minorUnits(undefined, "USD"), 0);
  const row = insightRow(
    {
      date_start: "2026-11-30",
      campaign_id: "c1",
      campaign_name: "Winter",
      adset_id: "s1",
      adset_name: "Lookalikes",
      ad_id: "a1",
      ad_name: "Red scarf",
      spend: "40.50",
      impressions: "12000",
      clicks: "310",
      // omni_purchase and purchase are the same sales: the first is taken.
      actions: [
        { action_type: "link_click", value: "310" },
        { action_type: "purchase", value: "4" },
        { action_type: "omni_purchase", value: "5" },
      ],
      action_values: [
        { action_type: "purchase", value: "80" },
        { action_type: "omni_purchase", value: "100.25" },
      ],
    },
    "USD",
  );
  assert.deepEqual(row, {
    day: "2026-11-30",
    campaignId: "c1",
    campaignName: "Winter",
    adSetId: "s1",
    adSetName: "Lookalikes",
    adId: "a1",
    adName: "Red scarf",
    spend: 4050,
    impressions: 12000,
    clicks: 310,
    purchases: 5,
    purchaseValue: 10025,
  });
  const pixel = insightRow(
    {
      date_start: "2026-11-30",
      ad_id: "a2",
      spend: "1000",
      actions: [
        { action_type: "offsite_conversion.fb_pixel_purchase", value: "2" },
      ],
      action_values: [
        { action_type: "offsite_conversion.fb_pixel_purchase", value: "3000" },
      ],
    },
    "JPY",
  );
  assert.equal(pixel?.spend, 1000);
  assert.equal(pixel?.purchases, 2);
  assert.equal(pixel?.purchaseValue, 3000);
  assert.equal(insightRow({ date_start: "2026-11-30" }, "USD"), null);
  assert.equal(insightRow({ ad_id: "a1", date_start: "30/11" }, "USD"), null);
});

test("Insights are read page by page, with the token in a header and never the address", async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const pages = [
    {
      data: [
        { date_start: "2026-11-30", ad_id: "a1", spend: "10" },
        { date_start: "2026-11-30", spend: "3" },
      ],
      paging: { cursors: { after: "cursor-1" }, next: "https://next" },
    },
    {
      data: [{ date_start: "2026-12-01", ad_id: "a1", spend: "2.5" }],
      paging: { cursors: { after: "cursor-2" } },
    },
  ];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    const answer = url.includes("/insights?")
      ? pages.shift()
      : { currency: "eur", id: "act_123456" };
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  const token = "secret-token-with-twenty-plus-characters";
  const insights = createMetaInsights(
    { accountId: "123456", accessToken: token, graphVersion: "v21.0" },
    { fetch: fake },
  );
  assert.ok(insights);
  const read = await insights.daily({
    since: "2026-11-04",
    until: "2026-12-01",
  });
  assert.equal(read.currency, "EUR");
  assert.deepEqual(
    read.rows.map((row) => [row.day, row.spend]),
    [
      ["2026-11-30", 1000],
      ["2026-12-01", 250],
    ],
  );
  assert.equal(calls.length, 3);
  assert.match(
    calls[0]?.url ?? "",
    /^https:\/\/graph\.facebook\.com\/v21\.0\/act_123456\?fields=currency$/,
  );
  const first = new URL(calls[1]?.url ?? "");
  assert.equal(first.pathname, "/v21.0/act_123456/insights");
  assert.equal(first.searchParams.get("level"), "ad");
  assert.equal(first.searchParams.get("time_increment"), "1");
  assert.deepEqual(JSON.parse(first.searchParams.get("time_range") ?? ""), {
    since: "2026-11-04",
    until: "2026-12-01",
  });
  assert.equal(first.searchParams.get("after"), null);
  assert.equal(
    new URL(calls[2]?.url ?? "").searchParams.get("after"),
    "cursor-1",
  );
  for (const call of calls) {
    assert.ok(!call.url.includes(token));
    assert.deepEqual(call.init?.headers, { authorization: `Bearer ${token}` });
  }

  const refused = createMetaInsights(
    { accountId: "123456", accessToken: token, graphVersion: "v21.0" },
    {
      fetch: async () =>
        new Response(
          JSON.stringify({ error: { message: "Invalid token", code: 190 } }),
          { status: 400 },
        ),
    },
  );
  await assert.rejects(
    refused?.daily({ since: "2026-11-04", until: "2026-12-01" }) ??
      Promise.resolve(),
    (error) => error instanceof MetaGraphError && error.kind === "auth",
  );
  assert.equal(
    createMetaInsights({
      accountId: null,
      accessToken: token,
      graphVersion: "v21.0",
    }),
    null,
  );
});

test("exchange rates come from the ECB's daily fixings, euros included", async () => {
  const asked: string[] = [];
  const source = createFrankfurter({
    url: "https://rates.test/v1",
    fetch: async (input) => {
      asked.push(String(input));
      return new Response(
        JSON.stringify({
          base: "EUR",
          rates: {
            "2026-11-27": { USD: 1.05, GBP: 0.85, XX: 2, JPY: "160" },
            nonsense: { USD: 1 },
          },
        }),
        { status: 200 },
      );
    },
  });
  assert.deepEqual(
    await source.daily({ since: "2026-11-27", until: "2026-11-30" }),
    [
      { day: "2026-11-27", currency: "EUR", perEuro: 1 },
      { day: "2026-11-27", currency: "USD", perEuro: 1.05 },
      { day: "2026-11-27", currency: "GBP", perEuro: 0.85 },
    ],
  );
  assert.deepEqual(asked, ["https://rates.test/v1/2026-11-27..2026-11-30"]);
  const down = createFrankfurter({
    fetch: async () => new Response("", { status: 503 }),
  });
  await assert.rejects(
    down.daily({ since: "2026-11-27", until: "2026-11-30" }),
  );
});

test("amounts convert at the day's rate, or the latest before it, in each currency's units", () => {
  const rates: DailyRate[] = [
    { day: "2026-11-30", currency: "USD", perEuro: 1.1 },
    { day: "2026-11-27", currency: "USD", perEuro: 1.0 },
    { day: "2026-11-27", currency: "GBP", perEuro: 0.8 },
    { day: "2026-11-27", currency: "JPY", perEuro: 160 },
  ];
  const convert = converter(rates);
  assert.equal(convert(1234, "gbp", "GBP", "2026-11-01"), 1234);
  // $10 on Friday the 27th is €10, so £8.
  assert.equal(convert(1000, "USD", "GBP", "2026-11-27"), 800);
  // Saturday has no fixing: Friday's.
  assert.equal(convert(1000, "USD", "GBP", "2026-11-28"), 800);
  // Monday's own fixing.
  assert.equal(convert(1100, "USD", "GBP", "2026-11-30"), 800);
  // ¥1600 is €10, £8: the yen has no minor unit.
  assert.equal(convert(1600, "JPY", "GBP", "2026-11-27"), 800);
  assert.equal(convert(800, "GBP", "JPY", "2026-11-27"), 1600);
  assert.equal(convert(1000, "EUR", "GBP", "2026-11-27"), 800);
  // Before any fixing, or a currency with none: no answer.
  assert.equal(convert(1000, "USD", "GBP", "2026-11-26"), null);
  assert.equal(convert(1000, "CHF", "GBP", "2026-11-27"), null);
});

test("Meta's click cookie counts only when it was set within the window before paying", () => {
  const paid = new Date("2026-12-01T12:00:00Z");
  const fbc = (at: string) => `fb.1.${Date.parse(at)}.IwAR123`;
  assert.equal(clickedBefore(fbc("2026-11-28T09:00:00Z"), paid), true);
  assert.equal(clickedBefore(fbc("2026-11-24T12:00:00Z"), paid), true);
  assert.equal(clickedBefore(fbc("2026-11-24T11:59:59Z"), paid), false);
  assert.equal(clickedBefore(fbc("2026-12-01T12:00:01Z"), paid), false);
  assert.equal(clickedBefore("fb.1.notanumber.x", paid), false);
  assert.equal(clickedBefore(null, paid), false);
});

const catalogue: AdCatalogue = [
  {
    adId: "a1",
    adName: "Red scarf",
    adSetName: "Lookalikes",
    campaignId: "c1",
    campaignName: "Winter",
    day: "2026-11-30",
  },
  {
    adId: "a2",
    adName: "Blue hat",
    adSetName: "Retargeting",
    campaignId: "c1",
    campaignName: "Winter",
    day: "2026-11-29",
  },
  {
    adId: "a3",
    adName: "Red scarf",
    adSetName: "Broad",
    campaignId: "c2",
    campaignName: "Summer",
    day: "2026-06-01",
  },
  {
    adId: "a4",
    adName: "Sandals",
    adSetName: "Broad",
    campaignId: "c3",
    campaignName: "winter",
    day: "2026-05-01",
  },
];

test("a visit's tags name its campaign and ad by id or by name, the latest of a reused name", () => {
  const resolve = tagResolver(catalogue);
  assert.deepEqual(resolve("c1", "a2"), { campaignId: "c1", adId: "a2" });
  assert.deepEqual(resolve(" WINTER ", "blue hat"), {
    campaignId: "c1",
    adId: "a2",
  });
  // "Red scarf" was last used in Winter.
  assert.deepEqual(resolve(null, "Red Scarf"), {
    campaignId: "c1",
    adId: "a1",
  });
  // The ad's own campaign when only the ad is named.
  assert.deepEqual(resolve(null, "a3"), { campaignId: "c2", adId: "a3" });
  // An ad from another campaign than the one named isn't credited.
  assert.deepEqual(resolve("c2", "a2"), { campaignId: "c2", adId: null });
  assert.deepEqual(resolve("launch", "unknown"), {
    campaignId: null,
    adId: null,
  });
  assert.deepEqual(resolve("  ", null), { campaignId: null, adId: null });
});

test("returns are spend and Stripe revenue net of refunds, in the store's currency, by campaign and ad", () => {
  const spend = (
    day: string,
    campaignId: string,
    adId: string,
    amount: number,
    extra: Partial<SpendRow> = {},
  ): SpendRow => ({
    day,
    campaignId,
    adId,
    currency: "USD",
    spend: amount,
    impressions: 1000,
    clicks: 10,
    purchases: 1,
    purchaseValue: amount * 4,
    ...extra,
  });
  const convert = converter([
    { day: "2026-11-01", currency: "USD", perEuro: 1.25 },
    { day: "2026-11-01", currency: "GBP", perEuro: 1 },
  ]);
  const tally = tallyReturns({
    days: 7,
    today: "2026-12-01",
    currency: "GBP",
    spend: [
      spend("2026-11-30", "c1", "a1", 5000),
      spend("2026-12-01", "c1", "a2", 2500),
      spend("2026-11-30", "c2", "a3", 1250),
      // A currency with no rate: shown apart, not in the totals.
      spend("2026-11-30", "c2", "a3", 9000, { currency: "SEK" }),
    ],
    sales: [
      {
        day: "2026-11-30",
        currency: "GBP",
        paid: 10000,
        refunded: 2500,
        campaign: "c1",
        content: "a1",
      },
      {
        day: "2026-12-01",
        currency: "USD",
        paid: 5000,
        refunded: 0,
        campaign: "Winter",
        content: null,
      },
      {
        day: "2026-12-01",
        currency: "GBP",
        paid: 3000,
        refunded: 9999,
        campaign: "someone else's",
        content: null,
      },
      {
        day: "2026-12-01",
        currency: "NOK",
        paid: 7000,
        refunded: 0,
        campaign: "c1",
        content: "a1",
      },
    ],
    catalogue,
    convert,
  });
  // Spend: $50 + $25 + $12.50 = $87.50 is £70.
  assert.equal(tally.totals.spend, 7000);
  // Revenue: £75 net + $50 (£40) + nothing back from a full refund.
  assert.equal(tally.totals.revenue, 11500);
  assert.equal(tally.totals.refunded, 2500 + 3000);
  assert.equal(tally.totals.sales, 3);
  assert.equal(tally.totals.roas, 1.64);
  assert.deepEqual(tally.totals.accountSpend, [
    { currency: "SEK", amount: 9000 },
    { currency: "USD", amount: 8750 },
  ]);
  // Meta's own count: four times the spend it saw converted.
  assert.equal(tally.totals.meta.value, 28000);
  assert.equal(tally.totals.meta.roas, 4);
  assert.equal(tally.totals.meta.purchases, 4);
  assert.deepEqual(tally.unconverted, [
    { currency: "SEK", amount: 9000, kind: "spend" },
    { currency: "NOK", amount: 7000, kind: "revenue" },
  ]);

  assert.deepEqual(
    tally.campaigns.map((row) => [row.id, row.name, row.spend, row.revenue]),
    [
      ["c1", "Winter", 6000, 11500],
      ["c2", "Summer", 1000, 0],
      [null, "Not matched to a campaign", 0, 0],
    ],
  );
  const winter = tally.campaigns[0];
  assert.equal(winter?.roas, 1.92);
  assert.deepEqual(
    winter?.ads.map((ad) => [ad.id, ad.name, ad.adSetName, ad.revenue]),
    [
      ["a1", "Red scarf", "Lookalikes", 7500],
      ["a2", "Blue hat", "Retargeting", 0],
      [null, "Not matched to an ad", null, 4000],
    ],
  );
  assert.equal(tally.campaigns[1]?.roas, 0);
  assert.equal(tally.campaigns[2]?.roas, null);
  assert.equal(tally.campaigns[2]?.sales, 1);

  assert.equal(tally.daily.length, 7);
  assert.equal(tally.daily[0]?.day, addDays("2026-12-01", -6));
  assert.deepEqual(tally.daily.at(-2), {
    day: "2026-11-30",
    spend: 5000,
    revenue: 7500,
  });
  assert.deepEqual(tally.daily.at(-1), {
    day: "2026-12-01",
    spend: 2000,
    revenue: 4000,
  });
});
