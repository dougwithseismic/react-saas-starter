/*
 * Community numbers for Analytics (PRD 102, part A2): weekly active
 * members, posts and replies; how many new members took part in their
 * first week; and churn and revenue for paying organisations whose members
 * took part against those whose didn't. Every number is counted from real
 * rows: posts and replies that are up (not hidden, deleted or held),
 * reactions, subscriptions as Stripe's webhook wrote them and paid
 * invoices. Billing is only read here.
 */
import type { CommunityAnalytics } from "@repo/contracts";
import { type Database, sql } from "@repo/db";

const day = 24 * 60 * 60_000;
const communityRetentionDays = 90;

export async function communityAnalytics(
  db: Database,
  now = new Date(),
): Promise<CommunityAnalytics> {
  const since = new Date(now.getTime() - communityRetentionDays * day);
  const joinedFrom = new Date(now.getTime() - 56 * day);
  const joinedTo = new Date(now.getTime() - 7 * day);
  const at = now.toISOString();
  const from = since.toISOString();
  // Organisations whose members took part in the window: posted (and not
  // held) or reacted.
  const tookPart = sql`took_part as (
    select distinct m.organization_id from member m where m.user_id in (
      select p.author_id from community_posts p where p.author_id is not null and p.held_at is null and p.created_at >= ${from}::timestamptz
      union
      select r.user_id from community_reactions r where r.created_at >= ${from}::timestamptz
    )
  )`;
  const [weeks, first, paying, revenue] = await Promise.all([
    db.execute<{
      week: string;
      active: number;
      posts: number;
      replies: number;
    }>(sql`
      with weeks as (
        select generate_series(
          date_trunc('week', ${at}::timestamptz at time zone 'UTC') - interval '11 weeks',
          date_trunc('week', ${at}::timestamptz at time zone 'UTC'),
          interval '1 week'
        ) as week
      ), bounds as (
        select min(week) at time zone 'UTC' as starts, (max(week) + interval '1 week') at time zone 'UTC' as ends from weeks
      ), counted as (
        select date_trunc('week', p.created_at at time zone 'UTC') as week,
          count(*) filter (where p.parent_id is null and p.hidden_at is null and p.deleted_at is null)::int as posts,
          count(*) filter (where p.parent_id is not null and p.hidden_at is null and p.deleted_at is null)::int as replies
        from community_posts p, bounds b
        where p.held_at is null and p.created_at >= b.starts and p.created_at < b.ends
        group by 1
      ), active as (
        select a.week, count(distinct a.user_id)::int as active from (
          select date_trunc('week', p.created_at at time zone 'UTC') as week, p.author_id as user_id
            from community_posts p, bounds b
            where p.author_id is not null and p.held_at is null and p.created_at >= b.starts and p.created_at < b.ends
          union
          select date_trunc('week', r.created_at at time zone 'UTC'), r.user_id
            from community_reactions r, bounds b
            where r.created_at >= b.starts and r.created_at < b.ends
        ) as a group by a.week
      )
      select to_char(w.week, 'YYYY-MM-DD') as week,
        coalesce(c.posts, 0) as posts, coalesce(c.replies, 0) as replies, coalesce(a.active, 0) as active
      from weeks w
        left join counted c on c.week = w.week
        left join active a on a.week = w.week
      order by w.week`),
    db.execute<{ joined: number; active: number }>(sql`
      select count(*)::int as joined,
        count(*) filter (where exists (
          select 1 from community_posts p where p.author_id = u.id and p.held_at is null
            and p.created_at >= u.created_at and p.created_at < u.created_at + interval '7 days'
        ) or exists (
          select 1 from community_reactions r where r.user_id = u.id
            and r.created_at >= u.created_at and r.created_at < u.created_at + interval '7 days'
        ))::int as active
      from "user" u
      where u.role = 'user' and u.created_at >= ${joinedFrom.toISOString()}::timestamptz
        and u.created_at < ${joinedTo.toISOString()}::timestamptz`),
    db.execute<{ active: boolean; subscribers: number; churned: number }>(sql`
      with ${tookPart}, paying as (
        select s.organization_id,
          bool_or(s.ended_at is null or s.ended_at > ${at}::timestamptz) as still,
          bool_or(s.ended_at >= ${from}::timestamptz and s.ended_at <= ${at}::timestamptz) as ended
        from subscriptions s
        where s.status not in ('incomplete', 'incomplete_expired')
          and s.created_at <= ${at}::timestamptz
          and (s.ended_at is null or s.ended_at >= ${from}::timestamptz)
        group by s.organization_id
      )
      select (p.organization_id in (select organization_id from took_part)) as active,
        count(*)::int as subscribers,
        count(*) filter (where p.ended and not p.still)::int as churned
      from paying p group by 1`),
    db.execute<{ currency: string; active: string; quiet: string }>(sql`
      with ${tookPart}
      select i.currency,
        coalesce(sum(i.amount_paid) filter (where i.organization_id in (select organization_id from took_part)), 0)::text as active,
        coalesce(sum(i.amount_paid) filter (where i.organization_id not in (select organization_id from took_part)), 0)::text as quiet
      from paid_invoices i
      where i.organization_id is not null
        and i.paid_at >= ${from}::timestamptz and i.paid_at <= ${at}::timestamptz
      group by i.currency order by i.currency`),
  ]);
  const group = (active: boolean) => {
    const row = paying.rows.find((each) => each.active === active);
    return {
      subscribers: Number(row?.subscribers ?? 0),
      churned: Number(row?.churned ?? 0),
    };
  };
  const [firstRow] = first.rows;
  return {
    weeks: weeks.rows.map((row) => ({
      week: row.week,
      active: Number(row.active),
      posts: Number(row.posts),
      replies: Number(row.replies),
    })),
    firstWeek: {
      joined: Number(firstRow?.joined ?? 0),
      active: Number(firstRow?.active ?? 0),
    },
    retention: {
      days: communityRetentionDays,
      active: group(true),
      quiet: group(false),
      revenue: revenue.rows.map((row) => ({
        currency: row.currency,
        active: Number(row.active),
        quiet: Number(row.quiet),
      })),
    },
  };
}
