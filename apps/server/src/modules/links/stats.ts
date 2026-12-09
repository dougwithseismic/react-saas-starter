/*
 * What short links did: clicks and scans by day (short_link_days), who and
 * where from (short_link_clicks), and what they led to. Conversions come
 * from what Analytics and billing already keep, as the newsletter's do:
 * sign-ups and organisations' first payments on first_touches, their
 * invoices on paid_invoices (written by billing's invoice listener) and
 * paid store orders (products, courses). Nothing here reads Stripe.
 *
 * Last click wins: a conversion counts for the link clicked or scanned
 * nearest before it, by the same visitor or the same account, within 30
 * days. Invoices count net of tax and of what was refunded or lost to a
 * chargeback; orders count their total less refunds.
 */
import {
  type EventGoal,
  experimentLimits,
  type LinkConversions,
  type LinkStatRange,
  type LinkStats,
  type LinksReport,
  linkLimits,
  type MoneyTotals,
  type RotationResults,
  type RotationReward,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { stepCondition } from "../analytics/metrics.js";
import { armResults } from "../experiments/stats.js";

export const dayMs = 24 * 60 * 60 * 1000;

/** The start of the UTC day `days - 1` days before today: a window of `days` days. */
export function daysBack(now: Date, days: number) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return new Date(today - (days - 1) * dayMs);
}

type Kind = "signup" | "paid" | "order";
type Conversion = {
  kind: Kind;
  subject: string;
  currency: string | null;
  amount: number;
  linkId: string;
  /** The rotating arm the last click went to, if it was rotating. */
  arm: string | null;
};

/** Every conversion since a time, each with the link that last led to it. */
async function conversions(
  db: Database,
  { since, linkIds }: { since: Date | null; linkIds: string[] | null },
): Promise<Conversion[]> {
  const after = (column: string) =>
    since ? sql`and ${sql.raw(column)} >= ${since}` : sql``;
  // For some links, only conversions by someone who came through one of
  // them; the last click may still be another link's, so it's checked after.
  const ids = linkIds
    ? sql`array[${sql.join(
        linkIds.map((id) => sql`${id}`),
        sql`, `,
      )}]::text[]`
    : null;
  const throughThem = ids
    ? sql`where exists (
        select 1 from short_link_clicks e
        where e.link_id = any(${ids})
          and (e.visitor_id = c.visitor_id or e.user_id = c.user_id))`
    : sql``;
  const onLink = ids ? sql`where t.link_id = any(${ids})` : sql``;
  const result = await db.execute<{
    kind: Kind;
    subject: string;
    currency: string | null;
    amount: string | number;
    link_id: string;
    arm: string | null;
  }>(sql`
    with conv as (
      select 'signup'::text as kind, f.user_id as subject, f.visitor_id,
        f.user_id, f.signed_up_at as at, null::text as currency,
        0::bigint as amount
      from first_touches f
      where f.user_id is not null and f.signed_up_at is not null
        ${after("f.signed_up_at")}
      union all
      select 'paid', f.organization_id, f.visitor_id, f.user_id, f.paid_at,
        i.currency,
        -- Net of tax, and of the share refunded or lost to a chargeback.
        coalesce(sum(round(
          (i.amount_paid - i.tax)::numeric
            * (i.amount_paid - least(i.amount_paid, i.amount_refunded))
            / nullif(i.amount_paid, 0))), 0)::bigint
      from first_touches f
      left join paid_invoices i on i.organization_id = f.organization_id
        -- An invoice that paid a store order is that order's.
        and not exists (
          select 1 from store_orders so where so.stripe_invoice_id = i.invoice_id
        )
      where f.organization_id is not null and f.paid_at is not null
        ${after("f.paid_at")}
      group by f.organization_id, f.visitor_id, f.user_id, f.paid_at,
        i.currency
      union all
      select 'order', o.id, o.visitor_id, o.user_id, o.paid_at, o.currency,
        greatest(o.total - o.amount_refunded, 0)::bigint
      from store_orders o
      where o.paid_at is not null
        and o.status in ('paid', 'partially_refunded', 'refunded')
        ${after("o.paid_at")}
    )
    select c.kind, c.subject, c.currency, c.amount, t.link_id, t.arm
    from (select * from conv c ${throughThem}) c
    cross join lateral (
      -- The last click by the visitor or by the account, each read from its
      -- own index, and the later of the two.
      select link_id, arm from (
        (select k.link_id, k.at, k.arm from short_link_clicks k
          where k.visitor_id = c.visitor_id and k.at <= c.at
            and k.at >= c.at - make_interval(days => ${linkLimits.attributionDays})
          order by k.at desc limit 1)
        union all
        (select k.link_id, k.at, k.arm from short_link_clicks k
          where k.user_id = c.user_id and k.at <= c.at
            and k.at >= c.at - make_interval(days => ${linkLimits.attributionDays})
          order by k.at desc limit 1)
      ) last order by at desc limit 1
    ) t
    ${onLink}`);
  return result.rows.map((row) => ({
    kind: row.kind,
    subject: row.subject,
    currency: row.currency ? row.currency.toUpperCase() : null,
    amount: Number(row.amount),
    linkId: row.link_id,
    arm: row.arm,
  }));
}

const emptyConversions = (): LinkConversions => ({
  signups: 0,
  subscriptions: 0,
  orders: 0,
  revenue: [],
});

/** Conversions added up per link. */
function tally(rows: Conversion[]) {
  type Builder = {
    seen: Record<Kind, Set<string>>;
    money: Map<string, number>;
  };
  const byLink = new Map<string, Builder>();
  for (const row of rows) {
    let into = byLink.get(row.linkId);
    if (!into) {
      into = {
        seen: { signup: new Set(), paid: new Set(), order: new Set() },
        money: new Map(),
      };
      byLink.set(row.linkId, into);
    }
    into.seen[row.kind].add(row.subject);
    if (row.currency && row.amount > 0)
      into.money.set(
        row.currency,
        (into.money.get(row.currency) ?? 0) + row.amount,
      );
  }
  return new Map(
    [...byLink].map(([linkId, into]) => [
      linkId,
      {
        signups: into.seen.signup.size,
        subscriptions: into.seen.paid.size,
        orders: into.seen.order.size,
        revenue: moneyOf(into.money),
      } satisfies LinkConversions,
    ]),
  );
}

const moneyOf = (money: Map<string, number>): MoneyTotals =>
  [...money]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount);

/** Adds conversions together (for a report's totals). */
function sum(all: LinkConversions[]): LinkConversions {
  const money = new Map<string, number>();
  const total = emptyConversions();
  for (const one of all) {
    total.signups += one.signups;
    total.subscriptions += one.subscriptions;
    total.orders += one.orders;
    for (const { currency, amount } of one.revenue)
      money.set(currency, (money.get(currency) ?? 0) + amount);
  }
  total.revenue = moneyOf(money);
  return total;
}

/** What each link led to since a time. */
/** Each link's conversions since a time; for `linkIds`, only theirs. */
export async function conversionsByLink(
  db: Database,
  since: Date | null,
  linkIds: string[] | null = null,
) {
  if (linkIds?.length === 0) return new Map<string, LinkConversions>();
  return tally(await conversions(db, { since, linkIds }));
}

const utcDay = (date: Date) => date.toISOString().slice(0, 10);
const utcMonth = (date: Date) => date.toISOString().slice(0, 7);

/** Where a range starts; null for all time. */
export function rangeStart(range: LinkStatRange, now: Date) {
  if (range === "all") return null;
  if (range === "12m")
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  return daysBack(now, range === "7d" ? 7 : 30);
}

/** The buckets a range's chart shows, oldest first, each empty. */
function buckets(range: LinkStatRange, now: Date, first: Date | null) {
  const start = rangeStart(range, now) ?? first ?? now;
  const keys: string[] = [];
  if (range === "7d" || range === "30d") {
    for (let at = start.getTime(); at <= now.getTime(); at += dayMs)
      keys.push(utcDay(new Date(at)));
    return { bucket: "day" as const, keys };
  }
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const endKey = utcMonth(now);
  for (;;) {
    const key = utcMonth(new Date(Date.UTC(year, month, 1)));
    keys.push(key);
    if (key >= endKey || keys.length > 600) break;
    month += 1;
    if (month === 12) {
      month = 0;
      year += 1;
    }
  }
  return { bucket: "month" as const, keys };
}

/** One link's numbers over a range. */
export async function linkStats(
  db: Database,
  linkId: string,
  range: LinkStatRange,
  now = new Date(),
): Promise<LinkStats> {
  const since = rangeStart(range, now);
  const daySince = since ? sql`and day >= ${utcDay(since)}` : sql``;
  const clickSince = since ? sql`and at >= ${since}` : sql``;
  const top = (column: string) =>
    db.execute<{ name: string | null; count: number }>(sql`
      select ${sql.raw(column)} as name, count(*)::int as count
      from short_link_clicks
      where link_id = ${linkId} ${clickSince}
      group by 1 order by 2 desc, 1 limit ${linkLimits.top}`);
  const [days, first, referrers, countries, devices, systems, browsers, conv] =
    await Promise.all([
      db.execute<{
        day: string;
        clicks: number;
        scans: number;
        uniques: number;
      }>(sql`
        select day::text as day, clicks, scans,
          (unique_clicks + unique_scans) as uniques
        from short_link_days
        where link_id = ${linkId} ${daySince}
        order by day`),
      db.execute<{ day: string | null }>(sql`
        select min(day)::text as day from short_link_days
        where link_id = ${linkId}`),
      top("referrer"),
      top("country"),
      top("device"),
      top("system"),
      top("browser"),
      conversions(db, { since, linkIds: [linkId] }),
    ]);
  const firstDay = first.rows[0]?.day ?? null;
  const shape = buckets(
    range,
    now,
    firstDay ? new Date(`${firstDay}T00:00:00Z`) : null,
  );
  const series = new Map(
    shape.keys.map((key) => [key, { at: key, clicks: 0, scans: 0 }]),
  );
  const totals = { clicks: 0, scans: 0, unique: 0 };
  for (const row of days.rows) {
    const key = shape.bucket === "day" ? row.day : row.day.slice(0, 7);
    const point = series.get(key);
    if (point) {
      point.clicks += row.clicks;
      point.scans += row.scans;
    }
    totals.clicks += row.clicks;
    totals.scans += row.scans;
    totals.unique += row.uniques;
  }
  const named = (
    rows: { name: string | null; count: number }[],
    unknown: string,
  ) => rows.map((row) => ({ name: row.name ?? unknown, count: row.count }));
  return {
    range,
    bucket: shape.bucket,
    series: [...series.values()],
    totals,
    referrers: named(referrers.rows, "Direct or app"),
    countries: named(countries.rows, "Unknown"),
    devices: named(devices.rows, "Unknown"),
    systems: named(systems.rows, "Other"),
    browsers: named(browsers.rows, "Other"),
    conversions: tally(conv).get(linkId) ?? emptyConversions(),
  };
}

/** Clicks and scans per link since a day, from the daily counts; for `linkIds`, only theirs. */
export async function countsByLink(
  db: Database,
  since: Date,
  linkIds: string[] | null = null,
) {
  if (linkIds?.length === 0)
    return new Map<
      string,
      { link_id: string; clicks: number; scans: number; uniques: number }
    >();
  const onLinks = linkIds
    ? sql`and link_id in (${sql.join(
        linkIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql``;
  const result = await db.execute<{
    link_id: string;
    clicks: number;
    scans: number;
    uniques: number;
  }>(sql`
    select link_id, sum(clicks)::int as clicks, sum(scans)::int as scans,
      sum(unique_clicks + unique_scans)::int as uniques
    from short_link_days
    where day >= ${utcDay(since)} ${onLinks}
    group by link_id`);
  return new Map(result.rows.map((row) => [row.link_id, row]));
}

/** Analytics → Links: the top links by clicks and by revenue in a window. */
export async function linksReport(
  db: Database,
  days: number,
  now = new Date(),
): Promise<LinksReport> {
  const since = daysBack(now, days);
  const [counts, converted, links] = await Promise.all([
    countsByLink(db, since),
    conversionsByLink(db, since),
    db.execute<{ id: string; key: string; title: string }>(
      sql`select id, key, title from short_links`,
    ),
  ]);
  const named = new Map(links.rows.map((link) => [link.id, link]));
  const byClicks = [...counts.values()]
    .flatMap((row) => {
      const link = named.get(row.link_id);
      return link
        ? [
            {
              id: link.id,
              key: link.key,
              title: link.title,
              clicks: row.clicks,
              scans: row.scans,
              unique: row.uniques,
            },
          ]
        : [];
    })
    .sort((a, b) => b.clicks + b.scans - (a.clicks + a.scans))
    .slice(0, linkLimits.top);
  const revenueOf = (conversions: LinkConversions) =>
    conversions.revenue.reduce((total, money) => total + money.amount, 0);
  const byRevenue = [...converted]
    .flatMap(([id, conversions]) => {
      const link = named.get(id);
      return link
        ? [{ id, key: link.key, title: link.title, ...conversions }]
        : [];
    })
    .sort(
      (a, b) =>
        revenueOf(b) - revenueOf(a) ||
        b.orders + b.subscriptions - (a.orders + a.subscriptions) ||
        b.signups - a.signups,
    )
    .slice(0, linkLimits.top);
  const all = [...counts.values()];
  return {
    days,
    byClicks,
    byRevenue,
    totals: {
      clicks: all.reduce((total, row) => total + row.clicks, 0),
      scans: all.reduce((total, row) => total + row.scans, 0),
      ...sum([...converted.values()]),
    },
  };
}

/** A rotating link, as its results need it. */
export type RotationInput = {
  linkId: string;
  on: boolean;
  allocation: "split" | "bandit";
  reward: RotationReward;
  goal: EventGoal;
  startedAt: Date | null;
  arms: { key: string; destination: string; weight: number }[];
};

/**
 * How each arm of a rotating link is doing in this run: the people it sent
 * (each counted once per arm), those who reached the goal afterwards (by
 * the same visitor or account, PRD 32's registered events), and the sales
 * and revenue its clicks were the last before (in the currency most of it
 * came in). The chance each is best, and the winner, are the experiments'
 * own (armResults), by conversion rate or by revenue per visitor.
 */
export async function rotationResults(
  db: Database,
  input: RotationInput,
  random: () => number = Math.random,
): Promise<RotationResults> {
  const since = input.startedAt;
  const empty = {
    on: input.on,
    allocation: input.allocation,
    reward: input.reward,
    startedAt: since?.toISOString() ?? null,
    minVisitors: experimentLimits.minVisitors,
  };
  const reached = input.goal.events.map(
    (step) => sql`exists (
      select 1 from analytics_events e
      where ${stepCondition(step)} and e.occurred_at >= v.at
        and (e.visitor_id = v.visitor_id or e.user_id = v.user_id))`,
  );
  const goal = sql.join(
    reached,
    input.goal.match === "all" ? sql` and ` : sql` or `,
  );
  const [visits, converted] = since
    ? await Promise.all([
        db.execute<{ arm: string; visitors: number; conversions: number }>(sql`
          with v as (
            select arm, visitor_key, min(at) as at,
              max(visitor_id) as visitor_id, max(user_id) as user_id
            from short_link_clicks
            where link_id = ${input.linkId} and arm is not null
              and at >= ${since}
            group by arm, visitor_key
          )
          select v.arm, count(*)::int as visitors,
            count(*) filter (where ${goal})::int as conversions
          from v group by v.arm`),
        conversions(db, { since, linkIds: [input.linkId] }),
      ])
    : [{ rows: [] }, []];
  const counted = new Map(visits.rows.map((row) => [row.arm, row]));
  // Revenue is compared in one currency: the one most of it came in.
  const byCurrency = new Map<string, number>();
  for (const row of converted)
    if (row.linkId === input.linkId && row.arm && row.currency && row.amount)
      byCurrency.set(
        row.currency,
        (byCurrency.get(row.currency) ?? 0) + row.amount,
      );
  const currency = [...byCurrency].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const sales = new Map<string, { payers: Set<string>; revenue: number }>();
  for (const row of converted) {
    if (row.linkId !== input.linkId || !row.arm || row.kind === "signup")
      continue;
    const into = sales.get(row.arm) ?? { payers: new Set(), revenue: 0 };
    sales.set(row.arm, into);
    if (row.currency !== currency) continue;
    into.payers.add(`${row.kind}:${row.subject}`);
    into.revenue += row.amount;
  }
  const arms = input.arms.map((arm) => ({
    id: arm.key,
    weight: arm.weight,
    visitors: counted.get(arm.key)?.visitors ?? 0,
    conversions: counted.get(arm.key)?.conversions ?? 0,
    payers: sales.get(arm.key)?.payers.size ?? 0,
    revenue: sales.get(arm.key)?.revenue ?? 0,
  }));
  // Weights as the experiments read them: shares of 100.
  const total = arms.reduce((sum, arm) => sum + Math.max(0, arm.weight), 0);
  const scaled = arms.map((arm) => ({
    ...arm,
    weight: total > 0 ? (Math.max(0, arm.weight) / total) * 100 : 0,
  }));
  const results = armResults(scaled, {
    allocation: input.allocation,
    running: input.on,
    random,
    reward: input.reward,
    draws: 10_000,
  });
  return {
    ...empty,
    currency,
    arms: input.arms.map((arm, index) => {
      const result = results.arms[index];
      const counts = arms[index];
      return {
        key: arm.key,
        destination: arm.destination,
        weight: arm.weight,
        visitors: counts?.visitors ?? 0,
        conversions: counts?.conversions ?? 0,
        rate: result?.rate ?? 0,
        payers: counts?.payers ?? 0,
        revenue: counts?.revenue ?? 0,
        revenuePerVisitor: counts?.visitors
          ? (counts.revenue ?? 0) / counts.visitors
          : 0,
        best: result?.best ?? 0,
        share: result?.share ?? 0,
      };
    }),
    winner: input.on ? results.suggestedWinnerId : null,
  };
}
