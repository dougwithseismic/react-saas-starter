/**
 * Usage index caching, fresh/strict reads, and "Used on" aggregation
 * across core and elsewhere sources (PRD 131).
 */
import {
  agentProposalLimits,
  type MediaUsage,
  mediaErrorCodes,
} from "@repo/contracts";
import { type Database, schema } from "@repo/db";
import {
  type DocVideoUse,
  fail,
  type MediaRuntime,
  type Reader,
  usageBatch,
} from "./shared.js";
import { coreUsages } from "./usage-core.js";
import {
  buildUsageIndex,
  describeSource,
  inTurn,
  sourceKey,
  type UsageIndex,
  usedIn,
} from "./usage-index.js";
import { mediaSources } from "./usage-sources.js";

const { mediaAssets } = schema;

/**
 * The index, the files any source names, the docs' videos as read with
 * it, and whether they could be read.
 */
export type KnownUses = {
  index: UsageIndex;
  used: Set<string>;
  docs: DocVideoUse[];
  docsOk: boolean;
};

export function createMediaUsage(runtime: MediaRuntime) {
  const { db, options, logger, now } = runtime;
  const sources = mediaSources(agentProposalLimits.days);
  /** Whether a reader is a transaction: its reads go one at a time. */
  const inTransaction = (on: Reader) => on !== db;
  /** Which source gave each place usagesFrom returned (see its `add`). */
  const placedBy = new WeakMap<MediaUsage, string>();
  const docsKey = "docs";
  const companionsKey = sourceKey(
    sources.core.find((source) => source.table === mediaAssets) ??
      (sources.core[0] as (typeof sources.core)[number]),
  );
  const usageCacheMs = options.usageCacheMs ?? 15_000;
  const usageWaitMs = options.usageWaitMs ?? 500;

  /**
   * The docs' videos. When they can't be read, a strict caller (a delete,
   * the Unused filter) gets a 503: counting the docs' files as unused would
   * let them be deleted. Anyone else gets none, and a warning.
   */
  async function docVideosNow(strict: boolean) {
    try {
      return { docs: (await options.docVideos?.({ strict })) ?? [], ok: true };
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Reading the docs' videos failed",
      );
      if (strict)
        throw fail(
          503,
          "Couldn't check which files the docs use, so nothing was changed. Try again in a moment.",
          mediaErrorCodes.usageUnknown,
        );
      return { docs: [] as DocVideoUse[], ok: false };
    }
  }

  /** Every source read once (see usage-index.ts), and the docs. */
  async function readUses(
    strict: boolean,
    ids?: string[],
    on: Reader = db,
  ): Promise<KnownUses> {
    // The docs first inside a transaction: if they can't be read (503)
    // no scan is left running on a connection that's been given back.
    const oneAtATime = inTransaction(on);
    const scans = () =>
      buildUsageIndex(on as Database, sources.all, now(), ids, { oneAtATime });
    const [index, { docs, ok }] = oneAtATime
      ? await (async () => {
          const read = await docVideosNow(strict);
          return [await scans(), read] as const;
        })()
      : await Promise.all([scans(), docVideosNow(strict)]);
    index.set(docsKey, new Set(docs.flatMap((doc) => doc.ids)));
    return { index, used: usedIn(index), docs, docsOk: ok };
  }

  let kept: { at: number; known: KnownUses } | null = null;
  let generation = 0;
  let reading: Promise<KnownUses> | null = null;

  /**
   * Drops the kept reading after this module changes what's used or
   * what's there (a replace, a delete, a restore), so the next list shows
   * it rather than what was true up to 15 seconds ago.
   */
  const forgetUses = () => {
    kept = null;
    // A reading already under way began before the change: it mustn't be
    // kept when it lands, or handed to the next caller.
    generation += 1;
    reading = null;
  };

  /** Reads the index once, however many callers are waiting, and keeps it. */
  function refresh() {
    if (reading) return reading;
    const began = generation;
    const mine: Promise<KnownUses> = readUses(false)
      .then((known) => {
        // Kept only if nothing changed what's used while it was read.
        if (began === generation) kept = { at: Date.now(), known };
        return known;
      })
      .finally(() => {
        if (reading === mine) reading = null;
      });
    reading = mine;
    return mine;
  }

  /**
   * Which files are used.
   *
   * - A list, the In use marks and a file's details take the kept reading
   *   as it is and never wait for a new one: when it's older than
   *   usageCacheMs a new one is read behind them, for the next look. Only
   *   the first read of a server's life waits (index.ts warms it at start).
   * - `current` (the Unused filter, Select all, the question before a
   *   delete) waits for a reading no older than usageCacheMs.
   * - `fresh` reads it now and keeps nothing: every delete does.
   *
   * `strict` refuses to go on without the docs.
   */
  async function knownUses({
    strict = false,
    current = strict,
    fresh = false,
  }: {
    strict?: boolean;
    current?: boolean;
    fresh?: boolean;
  } = {}): Promise<KnownUses & { fresh: boolean; behind: boolean }> {
    if (fresh || usageCacheMs <= 0)
      return { ...(await readUses(strict)), fresh: true, behind: false };
    const stale = !kept || Date.now() - kept.at > usageCacheMs;
    let known: KnownUses;
    // A list is still showing an old reading: its marks may be missing.
    let behind = false;
    if (kept && !(stale && current)) {
      known = kept.known;
      if (stale) {
        // A new reading, waited for only briefly (usageWaitMs): most
        // arrive in time, so the marks are right the first time. One that
        // doesn't carries on behind this caller, who is told (`behind`).
        const next = refresh();
        next.catch(() => {});
        const waited = await Promise.race([
          next.catch(() => null),
          new Promise<null>((resolve) => setTimeout(resolve, usageWaitMs)),
        ]);
        if (waited) known = waited;
        else behind = true;
      }
    } else known = await refresh();
    // The docs couldn't be read: a strict caller reads again, and is
    // refused if they still can't.
    if (strict && !known.docsOk)
      return { ...(await readUses(true)), fresh: true, behind: false };
    return { ...known, fresh: false, behind };
  }

  /** coreUsages() for any number of files, a batch at a time. */
  async function coreUsagesOfAll(
    ids: string[],
    docs: DocVideoUse[],
    on: Reader = db,
  ) {
    const found = new Map<string, MediaUsage[]>();
    for (let at = 0; at < ids.length; at += usageBatch)
      for (const [id, used] of await coreUsages(
        runtime,
        ids.slice(at, at + usageBatch),
        docs,
        on,
      ))
        found.set(id, used);
    return found;
  }

  /**
   * Where these files are used, by file: only the sources the index says
   * name them are asked, so a file nothing uses costs no query. Every
   * source that names a file gets a place for it: its own, or, when the
   * file is in a column nothing describes (a page's description), the
   * source's own name ("A page"). So a file's places never hide a use: a
   * poster that is also in a page's head code shows its video and the
   * page ("About: custom code", see coreUsages).
   */
  async function usagesFrom(
    known: KnownUses & { fresh: boolean },
    ids: string[],
    on: Reader = db,
  ): Promise<Map<string, MediaUsage[]>> {
    const found = new Map<string, MediaUsage[]>();
    const hot = ids.filter((id) => known.used.has(id));
    if (!hot.length) return found;
    const hits = (key: string) =>
      hot.filter((id) => known.index.get(key)?.has(id));
    // `from` is the source that gave the place (its table), or "core" for
    // the ones coreUsages names: Replace everywhere sorts places by it.
    const add = (id: string, usage: MediaUsage, from: string) => {
      const list = found.get(id) ?? [];
      if (
        !list.some((each) => each.type === usage.type && each.id === usage.id)
      ) {
        list.push(usage);
        placedBy.set(usage, from);
      }
      found.set(id, list);
    };
    const at = now();
    // A kept reading can be behind: a file just taken off a place nothing
    // describes shows that place's name until the next reading.
    const fallback = (
      source: (typeof sources.all)[number],
      unnamed: string[],
    ) => {
      for (const id of unnamed)
        add(
          id,
          {
            type: "other",
            id: sourceKey(source),
            title: source.label,
            path: "",
            edit: source.edit,
          },
          sourceKey(source),
        );
    };
    const core = await coreUsagesOfAll(
      [
        ...new Set([
          ...sources.core.flatMap((source) => hits(sourceKey(source))),
          ...hits(docsKey),
        ]),
      ],
      known.docs,
      on,
    );
    // A few sources at a time, like the index itself.
    const described = await inTurn(
      sources.elsewhere,
      inTransaction(on) ? 1 : 4,
      (source) =>
        describeSource(on as Database, source, hits(sourceKey(source)), at),
    );
    for (const [id, used] of core)
      for (const usage of used) add(id, usage, "core");
    for (const source of sources.core)
      fallback(
        source,
        hits(sourceKey(source)).filter(
          (id) => !core.get(id)?.some((usage) => usage.type === source.yields),
        ),
      );
    for (const [index, source] of sources.elsewhere.entries()) {
      const named = described[index] ?? new Map<string, MediaUsage[]>();
      for (const [id, used] of named)
        for (const usage of used) add(id, usage, sourceKey(source));
      fallback(
        source,
        hits(sourceKey(source)).filter((id) => !named.get(id)?.length),
      );
    }
    for (const id of hits(docsKey))
      if (!core.get(id)?.some((usage) => usage.type === "doc"))
        add(
          id,
          {
            type: "doc",
            id: "docs",
            title: "The docs",
            path: "/docs",
            edit: "/docs",
          },
          docsKey,
        );
    return found;
  }

  /** Where these files are used, for showing: from the kept index. */
  const usagesOf = async (ids: string[]) => usagesFrom(await knownUses(), ids);

  /**
   * The index read now, for deleting: refused (503) if the docs can't be
   * read. With `ids` (one file's delete), only what could name those files
   * is read.
   */
  const usesNow = async (ids?: string[]) => ({
    ...(await readUses(true, ids)),
    fresh: true,
    behind: false,
  });

  /** Reads which files are used, behind the caller, so the first list doesn't wait. */
  function warmUses() {
    if (usageCacheMs > 0) refresh().catch(() => {});
  }

  /** What's used or binned changed in a transaction that has committed. */
  function usageChanged() {
    forgetUses();
  }

  return {
    sources,
    placedBy,
    companionsKey,
    readUses,
    knownUses,
    usagesFrom,
    usagesOf,
    usesNow,
    forgetUses,
    warmUses,
    usageChanged,
  };
}

export type MediaUsageService = ReturnType<typeof createMediaUsage>;
