/*
 * Which library files are used, read in one pass per source (PRD 131). The
 * index is the set of file ids each source names: one query per table,
 * whatever the number of files, with the ids picked out in the database
 * (`regexp_matches` over the row as text). The Unused filter, the In use
 * marks and a bulk delete all start from it; usages() in service.ts then
 * names the places for the files it holds.
 */
import { demoClipId, type MediaUsage } from "@repo/contracts";
import { and, type Database, getTableConfig, type SQL, sql } from "@repo/db";
import type { MediaSource } from "./usage-sources.js";

/**
 * Any way a file is named in stored text: its address (`/media/<id>/…`), a
 * video's `media:<id>`, or its place in storage, `<id>/<revision>/<file>`,
 * which is how a bucket's public address ends (S3_PUBLIC_URL: a size's
 * address copied from a page into Markdown or head code). Storage keys are
 * matched by shape, whatever the host, so a bucket that changed address is
 * still found.
 */
const anyAddress =
  "(?:/media/|media:)([0-9a-f]{32})|([0-9a-f]{32})/[0-9a-f]{8}/[0-9a-z]+\\.[0-9a-z]+";
/**
 * A demo clip named by its feature's key (PRD 91): `"demo": "forms"` on a
 * block, `::video{demo="forms"}` in Markdown. The file's id is made from
 * the key (demoClipId), so the text never holds it. Quotes may be doubled
 * or escaped, as a row read as text writes them.
 */
const demoNamed = 'demo[\\\\"]*\\s*[:=]\\s*[\\\\"]*[a-z0-9]';
const demoKey = 'demo[\\\\"]*\\s*[:=]\\s*[\\\\"]*([a-z0-9]+(?:-[a-z0-9]+)*)';
/** Everything `scan` picks out of a row: an address, a storage key, a demo key. */
const anyName = `${anyAddress}|${demoKey}`;
const idPattern = /^[0-9a-f]{32}$/;
// How many files one naming query lists in its pattern.
const batch = 100;
// How many sources are read at once: the pool has ten connections, and a
// request waits five seconds for one.
const readsAtOnce = 4;

/** The files named in a row, as `scan` reads them in the database. */
export function idsNamedIn(text: string) {
  const found = new Set<string>();
  for (const match of text.matchAll(
    /(?:\/media\/|media:)([0-9a-f]{32})|([0-9a-f]{32})\/[0-9a-f]{8}\/[0-9a-z]+\.[0-9a-z]+|demo[\\"]*\s*[:=]\s*[\\"]*([a-z0-9]+(?:-[a-z0-9]+)*)/g,
  ))
    found.add(match[1] ?? match[2] ?? (match[3] ? demoClipId(match[3]) : ""));
  found.delete("");
  return found;
}

/**
 * The files a text names by an address (not a demo clip's key), each with
 * the first address it's named by, as written: `/media/<id>/original.jpg`,
 * `media:<id>`, or its place in a bucket.
 */
export function addressedIn(text: string) {
  const found = new Map<string, string>();
  for (const match of text.matchAll(
    /(?:\/media\/([0-9a-f]{32})(?:\/[0-9a-z]+\.[0-9a-z]+)?|media:([0-9a-f]{32})|([0-9a-f]{32})\/[0-9a-f]{8}\/[0-9a-z]+\.[0-9a-z]+)/g,
  )) {
    const id = match[1] ?? match[2] ?? match[3];
    if (id && !found.has(id)) found.set(id, match[0]);
  }
  return found;
}

/** Runs `work` over the items, a few at a time, keeping their order. */
export async function inTurn<T, R>(
  items: T[],
  atOnce: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      for (let at = next++; at < items.length; at = next++)
        results[at] = await work(items[at] as T);
    }),
  );
  return results;
}

/** The files each source names, by the source's table. */
export type UsageIndex = Map<string, Set<string>>;

export const sourceKey = (source: MediaSource) =>
  getTableConfig(source.table).name;

type Rows = { rows: { id: string | null; demo?: string | null }[] };

/**
 * One source's files: every address in its rows, every demo clip named by
 * key, and its id columns, one query after another. With `ids`, only the
 * rows that could name those files are read (a single delete's check):
 * rows naming one of the ids, and rows naming any demo clip, whose id is
 * worked out from its key and isn't in the text.
 */
async function scan(
  db: Database,
  source: MediaSource,
  now: Date,
  ids?: string[],
) {
  const { table } = source;
  const where = source.where?.(now);
  const found = new Set<string>();
  const take = (result: Rows) => {
    for (const row of result.rows) {
      if (row.id && idPattern.test(row.id)) found.add(row.id);
      if (row.demo) found.add(demoClipId(row.demo));
    }
  };
  if (source.addresses !== false) {
    const named = ids?.length
      ? sql`(${table}::text ~ ${`(${ids.join("|")})`} or ${table}::text ~ ${demoNamed})`
      : undefined;
    take(
      (await db.execute(
        sql`select distinct coalesce(m[1], m[2]) as id, m[3] as demo from ${table}, regexp_matches(${table}::text, ${anyName}, 'g') as m where ${and(where, named) ?? sql`true`}`,
      )) as unknown as Rows,
    );
  }
  for (const { column } of source.ids ?? [])
    take(
      (await db.execute(
        sql`select distinct ${column} as id from ${table} where ${and(ids?.length ? sql`${column} in ${ids}` : sql`${column} is not null`, where)}`,
      )) as unknown as Rows,
    );
  return found;
}

/**
 * Every source read once: a constant number of queries, a few at a time so
 * the rest of the server keeps its connections. With `ids`, only what
 * could name those files (see scan).
 */
export async function buildUsageIndex(
  db: Database,
  sources: MediaSource[],
  now: Date,
  ids?: string[],
  /** One source at a time: a transaction has one connection (see inTurn's callers). */
  { oneAtATime = false }: { oneAtATime?: boolean } = {},
): Promise<UsageIndex> {
  const sets = await inTurn(sources, oneAtATime ? 1 : readsAtOnce, (source) =>
    scan(db, source, now, ids),
  );
  return new Map(
    sources.map((source, at) => [
      sourceKey(source),
      sets[at] ?? new Set<string>(),
    ]),
  );
}

/** The files among these that any source names. */
export function usedIn(index: UsageIndex) {
  const all = new Set<string>();
  for (const ids of index.values()) for (const id of ids) all.add(id);
  return all;
}

/**
 * The rows of a self-describing source that name these files, as places.
 * The rows are picked by a pattern naming the ids, a batch at a time.
 */
export async function describeSource(
  db: Database,
  source: MediaSource,
  ids: string[],
  now: Date,
): Promise<Map<string, MediaUsage[]>> {
  const found = new Map<string, MediaUsage[]>();
  const { describe } = source;
  if (!describe || !ids.length) return found;
  const wanted = new Set(ids);
  const where = source.where?.(now);
  for (let at = 0; at < ids.length; at += batch) {
    const some = ids.slice(at, at + batch);
    const conditions: SQL[] = [];
    if (source.addresses !== false)
      conditions.push(
        sql`${source.table}::text ~ ${`(/media/|media:)(${some.join("|")})|(${some.join("|")})/[0-9a-f]{8}/`}`,
        // A demo clip's row names its key, not its id.
        sql`${source.table}::text ~ ${demoNamed}`,
      );
    for (const { column } of source.ids ?? [])
      conditions.push(sql`${column} in ${some}`);
    const rows = (await db
      .select()
      .from(source.table)
      .where(and(where, sql`(${sql.join(conditions, sql` or `)})`))) as Record<
      string,
      unknown
    >[];
    for (const row of rows) {
      const place = (describe as (row: unknown) => Omit<MediaUsage, "path">)(
        row,
      );
      const usage: MediaUsage = { path: "", ...place };
      const named =
        source.addresses === false
          ? new Set<string>()
          : idsNamedIn(JSON.stringify(row));
      for (const { of } of source.ids ?? []) {
        const id = (of as (row: unknown) => string | null | undefined)(row);
        if (id) named.add(id);
      }
      for (const id of named) {
        if (!wanted.has(id)) continue;
        const list = found.get(id) ?? [];
        if (
          !list.some((each) => each.type === usage.type && each.id === usage.id)
        )
          list.push(usage);
        found.set(id, list);
      }
    }
  }
  return found;
}
