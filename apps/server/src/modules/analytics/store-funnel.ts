/*
 * The store's funnel in Admin → Analytics (PRD 93, part C): the visitors who
 * viewed a product, added to their cart, started checkout and bought, over
 * the same UTC-day windows as the rest of analytics; the orders paid and what
 * they took less refunds, from the orders themselves; and the products most
 * viewed, with how often each was added and sold (a cancelled order's units
 * don't count as sold). Bundles (part D1): the paid orders with one, their
 * share of paid orders, and what their bundle lines sold for.
 */
import type { AnalyticsWindow, StoreFunnel } from "@repo/contracts";
import { type Database, type SQL, sql } from "@repo/db";
import { windowDays } from "./metrics.js";

type Row = Record<string, unknown>;
const int = (value: unknown) => Number(value ?? 0);
/** Paid, whatever has come back since. */
const paidStatuses = sql`('paid', 'partially_refunded', 'refunded')`;

/** The orders `paidOrders` counts: paid since `since`, before `until`. */
const paidWhere = (since: Date, until?: Date) =>
  sql`status in ${paidStatuses} and paid_at >= ${since} ${
    until ? sql`and paid_at < ${until}` : sql``
  }`;

/**
 * Store orders paid since `since` (and before `until`) and what they took
 * less refunds, by currency: Analytics → Store's orders and takings, and
 * Admin → Overview's orders today (PRD 141), so the two always agree.
 */
export async function paidOrders(db: Database, since: Date, until?: Date) {
  const rows = (
    await db.execute<{
      currency: string;
      orders: unknown;
      amount: unknown;
    }>(sql`
      select currency, count(*) as orders,
        coalesce(sum(total - amount_refunded), 0) as amount
      from store_orders
      where ${paidWhere(since, until)}
      group by currency
      order by amount desc`)
  ).rows;
  return {
    orders: rows.reduce((sum, row) => sum + int(row.orders), 0),
    revenue: rows.map((row) => ({
      currency: row.currency,
      amount: int(row.amount),
    })),
  };
}

/**
 * `paidOrders` hour by hour from `since`, by currency: hour 0 starts at
 * `since`. Hours with none are left out.
 */
export async function paidOrdersByHour(db: Database, since: Date) {
  const rows = (
    await db.execute<{
      hour: unknown;
      currency: string;
      orders: unknown;
      amount: unknown;
    }>(sql`
      select floor(extract(epoch from (paid_at - ${since}::timestamptz))
          / 3600)::int as hour,
        currency, count(*) as orders,
        coalesce(sum(total - amount_refunded), 0) as amount
      from store_orders
      where ${paidWhere(since)}
      group by 1, 2
      order by amount desc`)
  ).rows;
  return rows.map((row) => ({
    hour: int(row.hour),
    currency: row.currency,
    orders: int(row.orders),
    amount: int(row.amount),
  }));
}

export async function storeFunnel(
  db: Database,
  days: AnalyticsWindow,
  now = new Date(),
): Promise<StoreFunnel> {
  const range = windowDays(days, now);
  const since = new Date(`${range[0]}T00:00:00Z`);
  const run = async <T extends Row>(query: SQL) =>
    (await db.execute<T>(query)).rows;
  const [steps, money, products, bundles] = await Promise.all([
    run<{
      viewed: unknown;
      added: unknown;
      started: unknown;
      purchased: unknown;
    }>(sql`
      select
        count(distinct visitor_id) filter (where name = 'store.product_viewed')
          as viewed,
        count(distinct visitor_id) filter (where name = 'store.added_to_cart')
          as added,
        count(distinct visitor_id) filter (where name = 'store.checkout_started')
          as started,
        count(distinct visitor_id) filter (where name = 'store.purchased')
          as purchased
      from analytics_events
      where occurred_at >= ${since} and visitor_id is not null
        and name in ('store.product_viewed', 'store.added_to_cart',
          'store.checkout_started', 'store.purchased')`),
    paidOrders(db, since),
    run<{
      id: string;
      title: string;
      views: unknown;
      added: unknown;
      sold: unknown;
    }>(sql`
      with seen as (
        select properties->>'product' as id,
          count(*) filter (where name = 'store.product_viewed') as views,
          count(*) filter (where name = 'store.added_to_cart') as added
        from analytics_events
        where occurred_at >= ${since}
          and name in ('store.product_viewed', 'store.added_to_cart')
          and properties ? 'product'
        group by 1
      ),
      sold as (
        select i.product_id as id, sum(i.quantity) as sold
        from store_order_items i
        join store_orders o on o.id = i.order_id
        where o.status in ${paidStatuses} and o.paid_at >= ${since}
          and o.cancelled_at is null and i.product_id is not null
          and i.bundle_line_id is null
        group by 1
      )
      select p.id, p.title,
        coalesce(seen.views, 0) as views,
        coalesce(seen.added, 0) as added,
        coalesce(sold.sold, 0) as sold
      from store_products p
      left join seen on seen.id = p.id
      left join sold on sold.id = p.id
      where seen.id is not null or sold.id is not null
      order by views desc, sold desc, p.title
      limit 10`),
    run<{ currency: string; orders: unknown; amount: unknown }>(sql`
      select o.currency, count(distinct o.id) as orders,
        coalesce(sum(i.unit_price * i.quantity) filter (
          where o.cancelled_at is null and o.status <> 'refunded'), 0) as amount
      from store_orders o
      join store_order_items i on i.order_id = o.id and i.kind = 'bundle'
      where o.status in ${paidStatuses} and o.paid_at >= ${since}
      group by o.currency
      order by amount desc`),
  ]);
  const { orders } = money;
  const withBundle = bundles.reduce((sum, row) => sum + int(row.orders), 0);
  const totals = steps[0];
  return {
    days,
    steps: {
      viewed: int(totals?.viewed),
      added: int(totals?.added),
      started: int(totals?.started),
      purchased: int(totals?.purchased),
    },
    orders,
    revenue: money.revenue,
    bundles: {
      orders: withBundle,
      attachRate: orders ? withBundle / orders : 0,
      revenue: bundles.map((row) => ({
        currency: row.currency,
        amount: int(row.amount),
      })),
    },
    products: products.map((row) => ({
      id: row.id,
      title: row.title,
      views: int(row.views),
      added: int(row.added),
      sold: int(row.sold),
    })),
  };
}
