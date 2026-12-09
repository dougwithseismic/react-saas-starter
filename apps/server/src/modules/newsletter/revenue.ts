/*
 * Revenue per post (PRD 100, part B): post → click → visit → sign-up →
 * plan or order → Stripe revenue. A click lands as a page view tagged
 * utm_source=newsletter and the post's slug; each one is kept here as a
 * visit. Conversions come from what Analytics and billing already store:
 * accounts and organisations' first payments on first_touches (PRD 38),
 * their invoices on paid_invoices (written by billing's invoice listener)
 * and paid store orders. Nothing here reads Stripe.
 *
 * Last touch: the newsletter visit nearest before the conversion, within
 * 30 days. First touch: the visitor's first visit to the site came from
 * the post. Invoices count net of tax and of what was refunded or lost to
 * a chargeback (PRD 127); orders count their total less the same.
 */
import {
  analyticsLimits,
  type MoneyTotals,
  type NewsletterRevenueReport,
  type NewsletterRevenueRow,
  newsletterAttributionDays,
  type PostRevenue,
  type TouchResults,
  welcomeCampaignLabel,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gte,
  inArray,
  lt,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { StoredEvent } from "../analytics/store.js";

const { newsletterVisits: visits, newsletterPosts: posts } = schema;
const dayMs = 24 * 60 * 60 * 1000;

/** Registered with Analytics' event store: newsletter visits, kept. */
export function createVisitRecorder(
  db: Database,
  { logger }: { logger?: Pick<Logger, "warn"> } = {},
) {
  return async function recordVisit(event: StoredEvent) {
    if (event.name !== "page_viewed" || !event.visitorId) return;
    if (event.properties.utm_source !== "newsletter") return;
    const campaign = event.properties.utm_campaign;
    // A tag holding an email address is personal data: dropped, as
    // Analytics' first touch does.
    if (
      typeof campaign !== "string" ||
      !campaign.trim() ||
      campaign.includes("@")
    )
      return;
    try {
      await db.insert(visits).values({
        id: crypto.randomUUID(),
        campaign: campaign.trim().slice(0, 100),
        visitorId: event.visitorId,
        userId: event.userId,
        at: event.occurredAt,
      });
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "A newsletter visit wasn't kept",
      );
    }
  };
}

/**
 * Deletes visits older than Analytics' retention window, as the daily prune
 * does the page views they were kept from: a conversion that old has no
 * last touch left, and the visitor id is personal data. Returns how many
 * went.
 */
export async function pruneVisits(db: Database, now: Date = new Date()) {
  const cutoff = new Date(
    now.getTime() - analyticsLimits.retentionDays * dayMs,
  );
  const removed = await db
    .delete(visits)
    .where(lt(visits.at, cutoff))
    .returning({ id: visits.id });
  return removed.length;
}

type Kind = "signup" | "paid" | "order";
type Conversion = {
  kind: Kind;
  subject: string;
  currency: string | null;
  amount: number;
  last: string | null;
  first: string | null;
};

const emptyTouch = (): TouchResults => ({
  signups: 0,
  paid: 0,
  orders: 0,
  revenue: [],
});

/** Sign-ups, first payments and orders, each with its newsletter touches. */
async function conversions(
  db: Database,
  { since, campaign }: { since: Date | null; campaign: string | null },
): Promise<Conversion[]> {
  const after = (column: string) =>
    since ? sql`and ${sql.raw(column)} >= ${since}` : sql``;
  const visitMatch = campaign ? sql`and v.campaign = ${campaign}` : sql``;
  const firstMatch = campaign
    ? sql`and f3.utm->>'utm_campaign' = ${campaign}`
    : sql``;
  const result = await db.execute<{
    kind: Kind;
    subject: string;
    currency: string | null;
    amount: string | number;
    last_campaign: string | null;
    first_campaign: string | null;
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
    select c.kind, c.subject, c.currency, c.amount,
      (select v.campaign from newsletter_visits v
        where (v.visitor_id = c.visitor_id or v.user_id = c.user_id)
          and v.at <= c.at
          and v.at >= c.at - make_interval(days => ${newsletterAttributionDays})
        order by v.at desc limit 1) as last_campaign,
      (select f2.utm->>'utm_campaign' from first_touches f2
        where (f2.visitor_id = c.visitor_id or f2.user_id = c.user_id)
          and f2.utm->>'utm_source' = 'newsletter'
        order by (f2.visitor_id = c.visitor_id) desc limit 1) as first_campaign
    from conv c
    where exists (
        select 1 from newsletter_visits v
        where (v.visitor_id = c.visitor_id or v.user_id = c.user_id)
          ${visitMatch}
      )
      or exists (
        select 1 from first_touches f3
        where (f3.visitor_id = c.visitor_id or f3.user_id = c.user_id)
          and f3.utm->>'utm_source' = 'newsletter'
          ${firstMatch}
      )`);
  return result.rows.map((row) => ({
    kind: row.kind,
    subject: row.subject,
    currency: row.currency,
    amount: Number(row.amount),
    last: row.last_campaign,
    first: row.first_campaign,
  }));
}

/**
 * What the newsletter is credited with, less refunds and lost chargebacks,
 * by UTC month and currency, for Analytics → Revenue (PRD 127). Last touch,
 * as above: a paid store order with a newsletter visit in the 30 days
 * before it, and every invoice of an organisation whose first payment had
 * one, each in the month it was paid. Amounts are as paid, tax included
 * (the per-post report takes tax off invoices). An invoice that paid a
 * store order is that order's.
 */
export async function creditedByMonth(db: Database, since: Date) {
  const visitBefore = (visitor: string, user: string, at: string) => sql`
    exists (
      select 1 from newsletter_visits v
      where (v.visitor_id = ${sql.raw(visitor)} or v.user_id = ${sql.raw(user)})
        and v.at <= ${sql.raw(at)}
        and v.at >= ${sql.raw(at)}
          - make_interval(days => ${newsletterAttributionDays})
    )`;
  const result = await db.execute<{
    month: string;
    currency: string;
    amount: string | number;
  }>(sql`
    with credited as (
      select distinct f.organization_id
      from first_touches f
      where f.organization_id is not null and f.paid_at is not null
        and ${visitBefore("f.visitor_id", "f.user_id", "f.paid_at")}
    ),
    sales as (
      select i.paid_at, upper(i.currency) as currency,
        (i.amount_paid - least(i.amount_paid, i.amount_refunded))::bigint
          as amount
      from paid_invoices i
      join credited c on c.organization_id = i.organization_id
      where i.paid_at >= ${since}
        and not exists (
          select 1 from store_orders o where o.stripe_invoice_id = i.invoice_id
        )
      union all
      select o.paid_at, upper(o.currency),
        greatest(o.total - o.amount_refunded, 0)::bigint
      from store_orders o
      where o.paid_at >= ${since}
        and o.status in ('paid', 'partially_refunded', 'refunded')
        and ${visitBefore("o.visitor_id", "o.user_id", "o.paid_at")}
    )
    select to_char(paid_at at time zone 'UTC', 'YYYY-MM') as month, currency,
      sum(amount)::bigint as amount
    from sales
    group by 1, 2`);
  return result.rows.map((row) => ({
    month: row.month,
    currency: row.currency,
    amount: Number(row.amount),
  }));
}

/** Touches per campaign, each conversion counted once per touch. */
function tally(rows: Conversion[]) {
  type Builder = {
    seen: Record<Kind, Set<string>>;
    money: Map<string, number>;
  };
  const make = (): Builder => ({
    seen: { signup: new Set(), paid: new Set(), order: new Set() },
    money: new Map(),
  });
  const byCampaign = new Map<string, { last: Builder; first: Builder }>();
  const builder = (campaign: string, touch: "last" | "first") => {
    let entry = byCampaign.get(campaign);
    if (!entry) {
      entry = { last: make(), first: make() };
      byCampaign.set(campaign, entry);
    }
    return entry[touch];
  };
  for (const row of rows)
    for (const touch of ["last", "first"] as const) {
      const campaign = row[touch];
      if (!campaign) continue;
      const into = builder(campaign, touch);
      into.seen[row.kind].add(row.subject);
      if (row.currency && row.amount > 0)
        into.money.set(
          row.currency,
          (into.money.get(row.currency) ?? 0) + row.amount,
        );
    }
  const finish = (into: Builder): TouchResults => {
    const revenue: MoneyTotals = [...into.money]
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => b.amount - a.amount);
    return {
      signups: into.seen.signup.size,
      paid: into.seen.paid.size,
      orders: into.seen.order.size,
      revenue,
    };
  };
  return new Map(
    [...byCampaign].map(([campaign, entry]) => [
      campaign,
      { lastTouch: finish(entry.last), firstTouch: finish(entry.first) },
    ]),
  );
}

async function visitCounts(
  db: Database,
  { since, campaign }: { since: Date | null; campaign: string | null },
) {
  const rows = await db
    .select({
      campaign: visits.campaign,
      visits: sql<number>`count(*)::int`,
      visitors: sql<number>`count(distinct ${visits.visitorId})::int`,
    })
    .from(visits)
    .where(
      and(
        since ? gte(visits.at, since) : undefined,
        campaign ? eq(visits.campaign, campaign) : undefined,
      ),
    )
    .groupBy(visits.campaign);
  return new Map(rows.map((row) => [row.campaign, row]));
}

/** What one post (by its slug) brought, all time. */
export async function campaignRevenue(
  db: Database,
  campaign: string,
): Promise<PostRevenue> {
  const scope = { since: null, campaign };
  const [counts, rows] = await Promise.all([
    visitCounts(db, scope),
    conversions(db, scope),
  ]);
  const touches = tally(rows).get(campaign);
  const seen = counts.get(campaign);
  return {
    visits: seen?.visits ?? 0,
    visitors: seen?.visitors ?? 0,
    lastTouch: touches?.lastTouch ?? emptyTouch(),
    firstTouch: touches?.firstTouch ?? emptyTouch(),
  };
}

const addMoney = (into: MoneyTotals, from: MoneyTotals) => {
  for (const { currency, amount } of from) {
    const found = into.find((entry) => entry.currency === currency);
    if (found) found.amount += amount;
    else into.push({ currency, amount });
  }
};
const addTouch = (into: TouchResults, from: TouchResults) => {
  into.signups += from.signups;
  into.paid += from.paid;
  into.orders += from.orders;
  addMoney(into.revenue, from.revenue);
};

/**
 * Analytics → Newsletter: each post's (and welcome email's) visits and
 * what they brought within the last `days`. Counts and sums only.
 */
export async function revenueReport(
  db: Database,
  { days, now = new Date() }: { days: number; now?: Date },
): Promise<NewsletterRevenueReport> {
  const scope = {
    since: new Date(now.getTime() - days * dayMs),
    campaign: null,
  };
  const [counts, rows] = await Promise.all([
    visitCounts(db, scope),
    conversions(db, scope),
  ]);
  const touches = tally(rows);
  const campaigns = [...new Set([...counts.keys(), ...touches.keys()])];
  const known = campaigns.length
    ? await db
        .select({
          id: posts.id,
          slug: posts.slug,
          title: posts.title,
          publishedAt: posts.publishedAt,
        })
        .from(posts)
        .where(inArray(posts.slug, campaigns))
    : [];
  const bySlug = new Map(known.map((post) => [post.slug, post]));
  const totals = {
    visits: 0,
    lastTouch: emptyTouch(),
    firstTouch: emptyTouch(),
  };
  const out: NewsletterRevenueRow[] = campaigns.map((campaign) => {
    const post = bySlug.get(campaign);
    const seen = counts.get(campaign);
    const touch = touches.get(campaign);
    const row: NewsletterRevenueRow = {
      postId: post?.id ?? null,
      campaign,
      title: post?.title ?? welcomeCampaignLabel(campaign) ?? campaign,
      publishedAt: post?.publishedAt?.toISOString() ?? null,
      visits: seen?.visits ?? 0,
      visitors: seen?.visitors ?? 0,
      lastTouch: touch?.lastTouch ?? emptyTouch(),
      firstTouch: touch?.firstTouch ?? emptyTouch(),
    };
    totals.visits += row.visits;
    addTouch(totals.lastTouch, row.lastTouch);
    addTouch(totals.firstTouch, row.firstTouch);
    return row;
  });
  const money = (row: NewsletterRevenueRow) =>
    row.lastTouch.revenue.reduce((sum, entry) => sum + entry.amount, 0);
  out.sort(
    (a, b) =>
      money(b) - money(a) ||
      b.visits - a.visits ||
      a.campaign.localeCompare(b.campaign),
  );
  return { days, rows: out, totals };
}
