import {
  growthDays,
  homeSlug,
  type MoneySeries,
  notFoundSlug,
  pagePath,
  sitePartSlugs,
  type TagStats,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  eq,
  gte,
  inArray,
  isNotNull,
  ne,
  schema,
  sql,
  sum,
} from "@repo/db";

type Column = Parameters<typeof eq>[0];
const dayMs = 86_400_000;

// The last `days` UTC dates, oldest first, ending today.
export function dayWindow(now: Date, days = growthDays) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Array.from({ length: days }, (_, index) =>
    new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
  );
}

// A timestamp's UTC date, YYYY-MM-DD, for grouping by day.
const utcDay = (column: Column) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;

// One value per day from rows keyed by day; days without a row are 0.
export function countSeries(
  days: string[],
  rows: { day: string; total: number }[],
) {
  const byDay = new Map(rows.map((row) => [row.day, row.total]));
  const values = days.map((day) => byDay.get(day) ?? 0);
  return { total: values.reduce((a, b) => a + b, 0), values };
}
// A series per currency, the largest total first.
export function moneySeries(
  days: string[],
  rows: { day: string; currency: string; total: number }[],
): MoneySeries[] {
  const position = new Map(days.map((day, index) => [day, index]));
  const series = new Map<string, MoneySeries>();
  for (const row of rows) {
    const index = position.get(row.day);
    if (index === undefined) continue;
    let entry = series.get(row.currency);
    if (!entry) {
      entry = { currency: row.currency, total: 0, values: days.map(() => 0) };
      series.set(row.currency, entry);
    }
    entry.values[index] = (entry.values[index] ?? 0) + row.total;
    entry.total += row.total;
  }
  return [...series.values()].sort(
    (a, b) => b.total - a.total || a.currency.localeCompare(b.currency),
  );
}
// A share, or null when there is nothing to divide by. Capped at 1: an
// organisation can be referred by cookie without its creator signing up
// through the link, so customers can outnumber sign-ups.
export function share(part: number, whole: number) {
  return whole > 0 ? Math.min(1, part / whole) : null;
}

// Daily numbers for one affiliate (`affiliateId`) or the whole program.
export function createStats(db: Database) {
  function scoped(column: Column, affiliateId?: string) {
    return affiliateId ? eq(column, affiliateId) : undefined;
  }

  async function daily(days: string[], affiliateId?: string) {
    const since = new Date(`${days[0]}T00:00:00Z`);
    const visitsDay = schema.affiliateVisits.day;
    const [visits, signups, customers, earnings, revenue] = await Promise.all([
      db
        .select({
          day: visitsDay,
          total: sum(schema.affiliateVisits.visits).mapWith(Number),
        })
        .from(schema.affiliateVisits)
        .where(
          and(
            gte(visitsDay, days[0] ?? ""),
            scoped(schema.affiliateVisits.affiliateId, affiliateId),
          ),
        )
        .groupBy(visitsDay),
      db
        .select({
          day: utcDay(schema.affiliateSignups.createdAt),
          total: count(),
        })
        .from(schema.affiliateSignups)
        .where(
          and(
            gte(schema.affiliateSignups.createdAt, since),
            scoped(schema.affiliateSignups.affiliateId, affiliateId),
          ),
        )
        .groupBy(utcDay(schema.affiliateSignups.createdAt)),
      db
        .select({
          day: utcDay(schema.affiliateReferrals.firstPaidAt),
          total: count(),
        })
        .from(schema.affiliateReferrals)
        .where(
          and(
            gte(schema.affiliateReferrals.firstPaidAt, since),
            scoped(schema.affiliateReferrals.affiliateId, affiliateId),
          ),
        )
        .groupBy(utcDay(schema.affiliateReferrals.firstPaidAt)),
      db
        .select({
          day: utcDay(schema.affiliateCommissions.earnedAt),
          currency: schema.affiliateCommissions.currency,
          total: sum(schema.affiliateCommissions.amount).mapWith(Number),
        })
        .from(schema.affiliateCommissions)
        .where(
          and(
            gte(schema.affiliateCommissions.earnedAt, since),
            ne(schema.affiliateCommissions.status, "reversed"),
            scoped(schema.affiliateCommissions.affiliateId, affiliateId),
          ),
        )
        .groupBy(
          utcDay(schema.affiliateCommissions.earnedAt),
          schema.affiliateCommissions.currency,
        ),
      db
        .select({
          day: utcDay(schema.affiliateReferredPayments.paidAt),
          currency: schema.affiliateReferredPayments.currency,
          total: sum(schema.affiliateReferredPayments.base).mapWith(Number),
        })
        .from(schema.affiliateReferredPayments)
        .where(
          and(
            gte(schema.affiliateReferredPayments.paidAt, since),
            scoped(schema.affiliateReferredPayments.affiliateId, affiliateId),
          ),
        )
        .groupBy(
          utcDay(schema.affiliateReferredPayments.paidAt),
          schema.affiliateReferredPayments.currency,
        ),
    ]);
    return {
      visits: countSeries(days, visits),
      signups: countSeries(days, signups),
      customers: countSeries(days, customers),
      earnings: moneySeries(days, earnings),
      revenue: moneySeries(days, revenue),
    };
  }

  // Visits, sign-ups, paying customers and earnings per campaign tag, all
  // time. Links without a tag come last, as tag null.
  async function tags(affiliateId: string): Promise<TagStats[]> {
    const [visits, signups, customers, earnings] = await Promise.all([
      db
        .select({
          tag: schema.affiliateVisits.tag,
          total: sum(schema.affiliateVisits.visits).mapWith(Number),
        })
        .from(schema.affiliateVisits)
        .where(eq(schema.affiliateVisits.affiliateId, affiliateId))
        .groupBy(schema.affiliateVisits.tag),
      db
        .select({ tag: schema.affiliateSignups.tag, total: count() })
        .from(schema.affiliateSignups)
        .where(eq(schema.affiliateSignups.affiliateId, affiliateId))
        .groupBy(schema.affiliateSignups.tag),
      db
        .select({ tag: schema.affiliateReferrals.tag, total: count() })
        .from(schema.affiliateReferrals)
        .where(
          and(
            eq(schema.affiliateReferrals.affiliateId, affiliateId),
            isNotNull(schema.affiliateReferrals.firstPaidAt),
          ),
        )
        .groupBy(schema.affiliateReferrals.tag),
      db
        .select({
          tag: schema.affiliateCommissions.tag,
          currency: schema.affiliateCommissions.currency,
          total: sum(schema.affiliateCommissions.amount).mapWith(Number),
        })
        .from(schema.affiliateCommissions)
        .where(
          and(
            eq(schema.affiliateCommissions.affiliateId, affiliateId),
            ne(schema.affiliateCommissions.status, "reversed"),
          ),
        )
        .groupBy(
          schema.affiliateCommissions.tag,
          schema.affiliateCommissions.currency,
        ),
    ]);
    const rows = new Map<string, TagStats>();
    const entry = (raw: string | null) => {
      const tag = raw || null;
      const key = tag ?? "";
      let row = rows.get(key);
      if (!row) {
        row = { tag, visits: 0, signups: 0, customers: 0, earnings: [] };
        rows.set(key, row);
      }
      return row;
    };
    for (const row of visits) entry(row.tag).visits += row.total;
    for (const row of signups) entry(row.tag).signups += row.total;
    for (const row of customers) entry(row.tag).customers += row.total;
    for (const row of earnings)
      entry(row.tag).earnings.push({
        currency: row.currency,
        amount: row.total,
      });
    return [...rows.values()].sort((a, b) =>
      a.tag === null
        ? 1
        : b.tag === null
          ? -1
          : b.visits - a.visits || a.tag.localeCompare(b.tag),
    );
  }

  // The top affiliates by what their referrals paid, before tax, over the
  // days. Revenue in several currencies is ranked by its sum in each
  // currency's smallest unit, which is rough but stable.
  async function top(days: string[], limit = 5) {
    const since = new Date(`${days[0]}T00:00:00Z`);
    const rows = await db
      .select({
        affiliateId: schema.affiliateReferredPayments.affiliateId,
        currency: schema.affiliateReferredPayments.currency,
        total: sum(schema.affiliateReferredPayments.base).mapWith(Number),
        customers:
          sql<number>`count(distinct ${schema.affiliateReferredPayments.organizationId})`.mapWith(
            Number,
          ),
      })
      .from(schema.affiliateReferredPayments)
      .where(gte(schema.affiliateReferredPayments.paidAt, since))
      .groupBy(
        schema.affiliateReferredPayments.affiliateId,
        schema.affiliateReferredPayments.currency,
      );
    const byAffiliate = new Map<
      string,
      {
        revenue: { currency: string; amount: number }[];
        customers: number;
        rank: number;
      }
    >();
    for (const row of rows) {
      const entry = byAffiliate.get(row.affiliateId) ?? {
        revenue: [],
        customers: 0,
        rank: 0,
      };
      entry.revenue.push({ currency: row.currency, amount: row.total });
      entry.customers = Math.max(entry.customers, row.customers);
      entry.rank += row.total;
      byAffiliate.set(row.affiliateId, entry);
    }
    const ranked = [...byAffiliate.entries()]
      .sort((a, b) => b[1].rank - a[1].rank)
      .slice(0, limit);
    if (ranked.length === 0) return [];
    const names = await db
      .select({ id: schema.affiliates.id, name: schema.user.name })
      .from(schema.affiliates)
      .leftJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
      .where(
        inArray(
          schema.affiliates.id,
          ranked.map(([id]) => id),
        ),
      );
    const nameOf = new Map(names.map((row) => [row.id, row.name]));
    return ranked.map(([id, entry]) => ({
      affiliate: { id, name: nameOf.get(id) ?? "Deleted account" },
      revenue: entry.revenue.sort((a, b) => b.amount - a.amount),
      customers: entry.customers,
    }));
  }

  // The published site pages an affiliate can link to, home first. The
  // shared header and footer and the not-found page aren't destinations.
  async function landingPages() {
    const rows = await db
      .select({ slug: schema.pages.slug, published: schema.pages.published })
      .from(schema.pages)
      .where(isNotNull(schema.pages.published))
      .orderBy(schema.pages.slug);
    return rows
      .filter(
        (row) => !sitePartSlugs.includes(row.slug) && row.slug !== notFoundSlug,
      )
      .sort((a, b) => (a.slug === homeSlug ? -1 : b.slug === homeSlug ? 1 : 0))
      .map((row) => ({
        path: pagePath(row.slug),
        title: row.published?.title || row.slug,
      }));
  }

  return { daily, tags, top, landingPages };
}
export type Stats = ReturnType<typeof createStats>;
