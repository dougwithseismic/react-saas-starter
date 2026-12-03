/*
 * The numbers behind Agents → Analytics and get_mcp_usage (PRD 113), so
 * both say the same. Ranges up to 30 days read each call, with exact
 * percentiles and each session and caller counted once. 90 days reads the
 * daily rollups, plus each call on days not rolled up yet (today, and
 * yesterday until the hourly upkeep has run), with percentiles from latency
 * buckets; rollups keep no identities, so callers are the average a day and
 * sessions are counted by day. Nothing here rolls up. Each range is compared
 * with the same length of time just before it, both counted the same way.
 * Drawers and sessions read each call, so they reach back 30 days at most.
 * Sample calls (samples.ts) are never rolled up, so on rolled-up days
 * they're read from the call log and added: they count like any call
 * until they're removed.
 */
import {
  errorTypeOf,
  isSampleData,
  type McpCall,
  type McpClientUsage,
  type McpErrorType,
  type McpIntentList,
  type McpRange,
  type McpSession,
  type McpSessionDetail,
  type McpSessionList,
  type McpSessionQuery,
  type McpToolDetail,
  type McpToolUsage,
  type McpTotals,
  type McpUsage,
  type McpUsageQuery,
  mcpAnalyticsLimits,
  mcpErrorTypeSchema,
  mcpOtherName,
  mcpRangeInfo,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { addHistogram, emptyHistogram, percentileOf } from "./histogram.js";
import {
  type AggregateRow,
  aggregates,
  allHarnesses,
  busiest,
  type CallersRow,
  callersRows,
  clientId,
  dayMs,
  dayOf,
  harnessOf,
  inRange,
  rolledThrough,
  startOfDay,
  totalsOfRow,
  type UsageRow,
  usageRows,
  versionOf,
} from "./rollups.js";
import {
  realCalls,
  sampleActivityReach,
  sampleCallerOf,
  sampleCallsAt,
  sampleListingsPerSession,
} from "./samples.js";
import { intentClusters } from "./wording.js";

const hourMs = 3_600_000;
// The newest calls a sessions list is picked from.
const recentCallsMax = 5000;
const {
  agentToolCalls: calls,
  mcpUsageDaily,
  mcpCallersDaily,
  mcpListCounts,
} = schema;

type Period = { from: Date; to: Date };
type Window = {
  bucket: "hour" | "day";
  size: number;
  starts: number[];
  current: Period;
  // The range against the one before it, counted alike: from each call
  // when the log still holds both, else from whole UTC days (today left
  // out), counted by day.
  comparison: { current: Period; previous: Period; daily: boolean };
};

const rawFrom = (now: Date) =>
  new Date(now.getTime() - mcpAnalyticsLimits.rawDays * dayMs);
/** `from`, or the oldest call the log still keeps if that's later. */
export const kept = (from: Date, at: Date) =>
  from > rawFrom(at) ? from : rawFrom(at);
/** The same length of time, ending where `period` starts. */
const before = (period: Period): Period => ({
  from: new Date(2 * period.from.getTime() - period.to.getTime()),
  to: period.from,
});
/**
 * `period`, `span` earlier. A range runs from the start of its first hour
 * or day to now, so the one before it, a whole range earlier, stops at the
 * same time of day: today so far against the same hours a week ago, on the
 * same weekdays, not against the evening before the range began.
 */
const earlier = (period: Period, span: number): Period => ({
  from: new Date(period.from.getTime() - span),
  to: new Date(period.to.getTime() - span),
});

/** A range's buckets, its period (to now) and what it's compared with. */
export function windowOf(range: McpRange, now: Date): Window {
  const info = mcpRangeInfo[range];
  const size = info.bucket === "hour" ? hourMs : dayMs;
  const first =
    Math.floor(now.getTime() / size) * size - (info.buckets - 1) * size;
  const current = { from: new Date(first), to: now };
  const previous = earlier(current, info.buckets * size);
  const days = { from: current.from, to: startOfDay(now) };
  return {
    bucket: info.bucket,
    size,
    starts: Array.from({ length: info.buckets }, (_, i) => first + i * size),
    current,
    comparison:
      previous.from >= rawFrom(now)
        ? { current, previous, daily: false }
        : { current: days, previous: before(days), daily: true },
  };
}

type Totals = {
  calls: number;
  errors: number;
  p50Ms: number | null;
  p95Ms: number | null;
};
type PeriodTotals = Totals & {
  sessions: number;
  callers: number;
  counted: McpTotals["counted"];
};
type Stats = {
  totals: PeriodTotals;
  series: Map<number, Totals>;
  tools: Map<
    string,
    Totals & { series: Map<number, number>; harnesses: Map<string, number> }
  >;
  clients: Map<
    string,
    Totals & {
      harness: string;
      version: string;
      toolErrors: Map<string, number>;
    }
  >;
};

const emptyTotals = (): Totals => ({
  calls: 0,
  errors: 0,
  p50Ms: null,
  p95Ms: null,
});
const rateOf = (entry: { calls: number; errors: number }) =>
  entry.calls ? entry.errors / entry.calls : 0;

/** A period's totals from each call: exact percentiles, distinct people. */
async function rawTotals(
  db: Database,
  period: Period,
  harness?: string,
  only?: SQL,
): Promise<PeriodTotals> {
  const result = await db.execute<
    AggregateRow & { sessions: number; callers: number }
  >(sql`
    select ${aggregates()},
      count(distinct ${calls.sessionKey})::int as sessions,
      count(distinct ${calls.callerKey})::int as callers
    from ${calls} where ${inRange(period.from, period.to, harness, only)}`);
  const row = result.rows[0];
  return {
    ...totalsOfRow(row),
    sessions: Number(row?.sessions ?? 0),
    callers: Number(row?.callers ?? 0),
    counted: "distinct",
  };
}

/** One period from each call: exact percentiles, by grouping sets. */
async function rawStats(
  db: Database,
  period: Period,
  size: number,
  harness?: string,
): Promise<Stats> {
  const [result, periodTotals] = await Promise.all([
    db.execute<
      AggregateRow & {
        g: number;
        tool: string | null;
        harness: string | null;
        version: string | null;
        bucket: string | null;
      }
    >(sql`
      select grouping(tool, harness, version, bucket)::int as g, tool, harness,
        version, bucket, ${aggregates(sql`ok`, sql`duration_ms`)}
      from (
        select ${calls.tool} as tool, ${harnessOf} as harness,
          ${versionOf} as version,
          (floor(extract(epoch from ${calls.createdAt}) * 1000 / ${sql.raw(String(size))}) * ${sql.raw(String(size))})::bigint as bucket,
          ${calls.ok} as ok, ${calls.durationMs} as duration_ms
        from ${calls} where ${inRange(period.from, period.to, harness)}
      ) c
      group by grouping sets ((tool), (harness, version), (bucket),
        (tool, bucket), (tool, harness), (harness, version, tool))`),
    rawTotals(db, period, harness),
  ]);
  const stats = emptyStats();
  stats.totals = periodTotals;
  for (const row of result.rows) {
    const totals = totalsOfRow(row);
    const tool = row.tool ?? "";
    switch (Number(row.g)) {
      case 7:
        Object.assign(toolOf(stats, tool), totals);
        break;
      case 9:
        Object.assign(
          clientOf(stats, row.harness ?? "", row.version ?? ""),
          totals,
        );
        break;
      case 14:
        stats.series.set(Number(row.bucket), totals);
        break;
      case 6:
        toolOf(stats, tool).series.set(Number(row.bucket), totals.calls);
        break;
      case 3:
        toolOf(stats, tool).harnesses.set(row.harness ?? "", totals.calls);
        break;
      case 1:
        if (totals.errors)
          clientOf(stats, row.harness ?? "", row.version ?? "").toolErrors.set(
            tool,
            totals.errors,
          );
        break;
    }
  }
  return stats;
}

function emptyStats(): Stats {
  return {
    totals: { ...emptyTotals(), sessions: 0, callers: 0, counted: "distinct" },
    series: new Map(),
    tools: new Map(),
    clients: new Map(),
  };
}
function toolOf(stats: Stats, tool: string) {
  let entry = stats.tools.get(tool);
  if (!entry) {
    entry = { ...emptyTotals(), series: new Map(), harnesses: new Map() };
    stats.tools.set(tool, entry);
  }
  return entry;
}
function clientOf(stats: Stats, harness: string, version: string) {
  const id = clientId(harness, version);
  let entry = stats.clients.get(id);
  if (!entry) {
    entry = { ...emptyTotals(), harness, version, toolErrors: new Map() };
    stats.clients.set(id, entry);
  }
  return entry;
}

/** A period's days: rollup rows, and each call's after the rollups end. */
type DayRows = { period: Period; usage: UsageRow[]; people: CallersRow[] };

/**
 * Whole UTC days (the last one may be today, so far) from the daily
 * rollups through `through`, with the sample calls those leave out (those
 * on the 30 days they fill as of `at`), and from each call after it, as
 * rollup rows. Sample callers are nobody else, so their counts add.
 */
async function dayRows(
  db: Database,
  period: Period,
  through: string | null,
  at: Date,
  harness?: string,
): Promise<DayRows> {
  const rolledEnd = through ? Date.parse(`${through}T00:00:00Z`) + dayMs : 0;
  const split = new Date(
    Math.max(period.from.getTime(), Math.min(rolledEnd, period.to.getTime())),
  );
  const stored = split > period.from;
  const live = split < period.to;
  const [
    storedUsage,
    freshUsage,
    storedPeople,
    freshPeople,
    sampleUsage,
    samplePeople,
  ] = await Promise.all([
    stored
      ? db
          .select()
          .from(mcpUsageDaily)
          .where(
            and(
              gte(mcpUsageDaily.day, dayOf(period.from)),
              lt(mcpUsageDaily.day, dayOf(split)),
              harness ? eq(mcpUsageDaily.harness, harness) : undefined,
            ),
          )
      : [],
    live ? usageRows(db, split, period.to, harness) : [],
    stored
      ? db
          .select()
          .from(mcpCallersDaily)
          .where(
            and(
              gte(mcpCallersDaily.day, dayOf(period.from)),
              lt(mcpCallersDaily.day, dayOf(split)),
              eq(mcpCallersDaily.harness, harness ?? allHarnesses),
            ),
          )
      : [],
    live ? callersRows(db, split, period.to, harness) : [],
    stored ? usageRows(db, period.from, split, harness, sampleCallsAt(at)) : [],
    stored
      ? callersRows(db, period.from, split, harness, sampleCallsAt(at))
      : [],
  ]);
  return {
    period,
    usage: [...storedUsage, ...sampleUsage, ...freshUsage],
    people: [
      ...storedPeople,
      ...[...samplePeople, ...freshPeople].filter(
        (row) => row.harness === (harness ?? allHarnesses),
      ),
    ],
  };
}

/** The days before `to`, a shorter period of the same rows. */
const daysUntil = (rows: DayRows, to: Date): DayRows => ({
  period: { from: rows.period.from, to },
  usage: rows.usage.filter((row) => row.day < dayOf(to)),
  people: rows.people.filter((row) => row.day < dayOf(to)),
});

/**
 * Totals read by day: percentiles from latency buckets, callers the
 * average a day and sessions counted by day.
 */
function dailyTotals({ period, usage, people }: DayRows): PeriodTotals {
  const totals: PeriodTotals = {
    ...emptyTotals(),
    sessions: people.reduce((sum, row) => sum + row.sessions, 0),
    callers: 0,
    counted: "daily",
  };
  const all = emptyHistogram();
  for (const row of usage) {
    totals.calls += row.calls;
    totals.errors += row.errors;
    addHistogram(all, row.latency);
  }
  percentilesOf(totals, all);
  const days = Math.ceil((period.to.getTime() - period.from.getTime()) / dayMs);
  if (days)
    totals.callers = people.reduce((sum, row) => sum + row.callers, 0) / days;
  return totals;
}

/** A period read by day, as `dailyTotals`, with each day, tool and client. */
function dailyStats(rows: DayRows): Stats {
  const stats = emptyStats();
  stats.totals = dailyTotals(rows);
  const byDay = new Map<number, number[]>();
  const byTool = new Map<string, number[]>();
  const byClient = new Map<string, number[]>();
  for (const row of rows.usage) {
    const start = Date.parse(`${row.day}T00:00:00Z`);
    const day = stats.series.get(start) ?? emptyTotals();
    day.calls += row.calls;
    day.errors += row.errors;
    stats.series.set(start, day);
    addHistogram(histogramIn(byDay, start), row.latency);
    const tool = toolOf(stats, row.tool);
    tool.calls += row.calls;
    tool.errors += row.errors;
    tool.series.set(start, (tool.series.get(start) ?? 0) + row.calls);
    tool.harnesses.set(
      row.harness,
      (tool.harnesses.get(row.harness) ?? 0) + row.calls,
    );
    addHistogram(histogramIn(byTool, row.tool), row.latency);
    const client = clientOf(stats, row.harness, row.clientVersion);
    client.calls += row.calls;
    client.errors += row.errors;
    if (row.errors)
      client.toolErrors.set(
        row.tool,
        (client.toolErrors.get(row.tool) ?? 0) + row.errors,
      );
    addHistogram(
      histogramIn(byClient, clientId(row.harness, row.clientVersion)),
      row.latency,
    );
  }
  for (const [start, day] of stats.series) percentilesOf(day, byDay.get(start));
  for (const [name, tool] of stats.tools) percentilesOf(tool, byTool.get(name));
  for (const [id, client] of stats.clients)
    percentilesOf(client, byClient.get(id));
  return stats;
}

function percentilesOf(entry: Totals, histogram: readonly number[] = []) {
  entry.p50Ms = percentileOf(histogram, 0.5);
  entry.p95Ms = percentileOf(histogram, 0.95);
}

function histogramIn<K>(map: Map<K, number[]>, key: K) {
  let histogram = map.get(key);
  if (!histogram) {
    histogram = emptyHistogram();
    map.set(key, histogram);
  }
  return histogram;
}

const totalsFor = (totals: PeriodTotals): McpTotals => ({
  ...totals,
  errorRate: rateOf(totals),
});

/**
 * The first `namesKept` rows that agents named (`named`), and every other
 * row, then the rest summed as one "(other)" row: a script calling made-up
 * names can't grow the tables without end. Rows already "(other)" (from
 * capped rollups) join the rest.
 */
function cap<T>(
  rows: T[],
  isOther: (row: T) => boolean,
  named: (row: T) => boolean,
  merge: (rest: T[]) => T,
) {
  const kept: T[] = [];
  const rest: T[] = [];
  let count = 0;
  for (const row of rows)
    if (isOther(row)) rest.push(row);
    else if (!named(row) || count++ < mcpAnalyticsLimits.namesKept)
      kept.push(row);
    else rest.push(row);
  return rest.length ? [...kept, merge(rest)] : kept;
}

/** Rows summed, with no percentiles: they can't be added up. */
function otherOf(rows: { calls: number; errors: number }[]) {
  const calls = rows.reduce((sum, row) => sum + row.calls, 0);
  const errors = rows.reduce((sum, row) => sum + row.errors, 0);
  return {
    calls,
    errors,
    errorRate: rateOf({ calls, errors }),
    p50Ms: null,
    p95Ms: null,
  };
}

/** A logged call's error type; one from before PRD 113 has only its code. */
const errorTypeOfRow = (type: string | null, code: string | null) =>
  mcpErrorTypeSchema
    .catch("tool_error")
    .parse(type ?? errorTypeOf({ code: code ?? "" }));

type ReportOptions = {
  now: () => Date;
  // Whether a tool by this name exists now.
  isTool: (name: string) => boolean;
};

export function createReport(db: Database, options: ReportOptions) {
  const { now } = options;

  /** The last error of each tool in a period, from the calls still kept. */
  async function lastErrors(period: Period, at: Date, harness?: string) {
    const rows = await db
      .selectDistinctOn([calls.tool], {
        tool: calls.tool,
        type: calls.errorType,
        code: calls.errorCode,
        message: calls.errorMessage,
        at: calls.createdAt,
      })
      .from(calls)
      .where(
        and(
          inRange(kept(period.from, at), period.to, harness),
          eq(calls.ok, false),
        ),
      )
      .orderBy(calls.tool, desc(calls.createdAt));
    return new Map(rows.map((row) => [row.tool, row]));
  }

  /** When each client was last seen, from the calls still kept. */
  async function lastSeen(period: Period, at: Date, harness?: string) {
    const rows = await db
      .select({
        harness: harnessOf,
        version: versionOf,
        last: sql<Date>`max(${calls.createdAt})`,
      })
      .from(calls)
      .where(inRange(kept(period.from, at), period.to, harness))
      .groupBy(sql`1`, sql`2`);
    return new Map(
      rows.map((row) => [clientId(row.harness, row.version), row.last]),
    );
  }

  /**
   * tools/list, server/discover and initialize, per client, on the period's
   * days: they're counted by day, so from the start of its first. Sample
   * sessions list as their clients would; nothing stores those.
   */
  async function lists(period: Period, at: Date, harness?: string) {
    const [stored, samples] = await Promise.all([
      storedLists(period, harness),
      db
        .select({
          harness: harnessOf,
          version: versionOf,
          sessions: sql<number>`count(distinct ${calls.sessionKey})::int`,
        })
        .from(calls)
        .where(
          inRange(
            startOfDay(period.from),
            period.to,
            harness,
            sampleCallsAt(at),
          ),
        )
        .groupBy(sql`1`, sql`2`),
    ]);
    return [
      ...stored,
      ...samples.map((row) => ({
        harness: row.harness,
        version: row.version,
        count: Number(row.sessions) * sampleListingsPerSession(row.harness),
      })),
    ];
  }

  function storedLists(period: Period, harness?: string) {
    return db
      .select({
        harness: mcpListCounts.harness,
        version: mcpListCounts.clientVersion,
        count: sql<number>`sum(${mcpListCounts.count})::int`,
      })
      .from(mcpListCounts)
      .where(
        and(
          gte(mcpListCounts.day, dayOf(period.from)),
          sql`${mcpListCounts.day} <= ${dayOf(period.to)}`,
          harness ? eq(mcpListCounts.harness, harness) : undefined,
        ),
      )
      .groupBy(mcpListCounts.harness, mcpListCounts.clientVersion);
  }

  /** The busiest harnesses in a period, for the filter. */
  async function harnessesIn(period: Period, at: Date) {
    const rollups = period.from < rawFrom(at);
    const limit = mcpAnalyticsLimits.namesKept;
    const [live, stored] = await Promise.all([
      // Days rolled up leave out the sample calls, so those are read here.
      db
        .select({ harness: harnessOf })
        .from(calls)
        .where(
          rollups
            ? sql`(${inRange(startOfDay(at), period.to)}) or (${inRange(period.from, period.to, undefined, sampleCallsAt(at))})`
            : inRange(period.from, period.to),
        )
        .groupBy(sql`1`)
        .orderBy(sql`count(*) desc`)
        .limit(limit),
      rollups
        ? db
            .select({ harness: mcpUsageDaily.harness })
            .from(mcpUsageDaily)
            .where(gte(mcpUsageDaily.day, dayOf(period.from)))
            .groupBy(mcpUsageDaily.harness)
            .orderBy(sql`sum(${mcpUsageDaily.calls}) desc`)
            .limit(limit)
        : Promise.resolve([]),
    ]);
    return [...new Set([...live, ...stored].map((row) => row.harness))]
      .slice(0, limit)
      .sort((a, b) => a.localeCompare(b));
  }

  return {
    async usage(query: McpUsageQuery): Promise<McpUsage> {
      const at = now();
      const window = windowOf(query.range, at);
      const { comparison } = window;
      const harness = query.harness;
      // Older than the call log keeps, the range is read by day.
      const byDay = window.current.from < rawFrom(at);
      const through =
        byDay || comparison.daily ? await rolledThrough(db) : null;
      const days = byDay
        ? dayRows(db, window.current, through, at, harness)
        : null;
      const totalsOf = (period: Period) =>
        dayRows(db, period, through, at, harness).then(dailyTotals);
      // Samples reach only as far as the last hourly top-up, so 50 minutes
      // after one the range has 50 minutes fewer of them than it will. From
      // each call, the period before counts its samples only as far, one
      // period earlier, so like meets like.
      const previousOf = async (period: Period) => {
        if (comparison.daily) return totalsOf(period);
        const reach = await sampleActivityReach(db);
        const shift = comparison.current.to.getTime() - period.to.getTime();
        return rawTotals(
          db,
          period,
          harness,
          reach
            ? or(
                realCalls,
                lt(calls.createdAt, new Date(reach.getTime() - shift)),
              )
            : undefined,
        );
      };
      const [
        stats,
        compared,
        previous,
        errors,
        seen,
        listed,
        harnesses,
        samples,
      ] = await Promise.all([
        days
          ? days.then(dailyStats)
          : rawStats(db, window.current, window.size, harness),
        // From each call, the range's own totals are the comparison's; by
        // day, its whole days are, from the rows already read if it was.
        !comparison.daily
          ? null
          : days
            ? days.then((rows) =>
                dailyTotals(daysUntil(rows, comparison.current.to)),
              )
            : totalsOf(comparison.current),
        previousOf(comparison.previous),
        lastErrors(window.current, at, harness),
        lastSeen(window.current, at, harness),
        lists(window.current, at, harness),
        harnessesIn(window.current, at),
        db
          .select({ calls: sql<number>`count(*)::int` })
          .from(calls)
          .where(
            inRange(
              window.current.from,
              window.current.to,
              harness,
              sampleCallsAt(at),
            ),
          ),
      ]);
      const tools = cap(
        [...stats.tools.entries()]
          .sort(([a, x], [b, y]) => busiest([a, x.calls], [b, y.calls]))
          .map(([tool, entry]): McpToolUsage => {
            const last = errors.get(tool);
            const top = [...entry.harnesses].sort(busiest)[0];
            return {
              tool,
              known: options.isTool(tool),
              calls: entry.calls,
              errors: entry.errors,
              errorRate: rateOf(entry),
              p50Ms: entry.p50Ms,
              p95Ms: entry.p95Ms,
              topHarness: top?.[0] ?? null,
              lastError: last
                ? {
                    type: errorTypeOfRow(last.type, last.code),
                    message: last.message,
                    at: last.at.toISOString(),
                  }
                : null,
              series: window.starts.map(
                (start) => entry.series.get(start) ?? 0,
              ),
            };
          }),
        (tool) => tool.tool === mcpOtherName,
        (tool) => !tool.known,
        (rest) => ({
          ...otherOf(rest),
          tool: mcpOtherName,
          known: false,
          topHarness: null,
          lastError: null,
          series: window.starts.map((_, index) =>
            rest.reduce((sum, tool) => sum + (tool.series[index] ?? 0), 0),
          ),
        }),
      );
      // Clients that only listed tools count too.
      const listCounts = new Map<string, number>();
      for (const row of listed) {
        clientOf(stats, row.harness, row.version);
        const id = clientId(row.harness, row.version);
        listCounts.set(id, (listCounts.get(id) ?? 0) + Number(row.count));
      }
      const clients = cap(
        [...stats.clients.values()]
          .map((entry): McpClientUsage => {
            const id = clientId(entry.harness, entry.version);
            const failing = [...entry.toolErrors].sort(busiest)[0];
            const last = seen.get(id);
            return {
              harness: entry.harness,
              clientVersion: entry.version || null,
              calls: entry.calls,
              errors: entry.errors,
              errorRate: rateOf(entry),
              p50Ms: entry.p50Ms,
              p95Ms: entry.p95Ms,
              lists: listCounts.get(id) ?? 0,
              failingTool: failing
                ? { tool: failing[0], errors: failing[1] }
                : null,
              lastSeen: last ? new Date(last).toISOString() : null,
            };
          })
          .sort(
            (a, b) =>
              b.calls - a.calls ||
              b.lists - a.lists ||
              a.harness.localeCompare(b.harness) ||
              (a.clientVersion ?? "").localeCompare(b.clientVersion ?? ""),
          ),
        (client) => client.harness === mcpOtherName,
        () => true,
        (rest) => ({
          ...otherOf(rest),
          harness: mcpOtherName,
          clientVersion: null,
          lists: rest.reduce((sum, client) => sum + client.lists, 0),
          failingTool: null,
          lastSeen:
            rest
              .map((client) => client.lastSeen)
              .filter((seenAt): seenAt is string => seenAt !== null)
              .sort()
              .at(-1) ?? null,
        }),
      );
      return {
        range: query.range,
        harness: harness ?? null,
        from: window.current.from.toISOString(),
        to: window.current.to.toISOString(),
        bucket: window.bucket,
        totals: totalsFor(stats.totals),
        comparison: {
          from: comparison.current.from.toISOString(),
          to: comparison.current.to.toISOString(),
          current: totalsFor(compared ?? stats.totals),
          previous: totalsFor(previous),
        },
        series: window.starts.map((start) => {
          const bucket = stats.series.get(start);
          return {
            at: new Date(start).toISOString(),
            calls: bucket?.calls ?? 0,
            errors: bucket?.errors ?? 0,
            p95Ms: bucket?.p95Ms ?? null,
          };
        }),
        tools,
        clients,
        harnesses,
        sampleCalls: Number(samples[0]?.calls ?? 0),
      };
    },

    /** One tool's drawer: its errors, slowest calls, harnesses and parameters. */
    async tool(name: string, query: McpUsageQuery): Promise<McpToolDetail> {
      const at = now();
      const window = windowOf(query.range, at);
      const where = and(
        inRange(
          kept(window.current.from, at),
          window.current.to,
          query.harness,
        ),
        eq(calls.tool, name),
      );
      const [
        totals,
        failures,
        slowest,
        harnesses,
        parameters,
        samples,
        intents,
      ] = await Promise.all([
        db
          .select({ calls: sql<number>`count(*)::int` })
          .from(calls)
          .where(where),
        db
          .select({
            type: calls.errorType,
            code: calls.errorCode,
            count: sql<number>`count(*)::int`,
            lastAt: sql<Date>`max(${calls.createdAt})`,
            lastMessage: sql<
              string | null
            >`(array_agg(${calls.errorMessage} order by ${calls.createdAt} desc))[1]`,
          })
          .from(calls)
          .where(and(where, eq(calls.ok, false)))
          .groupBy(calls.errorType, calls.errorCode),
        db
          .select()
          .from(calls)
          .where(where)
          .orderBy(desc(calls.durationMs), desc(calls.createdAt))
          .limit(mcpAnalyticsLimits.slowestCalls),
        db
          .select({
            harness: harnessOf,
            calls: sql<number>`count(*)::int`,
          })
          .from(calls)
          .where(where)
          .groupBy(sql`1`)
          .orderBy(sql`2 desc`, sql`1`),
        db.execute<{ key: string; calls: number }>(sql`
            select key, count(*)::int as calls
            from ${calls}, unnest(${calls.argKeys}) as key
            where ${where}
            group by key order by 2 desc, 1 limit 30`),
        db
          .select()
          .from(calls)
          .where(and(where, isNotNull(calls.arguments)))
          .orderBy(desc(calls.createdAt))
          .limit(10),
        intentRows(where),
      ]);
      // Old calls (a code, no type) join the type their code gives.
      const errors = new Map<
        McpErrorType,
        { count: number; lastAt: Date; lastMessage: string | null }
      >();
      for (const row of failures) {
        const type = errorTypeOfRow(row.type, row.code);
        const lastAt = new Date(row.lastAt);
        const known = errors.get(type);
        errors.set(type, {
          count: (known?.count ?? 0) + Number(row.count),
          ...(known && known.lastAt > lastAt
            ? { lastAt: known.lastAt, lastMessage: known.lastMessage }
            : { lastAt, lastMessage: row.lastMessage }),
        });
      }
      return {
        tool: name,
        known: options.isTool(name),
        range: query.range,
        days: Math.min(
          mcpRangeInfo[query.range].bucket === "hour"
            ? 1
            : mcpRangeInfo[query.range].buckets,
          mcpAnalyticsLimits.rawDays,
        ),
        calls: Number(totals[0]?.calls ?? 0),
        errors: [...errors.entries()]
          .sort(([, a], [, b]) => b.count - a.count)
          .map(([type, error]) => ({
            type,
            count: error.count,
            lastMessage: error.lastMessage,
            lastAt: error.lastAt.toISOString(),
          })),
        slowest: slowest.map(callOf),
        harnesses: harnesses.map((row) => ({
          harness: row.harness,
          calls: Number(row.calls),
        })),
        parameters: parameters.rows.map((row) => ({
          key: row.key,
          calls: Number(row.calls),
        })),
        samples: samples.map(callOf),
        intents: intentClusters(intents, mcpAnalyticsLimits.toolIntents),
      };
    },

    /**
     * What agents said the person was doing (part B): the newest calls'
     * intents in the range, worded alike counted together. Read from each
     * call, so 90 days shows the 30 the log keeps.
     */
    async intents(query: McpUsageQuery): Promise<McpIntentList> {
      const at = now();
      const window = windowOf(query.range, at);
      const from = kept(window.current.from, at);
      const where = inRange(from, window.current.to, query.harness);
      const [[totals], rows] = await Promise.all([
        db
          .select({
            calls: sql<number>`count(*)::int`,
            withIntent: sql<number>`(count(*) filter (where ${calls.intent} is not null))::int`,
          })
          .from(calls)
          .where(where),
        intentRows(where),
      ]);
      return {
        range: query.range,
        days: Math.min(
          Math.ceil((window.current.to.getTime() - from.getTime()) / dayMs),
          mcpAnalyticsLimits.rawDays,
        ),
        calls: Number(totals?.calls ?? 0),
        withIntent: Number(totals?.withIntent ?? 0),
        read: rows.length,
        clusters: intentClusters(rows, mcpAnalyticsLimits.intentClusters),
      };
    },

    /**
     * Recent agent sessions in a range, newest first: picked from the
     * newest few thousand calls (through the created index), then only
     * theirs are added up, so a busy log isn't grouped whole.
     */
    async sessions(query: McpSessionQuery): Promise<McpSessionList> {
      const at = now();
      const window = windowOf(query.range, at);
      const from = kept(window.current.from, at);
      const range = inRange(from, window.current.to, query.harness);
      const picked = await db.execute<{ key: string }>(sql`
        select key from (
          select ${calls.sessionKey} as key, ${calls.createdAt} as at
          from ${calls}
          where ${range} and ${calls.sessionKey} is not null${
            query.tool ? sql` and ${calls.tool} = ${query.tool}` : sql``
          }
          order by ${calls.createdAt} desc
          limit ${recentCallsMax}
        ) recent
        group by key order by max(at) desc
        limit ${mcpAnalyticsLimits.sessionsPageSize}`);
      const keys = picked.rows.map((row) => row.key);
      return {
        days: Math.min(
          Math.ceil((window.current.to.getTime() - from.getTime()) / dayMs),
          mcpAnalyticsLimits.rawDays,
        ),
        sessions: keys.length
          ? await sessionRows(
              and(range, inArray(calls.sessionKey, keys)),
              keys.length,
            )
          : [],
      };
    },

    /** One session's calls, in order. */
    async session(key: string): Promise<McpSessionDetail | null> {
      const [[session], rows] = await Promise.all([
        sessionRows(eq(calls.sessionKey, key), 1),
        db
          .select()
          .from(calls)
          .where(eq(calls.sessionKey, key))
          .orderBy(asc(calls.createdAt), asc(calls.id))
          .limit(mcpAnalyticsLimits.sessionCallsMax),
      ]);
      if (!session) return null;
      return { session, calls: rows.map(callOf) };
    },
  };

  /** The newest calls with an intent, as many as a report clusters. */
  async function intentRows(where: SQL | undefined) {
    const rows = await db
      .select({
        id: calls.id,
        intent: calls.intent,
        tool: calls.tool,
        sessionKey: calls.sessionKey,
        at: calls.createdAt,
      })
      .from(calls)
      .where(and(where, isNotNull(calls.intent)))
      .orderBy(desc(calls.createdAt))
      .limit(mcpAnalyticsLimits.intentsRead);
    return rows.flatMap(({ id, intent, ...row }) =>
      intent ? [{ ...row, intent, sample: isSampleData(id) }] : [],
    );
  }

  async function sessionRows(
    where: SQL | undefined,
    limit: number,
  ): Promise<McpSession[]> {
    const rows = await db
      .select({
        key: sql<string>`${calls.sessionKey}`,
        startedAt: sql<Date>`min(${calls.createdAt})`,
        endedAt: sql<Date>`max(${calls.createdAt})`,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`(count(*) filter (where not ${calls.ok}))::int`,
        tools: sql<string[]>`array_agg(distinct ${calls.tool})`,
        harness: sql<
          string | null
        >`(array_agg(${calls.harness} order by ${calls.createdAt} desc))[1]`,
        version: sql<
          string | null
        >`(array_agg(${calls.clientVersion} order by ${calls.createdAt} desc))[1]`,
        userId: sql<
          string | null
        >`(array_agg(${calls.userId} order by ${calls.createdAt} desc))[1]`,
        callerKey: sql<
          string | null
        >`(array_agg(${calls.callerKey} order by ${calls.createdAt} desc))[1]`,
        // The first intent the agent gave in it.
        intent: sql<
          string | null
        >`(array_agg(${calls.intent} order by ${calls.createdAt}) filter (where ${calls.intent} is not null))[1]`,
      })
      .from(calls)
      .where(where)
      .groupBy(calls.sessionKey)
      .orderBy(sql`max(${calls.createdAt}) desc`)
      .limit(limit);
    const ids = [
      ...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : []))),
    ];
    const users = ids.length
      ? await db
          .select({
            id: schema.user.id,
            name: schema.user.name,
            email: schema.user.email,
          })
          .from(schema.user)
          .where(inArray(schema.user.id, ids))
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return rows.map((row) => ({
      key: row.key,
      harness: row.harness,
      clientVersion: row.version,
      // A sample session's caller is a sample person (samples.ts).
      user:
        (row.userId && byId.get(row.userId)) || sampleCallerOf(row.callerKey),
      explicit: row.key.startsWith("c:"),
      startedAt: new Date(row.startedAt).toISOString(),
      endedAt: new Date(row.endedAt).toISOString(),
      calls: Number(row.calls),
      errors: Number(row.errors),
      tools: [...(row.tools ?? [])].sort(),
      intent: row.intent,
    }));
  }
}

function callOf(row: typeof calls.$inferSelect): McpCall {
  return {
    id: row.id,
    tool: row.tool,
    at: row.createdAt.toISOString(),
    ok: row.ok,
    durationMs: row.durationMs,
    errorType: row.ok ? null : errorTypeOfRow(row.errorType, row.errorCode),
    errorMessage: row.errorMessage,
    harness: row.harness,
    clientVersion: row.clientVersion,
    source: row.source,
    sessionKey: row.sessionKey,
    argKeys: row.argKeys ?? [],
    arguments: row.arguments,
    response: row.response,
    intent: row.intent,
  };
}
