/*
 * Call durations in log-spaced buckets, so days of rollups add up and a
 * 90-day p95 can be read from them. Bucket 0 is under 1 ms; bucket i holds
 * [1.25^(i-1), 1.25^i) ms; the last holds everything from about 13 minutes.
 * A percentile read from buckets is within about 12% of the exact one.
 */
import { type SQL, sql } from "@repo/db";

const ratio = 1.25;
export const latencyBuckets = 62;

export function bucketOf(ms: number) {
  if (!(ms >= 1)) return 0;
  return Math.min(
    latencyBuckets - 1,
    Math.floor(Math.log(ms) / Math.log(ratio)) + 1,
  );
}

/** The same bucket, worked out by Postgres. */
export const bucketSql = (column: SQL) =>
  sql<number>`least(${latencyBuckets - 1}, case when ${column} < 1 then 0 else floor(ln(${column}) / ln(${ratio}))::int + 1 end)`;

export const emptyHistogram = () =>
  Array.from({ length: latencyBuckets }, () => 0);

/** Adds `source` into `target`, bucket by bucket. */
export function addHistogram(target: number[], source: readonly number[]) {
  for (let index = 0; index < latencyBuckets; index++)
    target[index] = (target[index] ?? 0) + (source[index] ?? 0);
  return target;
}

/** The nearest-rank percentile (0 to 1), as its bucket's middle; null when empty. */
export function percentileOf(histogram: readonly number[], p: number) {
  const total = histogram.reduce((sum, value) => sum + value, 0);
  if (!total) return null;
  const rank = Math.max(1, Math.ceil(p * total));
  let seen = 0;
  for (let index = 0; index < histogram.length; index++) {
    seen += histogram[index] ?? 0;
    if (seen >= rank)
      return index === 0 ? 0 : Math.round(ratio ** (index - 0.5));
  }
  return null;
}
