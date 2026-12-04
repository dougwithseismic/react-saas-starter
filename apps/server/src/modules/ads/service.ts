/*
 * Ad spend and return on ad spend (PRD 103, part B). A daily import reads
 * the last 28 days of Meta's Insights (figures settle late) and replaces
 * those days; exchange rates are kept beside it when anything isn't in
 * the store's currency. Meta visits are kept from the event store as
 * they're recorded, so the report can credit Stripe revenue to them.
 */
import {
  type AdImportResult,
  type AdReturnsReport,
  adLimits,
  analyticsLimits,
  defaultStoreCurrency,
  isMetaAdSource,
} from "@repo/contracts";
import { and, type Database, eq, gte, lt, lte, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { StoredEvent } from "../analytics/store.js";
import { MetaGraphError } from "../feeds/meta.js";
import {
  type MetaAdsConfig,
  type MetaInsights,
  missingAdSettings,
} from "./meta-insights.js";
import { converter, type RateSource } from "./rates.js";
import {
  type AdCatalogue,
  addDays,
  type CreditedSale,
  clickedBefore,
  tallyReturns,
  utcDay,
} from "./report.js";

const { adSpend, adAccounts, adVisits, exchangeRates } = schema;
const platform = "meta";
const jobName = "ads:import";
const dayMs = 24 * 60 * 60 * 1000;

/** No ad account or token: nothing to import. */
export class AdsNotConnected extends Error {
  constructor() {
    super("Set META_AD_ACCOUNT_ID and a token with ads_read first");
    this.name = "AdsNotConnected";
  }
}

/** What an import's failure says on Analytics → Ads and to "Import now". */
export function failureMessage(error: unknown) {
  if (error instanceof MetaGraphError) {
    if (error.kind === "auth")
      return `Meta refused the token or the ad account: ${error.message}`;
    if (error.kind === "transient")
      return `Meta was busy or unreachable; the next import tries again (${error.message})`;
    return `Meta refused the request: ${error.message}`;
  }
  return "The import failed; the next one tries again";
}

export function createAds(
  db: Database,
  deps: {
    config: MetaAdsConfig;
    insights: MetaInsights | null;
    rates: RateSource | null;
    logger?: Pick<Logger, "warn" | "info">;
    /** The UTC hour from which the day's import may run. */
    hour?: number;
  },
) {
  const { config, insights, rates, logger } = deps;
  const hour = deps.hour ?? 4;
  const accountId = config.accountId;

  async function storeCurrency() {
    const [row] = await db
      .select({ currency: schema.storeSettings.currency })
      .from(schema.storeSettings)
      .limit(1);
    return (row?.currency ?? defaultStoreCurrency).toUpperCase();
  }

  /** Registered with Analytics' event store: Meta visits, kept. */
  async function recordVisit(event: StoredEvent) {
    if (event.name !== "page_viewed" || !event.visitorId) return;
    const { utm_source, utm_campaign, utm_content, click_id } =
      event.properties;
    if (!isMetaAdSource(utm_source) && click_id !== "fbclid") return;
    // A tag holding an email address is personal data: dropped, as
    // Analytics' first touch drops it.
    const tag = (value: unknown) =>
      typeof value === "string" && value.trim() && !value.includes("@")
        ? value.trim().slice(0, 200)
        : null;
    try {
      await db.insert(adVisits).values({
        id: crypto.randomUUID(),
        platform,
        visitorId: event.visitorId,
        userId: event.userId,
        campaign: tag(utm_campaign),
        content: tag(utm_content),
        at: event.occurredAt,
      });
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "An ad visit wasn't kept",
      );
    }
  }

  /**
   * Keeps the rates up to date when some spend or revenue isn't in the
   * store's currency. Never fails the import: without a rate, an amount is
   * shown apart.
   */
  async function refreshRates(today: string, accountCurrency: string) {
    if (!rates) return;
    try {
      const store = await storeCurrency();
      const since = addDays(today, -adLimits.rateDays);
      const used = await db.execute<{ currency: string }>(sql`
        select distinct upper(currency) as currency from store_orders
          where paid_at >= ${since}::date
        union
        select distinct upper(currency) from paid_invoices
          where paid_at >= ${since}::date`);
      const currencies = new Set([
        accountCurrency,
        ...used.rows.map((row) => row.currency),
      ]);
      if ([...currencies].every((currency) => currency === store)) return;
      const [latest] = await db
        .select({ day: sql<string | null>`max(${exchangeRates.day})::text` })
        .from(exchangeRates);
      const from =
        latest?.day && latest.day >= since ? addDays(latest.day, 1) : since;
      if (from > today) return;
      const fetched = await rates.daily({ since: from, until: today });
      for (let index = 0; index < fetched.length; index += 1000)
        await db
          .insert(exchangeRates)
          .values(fetched.slice(index, index + 1000))
          .onConflictDoNothing();
      await db
        .delete(exchangeRates)
        .where(lt(exchangeRates.day, addDays(since, -30)));
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Fetching exchange rates failed; amounts in other currencies are shown apart",
      );
    }
  }

  /** Reads the last 28 days from Meta and replaces them. */
  async function importSpend(now = new Date()): Promise<AdImportResult> {
    if (!insights || !accountId) throw new AdsNotConnected();
    const until = utcDay(now);
    const since = addDays(until, -(adLimits.refetchDays - 1));
    let read: Awaited<ReturnType<MetaInsights["daily"]>>;
    try {
      read = await insights.daily({ since, until });
    } catch (error) {
      const message = failureMessage(error);
      await db
        .insert(adAccounts)
        .values({ platform, accountId, error: message, errorAt: now })
        .onConflictDoUpdate({
          target: [adAccounts.platform, adAccounts.accountId],
          set: { error: message, errorAt: now },
        });
      throw error;
    }
    await refreshRates(until, read.currency);
    await db.transaction(async (tx) => {
      // One import at a time across replicas: "Import now" and the
      // schedule may meet.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${jobName}))`);
      await tx
        .delete(adSpend)
        .where(
          and(
            eq(adSpend.platform, platform),
            eq(adSpend.accountId, accountId),
            gte(adSpend.day, since),
            lte(adSpend.day, until),
          ),
        );
      for (let index = 0; index < read.rows.length; index += 500)
        await tx
          .insert(adSpend)
          .values(
            read.rows.slice(index, index + 500).map((row) => ({
              ...row,
              platform,
              accountId,
              currency: read.currency,
              importedAt: now,
            })),
          )
          .onConflictDoNothing();
      await tx
        .insert(adAccounts)
        .values({
          platform,
          accountId,
          currency: read.currency,
          importedAt: now,
        })
        .onConflictDoUpdate({
          target: [adAccounts.platform, adAccounts.accountId],
          set: {
            currency: read.currency,
            importedAt: now,
            error: null,
            errorAt: null,
          },
        });
    });
    return { rows: read.rows.length, importedAt: now.toISOString() };
  }

  /** Claims today's import, or says another run already has it. */
  async function claim(now: Date, due: Date) {
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: jobName, lastRunAt: now })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: now },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return rows.length > 0;
  }

  /** Visits and spend past Analytics' retention go with the day's import. */
  async function prune(now: Date) {
    const cutoff = new Date(
      now.getTime() - analyticsLimits.retentionDays * dayMs,
    );
    await db.delete(adVisits).where(lt(adVisits.at, cutoff));
    await db.delete(adSpend).where(lt(adSpend.day, utcDay(cutoff)));
  }

  /** Checked hourly: the day's import once, on one replica, from 04:00 UTC. */
  async function tick(now = new Date()) {
    if (!insights || !accountId) return "off" as const;
    const due = new Date(now);
    due.setUTCHours(hour, 0, 0, 0);
    if (now < due || !(await claim(now, due))) return "not-due" as const;
    await prune(now);
    try {
      const done = await importSpend(now);
      logger?.info({ rows: done.rows }, "Ad spend imported from Meta");
      return "imported" as const;
    } catch (error) {
      logger?.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          kind: error instanceof MetaGraphError ? error.kind : undefined,
        },
        "Importing ad spend failed; tomorrow's import tries again",
      );
      return "failed" as const;
    }
  }

  /** Paid orders and invoices since a day, credited to a Meta visit or click. */
  async function creditedSales(since: string): Promise<CreditedSale[]> {
    const result = await db.execute<{
      paid_at: Date | string;
      currency: string;
      paid: string | number;
      refunded: string | number;
      fbc: string | null;
      campaign: string | null;
      content: string | null;
      visited: boolean;
    }>(sql`
      with sales as (
        select o.visitor_id, o.user_id, o.paid_at, upper(o.currency) as currency,
          o.total::bigint as paid, o.amount_refunded::bigint as refunded,
          o.attribution->>'fbc' as fbc
        from store_orders o
        where o.paid_at >= ${since}::date
          and o.status in ('paid', 'partially_refunded', 'refunded')
        union all
        -- An invoice reaches its buyer through the organisation's first
        -- touch; one that paid a store order (a bundle that started a
        -- plan) is that order's, so it isn't counted twice.
        select f.visitor_id, f.user_id, i.paid_at, upper(i.currency),
          i.amount_paid, i.amount_refunded, null
        from paid_invoices i
        left join first_touches f on f.organization_id = i.organization_id
        where i.paid_at >= ${since}::date
          and not exists (
            select 1 from store_orders o where o.stripe_invoice_id = i.invoice_id
          )
      )
      select s.paid_at, s.currency, s.paid, s.refunded, s.fbc,
        v.campaign, v.content, v.at is not null as visited
      from sales s
      left join lateral (
        select v.campaign, v.content, v.at from ad_visits v
        where v.platform = ${platform}
          and (v.visitor_id = s.visitor_id or v.user_id = s.user_id)
          and v.at <= s.paid_at
          and v.at >= s.paid_at - make_interval(days => ${adLimits.attributionDays})
        order by v.at desc
        limit 1
      ) v on true
      where v.at is not null or s.fbc is not null`);
    return result.rows.flatMap((row) => {
      const paidAt = new Date(row.paid_at);
      if (!row.visited && !clickedBefore(row.fbc, paidAt)) return [];
      return [
        {
          day: utcDay(paidAt),
          currency: row.currency,
          paid: Number(row.paid),
          refunded: Number(row.refunded),
          campaign: row.visited ? row.campaign : null,
          content: row.visited ? row.content : null,
        },
      ];
    });
  }

  async function report({
    days,
    now = new Date(),
  }: {
    days: number;
    now?: Date;
  }): Promise<AdReturnsReport> {
    const today = utcDay(now);
    const startDay = addDays(today, -(days - 1));
    const [currency, account, spend, catalogue, sales] = await Promise.all([
      storeCurrency(),
      accountId
        ? db
            .select()
            .from(adAccounts)
            .where(
              and(
                eq(adAccounts.platform, platform),
                eq(adAccounts.accountId, accountId),
              ),
            )
            .then(([row]) => row ?? null)
        : null,
      db
        .select({
          day: adSpend.day,
          campaignId: adSpend.campaignId,
          adId: adSpend.adId,
          currency: adSpend.currency,
          spend: adSpend.spend,
          impressions: adSpend.impressions,
          clicks: adSpend.clicks,
          purchases: adSpend.purchases,
          purchaseValue: adSpend.purchaseValue,
        })
        .from(adSpend)
        .where(and(eq(adSpend.platform, platform), gte(adSpend.day, startDay))),
      db
        .execute<AdCatalogue[number]>(sql`
          select distinct on (ad_id) ad_id as "adId", ad_name as "adName",
            ad_set_name as "adSetName", campaign_id as "campaignId",
            campaign_name as "campaignName", day::text as day
          from ad_spend where platform = ${platform}
          order by ad_id, day desc`)
        .then((result) => result.rows),
      creditedSales(startDay),
    ]);
    // Rates from a fortnight before the window, for its first days.
    const rateRows = await db
      .select({
        day: exchangeRates.day,
        currency: exchangeRates.currency,
        perEuro: exchangeRates.perEuro,
      })
      .from(exchangeRates)
      .where(gte(exchangeRates.day, addDays(startDay, -14)));
    const tally = tallyReturns({
      days,
      today,
      currency,
      spend,
      sales,
      catalogue,
      convert: converter(rateRows),
    });
    return {
      days,
      currency,
      setup: {
        connected: insights !== null && accountId !== null,
        missing: missingAdSettings(config),
        accountId,
        accountCurrency: account?.currency ?? null,
        importedAt: account?.importedAt?.toISOString() ?? null,
        error: account?.error ?? null,
      },
      ...tally,
    };
  }

  return { recordVisit, importSpend, tick, report };
}
export type Ads = ReturnType<typeof createAds>;
