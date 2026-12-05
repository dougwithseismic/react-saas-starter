/*
 * An overlay's results (PRD 88, part C): its shows, closes and
 * conversions from the first-party events (overlay_shown, overlay_closed,
 * overlay_converted), by UTC day and split by what opened it, the page,
 * the device and where the visit came from, and how it was closed. Counted
 * as Admin → Analytics counts events: every event from the start of the
 * window's first UTC day, so the two always agree.
 */
import {
  type AnalyticsWindow,
  type OverlayResults,
  overlayRate,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";

type Split = OverlayResults["triggers"][number];

/** The events an overlay's or a paywall's (PRD 94) results count. */
export type EventFamily = "overlay" | "paywall";

/** One group of a family's events: by name, UTC day and what they carry. */
export type EventGroup = {
  name: string;
  day: string;
  page: string | null;
  trigger: string | null;
  how: string | null;
  plan: string | null;
  device: string | null;
  source: string | null;
  currency: string | null;
  trial: boolean;
  n: unknown;
  amount: unknown;
  /** A paywall's store sales (plan "product"): paid once, not MRR. */
  sale: unknown;
};

const familyNames = (family: EventFamily) =>
  sql.join(
    ["shown", "closed", "clicked", "converted"].map(
      (step) => sql`${`${family}_${step}`}`,
    ),
    sql`, `,
  );

/**
 * One overlay's or paywall's events since a time, grouped: the one query
 * both results read. The page is where the browser was, else the page the
 * event names (a webhook's has no address of its own), as Admin →
 * Analytics reads pages.
 */
export async function eventGroups(
  db: Database,
  family: EventFamily,
  id: string,
  since: Date,
) {
  const result = await db.execute<EventGroup>(sql`
    select name,
      to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD') as day,
      coalesce(path, properties ->> 'path') as page,
      properties ->> 'trigger' as trigger,
      properties ->> 'how' as how,
      properties ->> 'plan' as plan,
      properties ->> 'device' as device,
      properties ->> 'source' as source,
      properties ->> 'currency' as currency,
      coalesce(properties ->> 'trial' = 'true', false) as trial,
      count(*) as n,
      coalesce(sum(case when jsonb_typeof(properties -> 'amount') = 'number'
        then (properties ->> 'amount')::numeric else 0 end), 0) as amount,
      coalesce(sum(case when jsonb_typeof(properties -> 'sale') = 'number'
        then (properties ->> 'sale')::numeric else 0 end), 0) as sale
    from analytics_events
    where name in (${familyNames(family)})
      and properties ->> ${family} = ${id}
      and occurred_at >= ${since}
    group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10`);
  return result.rows;
}

/** Every overlay's or paywall's shows, clicks and conversions in the last 7 days, by id. */
export async function weekCounts(
  db: Database,
  family: EventFamily,
  now = new Date(),
) {
  const since = new Date(`${windowDays(7, now)[0]}T00:00:00Z`);
  const result = await db.execute<{
    id: string;
    shows: unknown;
    clicks: unknown;
    conversions: unknown;
  }>(sql`
    select properties ->> ${family} as id,
      count(*) filter (where name = ${`${family}_shown`}) as shows,
      count(*) filter (where name = ${`${family}_clicked`}) as clicks,
      count(*) filter (where name = ${`${family}_converted`}) as conversions
    from analytics_events
    where name in (${familyNames(family)})
      and occurred_at >= ${since}
      and properties ->> ${family} is not null
    group by 1`);
  return new Map(
    result.rows.map((row) => [
      row.id,
      {
        shows: Number(row.shows ?? 0),
        clicks: Number(row.clicks ?? 0),
        conversions: Number(row.conversions ?? 0),
      },
    ]),
  );
}

/** Most first, then by name; the unknown last. */
function ranked(map: Map<string | null, Split>) {
  return [...map.values()].sort(
    (a, b) =>
      Number(a.key === null) - Number(b.key === null) ||
      b.shows - a.shows ||
      b.conversions - a.conversions ||
      (a.key ?? "").localeCompare(b.key ?? ""),
  );
}

/** Its counts in the window, by day and split. */
export async function overlayCounts(
  db: Database,
  overlayId: string,
  days: AnalyticsWindow,
  now = new Date(),
) {
  const range = windowDays(days, now);
  const since = new Date(`${range[0]}T00:00:00Z`);
  const rows = await eventGroups(db, "overlay", overlayId, since);
  const daily = new Map(
    range.map((day) => [day, { day, shows: 0, closes: 0, conversions: 0 }]),
  );
  const splits = {
    triggers: new Map<string | null, Split>(),
    pages: new Map<string | null, Split>(),
    devices: new Map<string | null, Split>(),
    sources: new Map<string | null, Split>(),
  };
  const closes = new Map<string | null, number>();
  const totals = { shows: 0, closes: 0, conversions: 0 };
  const add = (
    map: Map<string | null, Split>,
    key: string | null,
    field: "shows" | "conversions",
    n: number,
  ) => {
    const entry = map.get(key) ?? { key, shows: 0, conversions: 0 };
    entry[field] += n;
    map.set(key, entry);
  };
  for (const row of rows) {
    const n = Number(row.n ?? 0);
    const day = daily.get(row.day);
    if (row.name === "overlay_closed") {
      totals.closes += n;
      if (day) day.closes += n;
      closes.set(row.how, (closes.get(row.how) ?? 0) + n);
      continue;
    }
    const field =
      row.name === "overlay_shown"
        ? "shows"
        : row.name === "overlay_converted"
          ? "conversions"
          : null;
    if (!field) continue;
    totals[field] += n;
    if (day) day[field] += n;
    add(splits.triggers, row.trigger, field, n);
    add(splits.pages, row.page, field, n);
    add(splits.devices, row.device, field, n);
    add(splits.sources, row.source, field, n);
  }
  return {
    days,
    totals: {
      ...totals,
      rate: overlayRate(totals.shows, totals.conversions),
    },
    daily: [...daily.values()],
    triggers: ranked(splits.triggers),
    pages: ranked(splits.pages).slice(0, 25),
    devices: ranked(splits.devices),
    sources: ranked(splits.sources),
    closes: [...closes.entries()]
      .map(([how, count]) => ({ how, closes: count }))
      .sort((a, b) => b.closes - a.closes),
  };
}
