/*
 * A paywall's results (PRD 94): its shows, clicks and conversions from
 * the first-party events (paywall_shown, paywall_clicked, and
 * paywall_converted: a subscription Stripe's webhook started, or a store
 * order its Buy started, once paid), with the new monthly revenue those
 * subscriptions brought and what those store sales took, by UTC day and
 * split by page, plan, device and source. Counted as Admin → Analytics
 * counts events, from the start of the window's first UTC day, so the two
 * always agree.
 */
import {
  type AnalyticsWindow,
  overlayRate,
  type PaywallResults,
  paywallSalePlan,
  planCurrency,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";
import { eventGroups, weekCounts } from "../overlays/results.js";

type Split = PaywallResults["pages"][number];
type Money = { currency: string; amount: number };
const money = (map: Map<string, number>): Money[] =>
  [...map.entries()]
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount) }))
    .sort((a, b) => b.amount - a.amount);
const addMoney = (map: Map<string, number>, currency: string, n: number) =>
  map.set(currency, (map.get(currency) ?? 0) + n);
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
  const sales = new Map<string, number>();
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
      const currency = row.currency ?? planCurrency.toLowerCase();
      // A store sale is paid once: what it took, not monthly revenue.
      if (row.plan === paywallSalePlan)
        addMoney(sales, currency, Number(row.sale ?? 0));
      else {
        if (row.trial) totals.trials += n;
        addMoney(mrr, currency, Number(row.amount ?? 0));
      }
    }
  }
  return {
    days,
    totals: {
      ...totals,
      rate: overlayRate(totals.shows, totals.conversions),
      mrr: money(mrr),
      sales: money(sales),
    },
    daily: [...daily.values()],
    pages: ranked(splits.pages).slice(0, 25),
    plans: ranked(splits.plans),
    devices: ranked(splits.devices),
    sources: ranked(splits.sources),
  };
}

/** Every paywall's shows, clicks and conversions in the last 7 days, by id. */
export const paywallWeeks = (db: Database, now = new Date()) =>
  weekCounts(db, "paywall", now);

/**
 * What every paywall earned in the last 30 UTC days (PRD 94, part B, for
 * Admin → Paywalls): shows, clicks, conversions, the new monthly revenue
 * their subscriptions brought and what their store sales took, in total,
 * by paywall (its id, or "default" for the plain message) and by page.
 * From the same events as each paywall's results, counted the same way.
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
    sold: boolean;
    n: unknown;
    amount: unknown;
    sale: unknown;
  }>(sql`
    select coalesce(nullif(properties ->> 'paywall', ''), 'default') as id,
      coalesce(path, properties ->> 'path') as page,
      name,
      properties ->> 'currency' as currency,
      coalesce(properties ->> 'trial' = 'true', false) as trial,
      coalesce(properties ->> 'plan' = ${paywallSalePlan}, false) as sold,
      count(*) as n,
      coalesce(sum(case when jsonb_typeof(properties -> 'amount') = 'number'
        then (properties ->> 'amount')::numeric else 0 end), 0) as amount,
      coalesce(sum(case when jsonb_typeof(properties -> 'sale') = 'number'
        then (properties ->> 'sale')::numeric else 0 end), 0) as sale
    from analytics_events
    where name in ('paywall_shown', 'paywall_clicked', 'paywall_converted')
      and properties ->> 'paywall' is not null
      and occurred_at >= ${since}
    group by 1, 2, 3, 4, 5, 6`);
  const totals = { shows: 0, clicks: 0, conversions: 0, trials: 0 };
  const mrr = new Map<string, number>();
  const sales = new Map<string, number>();
  type Earned = { mrr: Map<string, number>; sales: Map<string, number> };
  const byPaywall = new Map<
    string,
    { shows: number; clicks: number; conversions: number } & Earned
  >();
  const byPage = new Map<string, { conversions: number } & Earned>();
  for (const row of result.rows) {
    const field = fields[row.name];
    if (!field) continue;
    const n = Number(row.n ?? 0);
    const currency = row.currency ?? planCurrency.toLowerCase();
    totals[field] += n;
    const paywall = byPaywall.get(row.id) ?? {
      shows: 0,
      clicks: 0,
      conversions: 0,
      mrr: new Map(),
      sales: new Map(),
    };
    paywall[field] += n;
    byPaywall.set(row.id, paywall);
    if (field !== "conversions") continue;
    const path = row.page ?? "/";
    const page = byPage.get(path) ?? {
      conversions: 0,
      mrr: new Map(),
      sales: new Map(),
    };
    page.conversions += n;
    byPage.set(path, page);
    // A store sale is paid once: what it took, not monthly revenue.
    const [into, amount] = row.sold
      ? (["sales", Number(row.sale ?? 0)] as const)
      : (["mrr", Number(row.amount ?? 0)] as const);
    if (!row.sold && row.trial) totals.trials += n;
    addMoney(into === "sales" ? sales : mrr, currency, amount);
    addMoney(paywall[into], currency, amount);
    addMoney(page[into], currency, amount);
  }
  const earned = <T extends Earned>({ mrr, sales, ...rest }: T) => ({
    ...rest,
    mrr: money(mrr),
    sales: money(sales),
  });
  return {
    ...totals,
    mrr: money(mrr),
    sales: money(sales),
    paywalls: [...byPaywall.entries()]
      .map(([id, each]) => ({ id, ...earned(each) }))
      .sort((a, b) => b.conversions - a.conversions || b.shows - a.shows),
    pages: [...byPage.entries()]
      .map(([path, each]) => ({ path, ...earned(each) }))
      .sort((a, b) => b.conversions - a.conversions)
      .slice(0, 25),
  };
}
