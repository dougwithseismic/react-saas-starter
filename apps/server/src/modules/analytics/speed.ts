/*
 * Real-user speed (PRD 69): Core Web Vitals samples from site visits, and
 * their 75th percentiles per site, page and experiment variant, in SQL.
 */
import {
  compareSpeed,
  type ExperimentSpeed,
  type SpeedSummary,
  type SpeedWindow,
  type VitalMetric,
  type VitalStat,
  type VitalStats,
  type VitalsDevice,
  vitalBand,
  vitalMetrics,
  vitalsLimits,
} from "@repo/contracts";
import { type Database, inArray, lt, type SQL, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import { windowDays } from "./metrics.js";

export type VitalSample = {
  metric: VitalMetric;
  value: number;
  path: string;
  device: VitalsDevice;
  experiments: Record<string, string>;
};

type StatRow = { metric: string; p75: unknown; samples: unknown };

const empty = (): VitalStat => ({ p75: null, samples: 0 });
const emptyStats = (): VitalStats => ({
  LCP: empty(),
  CLS: empty(),
  INP: empty(),
  TTFB: empty(),
});

/** Milliseconds to the millisecond, CLS to three places. */
function stat(row: StatRow): VitalStat {
  const p75 = row.p75 === null ? null : Number(row.p75);
  return {
    p75:
      p75 === null
        ? null
        : row.metric === "CLS"
          ? Math.round(p75 * 1000) / 1000
          : Math.round(p75),
    samples: Number(row.samples ?? 0),
  };
}

const isMetric = (value: string): value is VitalMetric =>
  (vitalMetrics as readonly string[]).includes(value);

// percentile_cont interpolates between the two samples around the 75th, as
// CrUX's own p75 does closely enough at these sample sizes.
const p75 = sql`percentile_cont(0.75) within group (order by w.value)`;

export function createSpeed(
  db: Database,
  options: { logger?: Pick<Logger, "warn">; now?: () => Date } = {},
) {
  const now = options.now ?? (() => new Date());
  async function rows<T extends Record<string, unknown>>(query: SQL) {
    return (await db.execute<T>(query)).rows;
  }

  /** Per experiment and variant, p75 LCP and CLS where `where` holds. */
  async function variantSpeeds(
    where: SQL,
    only?: string,
  ): Promise<ExperimentSpeed[]> {
    const stats = await rows<StatRow & { experiment: string; variant: string }>(
      sql`
        select x.key as experiment, x.value as variant, w.metric,
          ${p75} as p75, count(*) as samples
        from web_vitals w cross join lateral jsonb_each_text(w.experiments) x
        where w.metric in ('LCP', 'CLS') and ${where}
        group by 1, 2, 3`,
    );
    const ids = only
      ? [only]
      : [...new Set(stats.map((row) => row.experiment))];
    if (!ids.length) return [];
    const [experiments, variants] = await Promise.all([
      db
        .select({ id: schema.experiments.id, name: schema.experiments.name })
        .from(schema.experiments)
        .where(inArray(schema.experiments.id, ids)),
      db
        .select({
          id: schema.experimentVariants.id,
          experimentId: schema.experimentVariants.experimentId,
          key: schema.experimentVariants.key,
          name: schema.experimentVariants.name,
          position: schema.experimentVariants.position,
        })
        .from(schema.experimentVariants)
        .where(inArray(schema.experimentVariants.experimentId, ids)),
    ]);
    const found = (variant: string, metric: string) => {
      const row = stats.find(
        (entry) => entry.variant === variant && entry.metric === metric,
      );
      return row ? stat(row) : empty();
    };
    return experiments
      .map((experiment) => {
        const arms = variants
          .filter((variant) => variant.experimentId === experiment.id)
          .sort((a, b) => a.position - b.position);
        const control = found(arms[0]?.id ?? "", "LCP");
        return {
          experimentId: experiment.id,
          name: experiment.name,
          variants: arms.map((variant, index) => {
            const lcp = found(variant.id, "LCP");
            return {
              variantId: variant.id,
              key: variant.key,
              name: variant.name,
              lcp,
              cls: found(variant.id, "CLS"),
              verdict:
                index === 0 ? ("control" as const) : compareSpeed(control, lcp),
            };
          }),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    /** Stores one page load's samples. Never throws: speed is analytics. */
    async record(samples: VitalSample[]) {
      if (!samples.length) return;
      try {
        await db
          .insert(schema.webVitals)
          .values(
            samples.map((sample) => ({ id: crypto.randomUUID(), ...sample })),
          );
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Storing web vitals failed",
        );
      }
    },

    /**
     * Each of the visitor's assigned variants among these experiments, from
     * the stored assignments, never from what the browser says.
     */
    async assignments(visitorId: string, experimentIds: string[]) {
      if (!experimentIds.length) return {};
      const found = await db
        .select({
          experimentId: schema.experimentAssignments.experimentId,
          variantId: schema.experimentAssignments.variantId,
        })
        .from(schema.experimentAssignments)
        .where(
          sql`${schema.experimentAssignments.visitorId} = ${visitorId}
            and ${inArray(schema.experimentAssignments.experimentId, experimentIds)}`,
        );
      return Object.fromEntries(
        found.map((row) => [row.experimentId, row.variantId]),
      ) as Record<string, string>;
    },

    /** p75 per metric for the site and each page, and per test variant. */
    async summary(input: {
      days: SpeedWindow;
      device?: VitalsDevice | null;
    }): Promise<SpeedSummary> {
      const since = new Date(`${windowDays(input.days, now())[0]}T00:00:00Z`);
      const where = input.device
        ? sql`w.occurred_at >= ${since} and w.device = ${input.device}`
        : sql`w.occurred_at >= ${since}`;
      const [siteRows, pageRows, experiments] = await Promise.all([
        rows<StatRow>(sql`
          select w.metric, ${p75} as p75, count(*) as samples
          from web_vitals w where ${where} group by w.metric`),
        rows<StatRow & { path: string }>(sql`
          with top as (
            select w.path, count(*) as total from web_vitals w where ${where}
            group by w.path order by total desc, w.path
            limit ${vitalsLimits.pages})
          select w.path, w.metric, ${p75} as p75, count(*) as samples,
            max(top.total) as total
          from web_vitals w join top on top.path = w.path
          where ${where}
          group by w.path, w.metric
          order by total desc, w.path`),
        variantSpeeds(where),
      ]);
      const site = emptyStats();
      for (const row of siteRows)
        if (isMetric(row.metric)) site[row.metric] = stat(row);
      const pages = new Map<string, VitalStats>();
      for (const row of pageRows) {
        const metrics = pages.get(row.path) ?? emptyStats();
        if (isMetric(row.metric)) metrics[row.metric] = stat(row);
        pages.set(row.path, metrics);
      }
      return {
        days: input.days,
        device: input.device ?? null,
        site,
        pages: [...pages].map(([path, metrics]) => ({ path, metrics })),
        experiments,
      };
    },

    /** One test's variants over every stored sample (its whole run). */
    async experiment(id: string): Promise<ExperimentSpeed | null> {
      const [found] = await variantSpeeds(sql`w.experiments ? ${id}`, id);
      return found ?? null;
    },

    /**
     * Pages whose p75 LCP or CLS was Poor on a UTC day, from at least
     * `minSamples` samples of that metric.
     */
    async poorPages(day: string) {
      const start = new Date(`${day}T00:00:00Z`);
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      const found = await rows<StatRow & { path: string }>(sql`
        select w.path, w.metric, ${p75} as p75, count(*) as samples
        from web_vitals w
        where w.metric in ('LCP', 'CLS')
          and w.occurred_at >= ${start} and w.occurred_at < ${end}
        group by w.path, w.metric
        having count(*) >= ${vitalsLimits.minSamples}`);
      const pages = new Map<
        string,
        { metric: VitalMetric; p75: number; samples: number }[]
      >();
      for (const row of found) {
        const value = stat(row);
        if (
          !isMetric(row.metric) ||
          value.p75 === null ||
          vitalBand(row.metric, value.p75) !== "poor"
        )
          continue;
        pages.set(row.path, [
          ...(pages.get(row.path) ?? []),
          { metric: row.metric, p75: value.p75, samples: value.samples },
        ]);
      }
      return [...pages]
        .map(([path, metrics]) => ({ path, metrics }))
        .sort((a, b) => a.path.localeCompare(b.path));
    },

    /** Deletes samples older than the retention window. */
    async prune(at = now()) {
      const cutoff = new Date(
        at.getTime() - vitalsLimits.retentionDays * 24 * 60 * 60 * 1000,
      );
      const removed = await db
        .delete(schema.webVitals)
        .where(lt(schema.webVitals.occurredAt, cutoff))
        .returning({ id: schema.webVitals.id });
      return removed.length;
    },
  };
}
export type Speed = ReturnType<typeof createSpeed>;
