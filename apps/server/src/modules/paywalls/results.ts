/*
 * A paywall's results (PRD 94): its shows, clicks and subscriptions from
 * the first-party events (paywall_shown, paywall_clicked, and the webhook's
 * paywall_converted), with the new monthly revenue those subscriptions
 * brought, by UTC day and split by page, plan, device and source. Counted
 * as Admin → Analytics counts events, from the start of the window's first
 * UTC day, so the two always agree.
 */
import {
  type AnalyticsWindow,
  overlayRate,
  type PaywallResults,
  planCurrency,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";
import { eventGroups, weekCounts } from "../overlays/results.js";

type Split = PaywallResults["pages"][number];
type Field = "shows" | "clicks" | "conversions";
const fields: Record<string, Field> = {
  paywall_shown: "shows",
  paywall_clicked: "clicks",
  paywall_converted: "conversions",
};

/** Most first, then by name; the unknown last. */
function ranked(map: Map<string | null, Split>) {
  return [...map.values()].sort(
    (a, b) =>
      Number(a.key === null) - Number(b.key === null) ||
      b.shows - a.shows ||
      b.conversions - a.conversions ||
      b.clicks - a.clicks ||
      (a.key ?? "").localeCompare(b.key ?? ""),
  );
}

/** One paywall's counts in the window, by day and split. */
export async function paywallCounts(
  db: Database,
  paywallId: string,
  days: AnalyticsWindow,
  now = new Date(),
): Promise<PaywallResults> {
  const range = windowDays(days, now);
  const since = new Date(`${range[0]}T00:00:00Z`);
  const rows = await eventGroups(db, "paywall", paywallId, since);
  const daily = new Map(
    range.map((day) => [day, { day, shows: 0, clicks: 0, conversions: 0 }]),
  );
  const splits = {
    pages: new Map<string | null, Split>(),
    plans: new Map<string | null, Split>(),
    devices: new Map<string | null, Split>(),
    sources: new Map<string | null, Split>(),
  };
  const totals = { shows: 0, clicks: 0, conversions: 0, trials: 0 };
  const mrr = new Map<string, number>();
  const add = (
    map: Map<string | null, Split>,
    key: string | null,
    field: Field,
    n: number,
  ) => {
    const entry = map.get(key) ?? { key, shows: 0, clicks: 0, conversions: 0 };
    entry[field] += n;
    map.set(key, entry);
  };
  for (const row of rows) {
    const field = fields[row.name];
    if (!field) continue;
    const n = Number(row.n ?? 0);
    totals[field] += n;
    const day = daily.get(row.day);
    if (day) day[field] += n;
    add(splits.pages, row.page, field, n);
    // A show has no plan: the plans split counts clicks and subscriptions.
    if (field !== "shows") add(splits.plans, row.plan, field, n);
    add(splits.devices, row.device, field, n);
    add(splits.sources, row.source, field, n);
    if (field === "conversions") {
      if (row.trial) totals.trials += n;
      const currency = row.currency ?? planCurrency.toLowerCase();
      mrr.set(currency, (mrr.get(currency) ?? 0) + Number(row.amount ?? 0));
    }
  }
  return {
    days,
    totals: {
      ...totals,
      rate: overlayRate(totals.shows, totals.conversions),
      mrr: [...mrr.entries()]
        .map(([currency, amount]) => ({ currency, amount: Math.round(amount) }))
        .sort((a, b) => b.amount - a.amount),
    },
    daily: [...daily.values()],
    pages: ranked(splits.pages).slice(0, 25),
    plans: ranked(splits.plans),
    devices: ranked(splits.devices),
    sources: ranked(splits.sources),
  };
}

/** Every paywall's shows, clicks and subscriptions in the last 7 days, by id. */
export const paywallWeeks = (db: Database, now = new Date()) =>
  weekCounts(db, "paywall", now);

type Money = { currency: string; amount: number };
const money = (map: Map<string, number>): Money[] =>
  [...map.entries()]
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount) }))
    .sort((a, b) => b.amount - a.amount);
const addMoney = (map: Map<string, number>, currency: string, n: number) =>
  map.set(currency, (map.get(currency) ?? 0) + n);

/**
 * What every paywall earned in the last 30 UTC days (PRD 94, part B, for
 * Admin → Paywalls): shows, clicks, subscriptions and the new monthly
 * revenue they brought, in total, by paywall (its id, or "default" for the
 * plain message) and by page. From the same events as each paywall's
 * results, counted the same way.
 */
export async function paywallEarnings(db: Database, now = new Date()) {
  const range = windowDays(30, now);
  const since = new Date(`${range[0]}T00:00:00Z`);
  // Shows and clicks on the plain message carry an empty paywall, its
  // subscriptions "default": one row.
  const result = await db.execute<{
    id: string;
    page: string | null;
    name: string;
    currency: string | null;
    trial: boolean;
    n: unknown;
    amount: unknown;
  }>(sql`
    select coalesce(nullif(properties ->> 'paywall', ''), 'default') as id,
      coalesce(path, properties ->> 'path') as page,
      name,
      properties ->> 'currency' as currency,
      coalesce(properties ->> 'trial' = 'true', false) as trial,
      count(*) as n,
      coalesce(sum(case when jsonb_typeof(properties -> 'amount') = 'number'
        then (properties ->> 'amount')::numeric else 0 end), 0) as amount
    from analytics_events
    where name in ('paywall_shown', 'paywall_clicked', 'paywall_converted')
      and properties ->> 'paywall' is not null
      and occurred_at >= ${since}
    group by 1, 2, 3, 4, 5`);
  const totals = { shows: 0, clicks: 0, conversions: 0, trials: 0 };
  const mrr = new Map<string, number>();
  const byPaywall = new Map<
    string,
    {
      shows: number;
      clicks: number;
      conversions: number;
      mrr: Map<string, number>;
    }
  >();
  const byPage = new Map<
    string,
    { conversions: number; mrr: Map<string, number> }
  >();
  for (const row of result.rows) {
    const field = fields[row.name];
    if (!field) continue;
    const n = Number(row.n ?? 0);
    const amount = Number(row.amount ?? 0);
    const currency = row.currency ?? planCurrency.toLowerCase();
    totals[field] += n;
    const paywall = byPaywall.get(row.id) ?? {
      shows: 0,
      clicks: 0,
      conversions: 0,
      mrr: new Map(),
    };
    paywall[field] += n;
    byPaywall.set(row.id, paywall);
    if (field !== "conversions") continue;
    if (row.trial) totals.trials += n;
    addMoney(mrr, currency, amount);
    addMoney(paywall.mrr, currency, amount);
    const path = row.page ?? "/";
    const page = byPage.get(path) ?? { conversions: 0, mrr: new Map() };
    page.conversions += n;
    addMoney(page.mrr, currency, amount);
    byPage.set(path, page);
  }
  return {
    ...totals,
    mrr: money(mrr),
    paywalls: [...byPaywall.entries()]
      .map(([id, each]) => ({ id, ...each, mrr: money(each.mrr) }))
      .sort((a, b) => b.conversions - a.conversions || b.shows - a.shows),
    pages: [...byPage.entries()]
      .map(([path, each]) => ({ path, ...each, mrr: money(each.mrr) }))
      .sort((a, b) => b.conversions - a.conversions)
      .slice(0, 25),
  };
}
