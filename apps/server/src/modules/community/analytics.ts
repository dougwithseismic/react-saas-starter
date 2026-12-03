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
export const communityRetentionDays = 90;

export async function communityAnalytics(
  db: Database,
  now = new Date(),
): Promise<CommunityAnalytics> {
  const since = new Date(now.getTime() - communityRetentionDays * day);
  const joinedFrom = new Date(now.getTime() - 56 * day);
  const joinedTo = new Date(now.getTime() - 7 * day);
  const [weeks, first, paying, revenue] = await Promise.all([
    db.execute<{
      week: string;
      active: number;
      posts: number;
      replies: number;
    }>(sql`
      with weeks as (
        select generate_series(
          date_trunc('week', ${now.toISOString()}::timestamptz at time zone 'UTC') - interval '11 weeks',
          date_trunc('week', ${now.toISOString()}::timestamptz at time zone 'UTC'),
          interval '1 week'
        ) as week
      ), bounds as (
        select week, week at time zone 'UTC' as starts, (week + interval '1 week') at time zone 'UTC' as ends from weeks
      )
      select to_char(b.week, 'YYYY-MM-DD') as week,
        (select count(*)::int from community_posts p
          where p.parent_id is null and p.created_at >= b.starts and p.created_at < b.ends
            and p.hidden_at is null and p.deleted_at is null and p.held_at is null) as posts,
        (select count(*)::int from community_posts p
          where p.parent_id is not null and p.created_at >= b.starts and p.created_at < b.ends
            and p.hidden_at is null and p.deleted_at is null and p.held_at is null) as replies,
        (select count(distinct a.user_id)::int from (
          select p.author_id as user_id from community_posts p
            where p.author_id is not null and p.held_at is null and p.created_at >= b.starts and p.created_at < b.ends
          union
          select r.user_id from community_reactions r where r.created_at >= b.starts and r.created_at < b.ends
        ) as a) as active
      from bounds b order by b.week`),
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
      with took_part as (
        select distinct m.organization_id from member m where m.user_id in (
          select p.author_id from community_posts p where p.author_id is not null and p.held_at is null and p.created_at >= ${since.toISOString()}::timestamptz
          union
          select r.user_id from community_reactions r where r.created_at >= ${since.toISOString()}::timestamptz
        )
      ), paying as (
        select s.organization_id,
          bool_or(s.ended_at is null or s.ended_at > ${now.toISOString()}::timestamptz) as still,
          bool_or(s.ended_at >= ${since.toISOString()}::timestamptz and s.ended_at <= ${now.toISOString()}::timestamptz) as ended
        from subscriptions s
        where s.status not in ('incomplete', 'incomplete_expired')
          and s.created_at <= ${now.toISOString()}::timestamptz
          and (s.ended_at is null or s.ended_at >= ${since.toISOString()}::timestamptz)
        group by s.organization_id
      )
      select (p.organization_id in (select organization_id from took_part)) as active,
        count(*)::int as subscribers,
        count(*) filter (where p.ended and not p.still)::int as churned
      from paying p group by 1`),
    db.execute<{ currency: string; active: string; quiet: string }>(sql`
      with took_part as (
        select distinct m.organization_id from member m where m.user_id in (
          select p.author_id from community_posts p where p.author_id is not null and p.held_at is null and p.created_at >= ${since.toISOString()}::timestamptz
          union
          select r.user_id from community_reactions r where r.created_at >= ${since.toISOString()}::timestamptz
        )
      )
      select i.currency,
        coalesce(sum(i.amount_paid) filter (where i.organization_id in (select organization_id from took_part)), 0)::text as active,
        coalesce(sum(i.amount_paid) filter (where i.organization_id not in (select organization_id from took_part)), 0)::text as quiet
      from paid_invoices i
      where i.organization_id is not null
        and i.paid_at >= ${since.toISOString()}::timestamptz and i.paid_at <= ${now.toISOString()}::timestamptz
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
