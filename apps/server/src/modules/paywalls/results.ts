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
} from "@repo/contracts";
import type { Database } from "@repo/db";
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
      const currency = row.currency ?? "usd";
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
