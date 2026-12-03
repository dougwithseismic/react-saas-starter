/*
 * Daily rollups (PRD 113): each finished UTC day's calls per tool, harness
 * and client version (calls, errors, p50, p95 and a latency histogram), and
 * how many callers and sessions each harness had, kept 13 months so the
 * trend outlives the call log's 30-day prune. They hold counts, never who
 * called. The hourly upkeep (modules/agent-tools/prune.ts) rolls up before
 * it deletes; nothing in a request does. Days are UTC. Sample calls
 * (samples.ts) are never rolled up, so removing them leaves every rollup
 * true; reports read them from the call log.
 */
import {
  mcpAnalyticsLimits,
  mcpOtherName,
  unknownHarness,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  lt,
  min,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import {
  addHistogram,
  bucketSql,
  emptyHistogram,
  percentileOf,
} from "./histogram.js";
import { realCalls } from "./samples.js";

export const dayMs = 86_400_000;
const {
  agentToolCalls: calls,
  mcpUsageDaily,
  mcpCallersDaily,
  mcpListCounts,
} = schema;

/** "2026-12-02" for the UTC day `at` falls on. */
export const dayOf = (at: Date | number) =>
  new Date(at).toISOString().slice(0, 10);
export const startOfDay = (at: Date | number) =>
  new Date(Math.floor(new Date(at).getTime() / dayMs) * dayMs);

export type UsageRow = typeof mcpUsageDaily.$inferSelect;
export type CallersRow = typeof mcpCallersDaily.$inferSelect;
type ListRow = typeof mcpListCounts.$inferSelect;
/** One client: a harness and the version it sent. */
export const clientId = (harness: string, version: string) =>
  `${harness}\n${version}`;
/** Busiest first, then by name. */
export const busiest = ([a, x]: [string, number], [b, y]: [string, number]) =>
  y - x || a.localeCompare(b);
/** The callers row that counts every harness at once. */
export const allHarnesses = "";

// Old rows (before PRD 113) have no harness or version.
export const harnessOf = sql<string>`coalesce(${calls.harness}, ${unknownHarness})`;
export const versionOf = sql<string>`coalesce(${calls.clientVersion}, '')`;
const dayColumn = sql<string>`to_char(${calls.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
/** Calls, failures and the median and 95th percentile time, in SQL. */
export const aggregates = (
  ok: SQL = sql`${calls.ok}`,
  duration: SQL = sql`${calls.durationMs}`,
) => sql`count(*)::int as calls,
  (count(*) filter (where not ${ok}))::int as errors,
  percentile_cont(0.5) within group (order by ${duration}) as p50,
  percentile_cont(0.95) within group (order by ${duration}) as p95`;
export type AggregateRow = {
  calls: number;
  errors: number;
  p50: number | null;
  p95: number | null;
};
const rounded = (value: unknown) =>
  value === null || value === undefined ? null : Math.round(Number(value));
/** An `aggregates` row as numbers. */
export const totalsOfRow = (row?: AggregateRow) => ({
  calls: Number(row?.calls ?? 0),
  errors: Number(row?.errors ?? 0),
  p50Ms: rounded(row?.p50),
  p95Ms: rounded(row?.p95),
});

/**
 * Calls from `from` up to `to`, from one harness if given, and only those
 * `only` picks (the real ones, or the samples) if given.
 */
export const inRange = (from: Date, to: Date, harness?: string, only?: SQL) =>
  sql`${calls.createdAt} >= ${from} and ${calls.createdAt} < ${to}${
    harness ? sql` and ${harnessOf} = ${harness}` : sql``
  }${only ? sql` and ${only}` : sql``}`;

/** The call log between two times, shaped as daily rollup rows. */
export async function usageRows(
  db: Database,
  from: Date,
  to: Date,
  harness?: string,
  only?: SQL,
): Promise<UsageRow[]> {
  const where = inRange(from, to, harness, only);
  const [totals, buckets] = await Promise.all([
    db.execute<
      AggregateRow & {
        day: string;
        tool: string;
        harness: string;
        version: string;
      }
    >(sql`
      select ${dayColumn} as day, ${calls.tool} as tool, ${harnessOf} as harness,
        ${versionOf} as version, ${aggregates()}
      from ${calls} where ${where}
      group by 1, 2, 3, 4`),
    db.execute<{
      day: string;
      tool: string;
      harness: string;
      version: string;
      bucket: number;
      count: number;
    }>(sql`
      select ${dayColumn} as day, ${calls.tool} as tool, ${harnessOf} as harness,
        ${versionOf} as version, ${bucketSql(sql`${calls.durationMs}`)} as bucket,
        count(*)::int as count
      from ${calls} where ${where}
      group by 1, 2, 3, 4, 5`),
  ]);
  const key = (row: {
    day: string;
    tool: string;
    harness: string;
    version: string;
  }) => `${row.day}\n${row.tool}\n${row.harness}\n${row.version}`;
  const histograms = new Map<string, number[]>();
  for (const row of buckets.rows) {
    const id = key(row);
    const histogram = histograms.get(id) ?? emptyHistogram();
    histogram[Number(row.bucket)] = Number(row.count);
    histograms.set(id, histogram);
  }
  return totals.rows.map((row) => {
    const totals = totalsOfRow(row);
    return {
      day: row.day,
      tool: row.tool,
      harness: row.harness,
      clientVersion: row.version,
      ...totals,
      p50Ms: totals.p50Ms ?? 0,
      p95Ms: totals.p95Ms ?? 0,
      latency: histograms.get(key(row)) ?? emptyHistogram(),
    };
  });
}

/**
 * How many callers and agent sessions each day had between two times, per
 * harness and (harness "") across them all.
 */
export async function callersRows(
  db: Database,
  from: Date,
  to: Date,
  harness?: string,
  only?: SQL,
): Promise<CallersRow[]> {
  const result = await db.execute<{
    day: string;
    harness: string | null;
    callers: number;
    sessions: number;
  }>(sql`
    select day, case when grouping(harness) = 1 then ${allHarnesses} else harness end as harness,
      count(distinct caller)::int as callers, count(distinct session)::int as sessions
    from (
      select ${dayColumn} as day, ${harnessOf} as harness,
        ${calls.callerKey} as caller, ${calls.sessionKey} as session
      from ${calls} where ${inRange(from, to, harness, only)}
    ) c
    group by grouping sets ((day, harness), (day))`);
  return result.rows.map((row) => ({
    day: row.day,
    harness: row.harness ?? allHarnesses,
    callers: Number(row.callers),
    sessions: Number(row.sessions),
  }));
}

/** The busiest `namesKept` names, by summed weight; null if no more. */
function keptOf(weights: Iterable<[string, number]>) {
  const totals = new Map<string, number>();
  for (const [name, weight] of weights)
    totals.set(name, (totals.get(name) ?? 0) + weight);
  if (totals.size <= mcpAnalyticsLimits.namesKept) return null;
  return new Set(
    [...totals]
      .sort(busiest)
      .slice(0, mcpAnalyticsLimits.namesKept)
      .map(([name]) => name),
  );
}

/**
 * A day's clients past its busiest 100 (by calls and listings), decided
 * once for its usage, callers and list counts: each is renamed "(other)"
 * under its harness if that harness keeps a client, else harness "(other)".
 * Rows already "(other)" don't take one of the 100. Null when the day has
 * no more than 100.
 */
function clientsCap(usage: UsageRow[], lists: ListRow[] = []) {
  const weights = (rows: (UsageRow | ListRow)[]) =>
    rows.flatMap((row): [string, number][] =>
      row.harness === mcpOtherName || row.clientVersion === mcpOtherName
        ? []
        : [
            [
              clientId(row.harness, row.clientVersion),
              "calls" in row ? row.calls : row.count,
            ],
          ],
    );
  const kept = keptOf([...weights(usage), ...weights(lists)]);
  if (!kept) return null;
  const harnesses = new Set(
    [...usage, ...lists]
      .filter((row) => kept.has(clientId(row.harness, row.clientVersion)))
      .map((row) => row.harness),
  );
  return {
    harnesses,
    rename: (harness: string, version: string): [string, string] =>
      kept.has(clientId(harness, version))
        ? [harness, version]
        : harnesses.has(harness)
          ? [harness, mcpOtherName]
          : [mcpOtherName, ""],
  };
}
type ClientsCap = ReturnType<typeof clientsCap>;

/**
 * A day's usage rows with its names capped: tool names no tool has past the
 * day's busiest 100 roll into "(other)", and so do clients (`clientsCap`).
 * Rows that merge take their percentiles from the merged latency buckets.
 */
export function capUsage(
  rows: UsageRow[],
  isTool: (name: string) => boolean,
  clients: ClientsCap = clientsCap(rows),
): UsageRow[] {
  const tools = keptOf(
    rows.flatMap((row): [string, number][] =>
      isTool(row.tool) ? [] : [[row.tool, row.calls]],
    ),
  );
  if (!tools && !clients) return rows;
  const merged = new Map<string, UsageRow>();
  for (const row of rows) {
    const tool =
      tools && !isTool(row.tool) && !tools.has(row.tool)
        ? mcpOtherName
        : row.tool;
    const [harness, clientVersion] = clients
      ? clients.rename(row.harness, row.clientVersion)
      : [row.harness, row.clientVersion];
    const id = `${tool}\n${clientId(harness, clientVersion)}`;
    const known = merged.get(id);
    if (!known) {
      merged.set(id, { ...row, tool, harness, clientVersion });
      continue;
    }
    const latency = addHistogram([...known.latency], row.latency);
    merged.set(id, {
      ...known,
      calls: known.calls + row.calls,
      errors: known.errors + row.errors,
      p50Ms: percentileOf(latency, 0.5) ?? 0,
      p95Ms: percentileOf(latency, 0.95) ?? 0,
      latency,
    });
  }
  return [...merged.values()];
}

/** A day's callers rows with the harnesses `clientsCap` drops summed. */
function capCallers(rows: CallersRow[], clients: ClientsCap): CallersRow[] {
  if (!clients) return rows;
  const kept = (row: CallersRow) =>
    row.harness === allHarnesses || clients.harnesses.has(row.harness);
  const dropped = rows.filter((row) => !kept(row));
  if (!dropped.length) return rows;
  return [
    ...rows.filter(kept),
    {
      day: dropped[0]?.day ?? "",
      harness: mcpOtherName,
      callers: dropped.reduce((sum, row) => sum + row.callers, 0),
      sessions: dropped.reduce((sum, row) => sum + row.sessions, 0),
    },
  ];
}

/** A day's list counts renamed as `clientsCap` says, and summed. */
function capLists(rows: ListRow[], clients: NonNullable<ClientsCap>) {
  const merged = new Map<string, ListRow>();
  for (const row of rows) {
    const [harness, clientVersion] = clients.rename(
      row.harness,
      row.clientVersion,
    );
    const id = `${clientId(harness, clientVersion)}\n${row.method}`;
    const known = merged.get(id);
    merged.set(id, {
      ...row,
      harness,
      clientVersion,
      count: (known?.count ?? 0) + row.count,
    });
  }
  return [...merged.values()];
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
// Told when a day's list counts are locked, before they're changed: a seam
// for tests.
type WhileLocked = (day: string) => Promise<void> | void;

/**
 * A day's list counts, locked until the transaction ends: a listing flush
 * adding to one waits, so nothing is added to a row while it's folded.
 */
const lockLists = (tx: Transaction, day: string) =>
  tx
    .select()
    .from(mcpListCounts)
    .where(eq(mcpListCounts.day, day))
    .orderBy(
      mcpListCounts.harness,
      mcpListCounts.clientVersion,
      mcpListCounts.method,
    )
    .for("update");

/**
 * Folds the locked list counts of clients past the day's 100 into
 * "(other)": deletes exactly those rows and adds what they held to the
 * "(other)" rows, so a count a flush adds meanwhile is never lost (a row
 * added after the lock isn't touched; one added to a row deleted here
 * lands as a new row, which a later upkeep folds).
 */
async function foldLists(
  tx: Transaction,
  day: string,
  lists: ListRow[],
  clients: NonNullable<ClientsCap>,
) {
  const moved = lists.filter((row) => {
    const [harness, version] = clients.rename(row.harness, row.clientVersion);
    return harness !== row.harness || version !== row.clientVersion;
  });
  const gone: ListRow[] = [];
  for (let at = 0; at < moved.length; at += 500) {
    const keys = moved
      .slice(at, at + 500)
      .map((row) => sql`(${row.harness}, ${row.clientVersion}, ${row.method})`);
    gone.push(
      ...(await tx
        .delete(mcpListCounts)
        .where(
          and(
            eq(mcpListCounts.day, day),
            sql`(${mcpListCounts.harness}, ${mcpListCounts.clientVersion}, ${mcpListCounts.method}) in (${sql.join(keys, sql`, `)})`,
          ),
        )
        .returning()),
    );
  }
  const folded = capLists(gone, clients);
  for (let at = 0; at < folded.length; at += 500)
    await tx
      .insert(mcpListCounts)
      .values(folded.slice(at, at + 500))
      .onConflictDoUpdate({
        target: [
          mcpListCounts.day,
          mcpListCounts.harness,
          mcpListCounts.clientVersion,
          mcpListCounts.method,
        ],
        set: { count: sql`${mcpListCounts.count} + excluded.count` },
      });
}

/**
 * Writes one finished day's rollups whole, in one transaction, which locks
 * the day's list counts before it reads them.
 */
async function rollDay(
  db: Database,
  day: string,
  isTool: (name: string) => boolean,
  whileLocked?: WhileLocked,
) {
  const from = new Date(`${day}T00:00:00Z`);
  const to = new Date(from.getTime() + dayMs);
  const [usage, people] = await Promise.all([
    usageRows(db, from, to, undefined, realCalls),
    callersRows(db, from, to, undefined, realCalls),
  ]);
  await db.transaction(async (tx) => {
    const lists = await lockLists(tx, day);
    await whileLocked?.(day);
    const clients = clientsCap(usage, lists);
    const usageCapped = capUsage(usage, isTool, clients);
    await tx.delete(mcpUsageDaily).where(eq(mcpUsageDaily.day, day));
    for (let at = 0; at < usageCapped.length; at += 500)
      await tx.insert(mcpUsageDaily).values(usageCapped.slice(at, at + 500));
    await tx.delete(mcpCallersDaily).where(eq(mcpCallersDaily.day, day));
    if (people.length)
      await tx.insert(mcpCallersDaily).values(capCallers(people, clients));
    // List counts only change when they're capped.
    if (clients && lists.length) await foldLists(tx, day, lists, clients);
  });
}

/**
 * A day whose list counts alone name more clients than a day keeps (made-up
 * names in handshakes, with no calls to roll up): its lists capped, by the
 * day's rollups and listings, whatever its age. Reads and folds them in one
 * transaction, with them locked.
 */
async function capListDay(
  db: Database,
  day: string,
  whileLocked?: WhileLocked,
) {
  await db.transaction(async (tx) => {
    const lists = await lockLists(tx, day);
    await whileLocked?.(day);
    const usage = await tx
      .select()
      .from(mcpUsageDaily)
      .where(eq(mcpUsageDaily.day, day));
    const clients = clientsCap(usage, lists);
    if (clients) await foldLists(tx, day, lists, clients);
  });
}

type RollUpOptions = {
  // Rolls every finished day from here up again, not just the last two (a
  // seed or a restore). Days the prune has started on are never redone.
  from?: Date;
  // Whether a tool has this name; other names are capped a day.
  isTool?: (name: string) => boolean;
  whileListsLocked?: WhileLocked;
};

/**
 * Writes the rollups of every finished day that has calls and none yet,
 * and again of the last two finished days, which may have had calls land
 * late (one in flight at midnight, or from a server whose clock runs
 * behind). A day at a time, oldest first, each in its own transaction, so
 * the first run after a deploy never holds one long. Then caps the list
 * counts of any finished day that names more than 100 clients without
 * calls to roll up. Returns the days.
 */
export async function rollUp(
  db: Database,
  now: Date,
  options: RollUpOptions = {},
) {
  const today = startOfDay(now);
  const isTool = options.isTool ?? (() => true);
  const days = await callDays(db, today, options.from);
  for (const day of days)
    await rollDay(db, day, isTool, options.whileListsLocked);
  // Finished days whose listings name more clients than a day keeps,
  // besides those already capped ("(other)").
  const crowded = await db.execute<{ day: string }>(sql`
    select ${mcpListCounts.day}::text as day from ${mcpListCounts}
    where ${mcpListCounts.day} < ${dayOf(today)}::date
      and ${mcpListCounts.harness} <> ${mcpOtherName}
      and ${mcpListCounts.clientVersion} <> ${mcpOtherName}
    group by 1
    having count(distinct (${mcpListCounts.harness}, ${mcpListCounts.clientVersion})) > ${mcpAnalyticsLimits.namesKept}
    order by 1`);
  for (const { day } of crowded.rows)
    await capListDay(db, day, options.whileListsLocked);
  return [...new Set([...days, ...crowded.rows.map((row) => row.day)])];
}

/**
 * Finished days with calls to roll up (sample calls aside): new ones, and
 * the last two again.
 */
async function callDays(db: Database, today: Date, asked?: Date) {
  const [oldest] = await db
    .select({ at: min(calls.createdAt) })
    .from(calls)
    .where(realCalls);
  if (!oldest?.at) return [];
  const from = startOfDay(oldest.at);
  if (from >= today) return [];
  // The oldest day still whole in the log.
  const whole = new Date(
    startOfDay(today.getTime() - mcpAnalyticsLimits.rawDays * dayMs).getTime() +
      dayMs,
  );
  const first = asked ?? new Date(today.getTime() - 2 * dayMs);
  const again = startOfDay(first > whole ? first : whole);
  // Days as UTC timestamps, whatever the connection's time zone.
  const due = await db.execute<{ day: string }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day
    from generate_series(${dayOf(from)}::date, ${dayOf(today.getTime() - dayMs)}::date, interval '1 day') as g(d)
    where exists (
      select 1 from ${calls}
      where ${calls.createdAt} >= d at time zone 'UTC'
        and ${calls.createdAt} < (d + interval '1 day') at time zone 'UTC'
        and ${realCalls}
    ) and (
      d >= ${dayOf(again)}::date
      or not exists (select 1 from ${mcpUsageDaily} where ${mcpUsageDaily.day} = d::date)
    )
    order by 1`);
  return due.rows.map((row) => row.day);
}

/** The last day rolled up, or null when none is. */
export async function rolledThrough(db: Database) {
  const [row] = await db
    .select({ day: sql<string | null>`max(${mcpUsageDaily.day})::text` })
    .from(mcpUsageDaily);
  return row?.day ?? null;
}

/** Rollups and list counts older than 13 months go. */
export async function pruneRollups(db: Database, now: Date) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - mcpAnalyticsLimits.rollupMonths);
  const day = dayOf(cutoff);
  await db.delete(mcpUsageDaily).where(lt(mcpUsageDaily.day, day));
  await db.delete(mcpCallersDaily).where(lt(mcpCallersDaily.day, day));
  await db.delete(mcpListCounts).where(lt(mcpListCounts.day, day));
}
