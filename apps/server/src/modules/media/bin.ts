/**
 * Media deletion, bin, restore, and purge operations (PRD 131):
 * single-file delete (`remove`), bulk-delete check and binning (`checkMany`,
 * `removeMany`), restore (`restoreMany`, `unbin`), and permanent bin purge /
 * empty (`purgeBin`, `emptyBin`).
 */
import {
  type MediaBulkDeleteCheck,
  type MediaBulkDeleteResult,
  type MediaBulkRestoreResult,
  type MediaRestored,
  type MediaUsage,
  mediaErrorCodes,
  mediaIdPattern,
  mediaRecentMs,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  inArray,
  isNull,
  lt,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { MediaFilesService } from "./files.js";
import {
  fail,
  inBatches,
  inBin,
  inLibrary,
  listNames,
  type MediaRuntime,
  mediaPurgeBefore,
  notFound,
  type PurgedFile,
  type Reader,
  type RestoredFile,
  type Row,
} from "./shared.js";
import type { KnownUses, MediaUsageService } from "./usage.js";

const { mediaAssets } = schema;

export function createMediaBin(
  runtime: MediaRuntime,
  usage: Pick<
    MediaUsageService,
    "companionsKey" | "knownUses" | "usagesFrom" | "usesNow" | "forgetUses"
  >,
  files: Pick<MediaFilesService, "deleteRow">,
) {
  const { db, options, logger, now, find } = runtime;
  const { companionsKey, knownUses, usagesFrom, usesNow, forgetUses } = usage;

  const isRecent = (row: Pick<Row, "createdAt">) =>
    now().getTime() - row.createdAt.getTime() < mediaRecentMs;

  /** These ids' rows in the library (not the bin); ids that aren't a library id's shape are dropped. */
  async function rowsOf(ids: string[]) {
    const wanted = ids.filter((id) => mediaIdPattern.test(id));
    return wanted.length
      ? db
          .select()
          .from(mediaAssets)
          .where(
            and(inArray(mediaAssets.id, wanted), isNull(mediaAssets.deletedAt)),
          )
      : [];
  }

  /**
   * What a bulk delete would remove among these rows: every file that's
   * over a day old, less whatever is used by something that stays, worked
   * down until nothing more drops out. A file under a day old stays: it may
   * be on a page nobody has saved yet. Whether a file is used is the
   * index's word, not its list of places: a file any source but the
   * library itself names stays. One only other library files point at (a
   * video's poster) goes if every one of those goes too, or is in the bin
   * already (`binned`, see binnedVideos).
   */
  function goingAmong(
    rows: Row[],
    known: Pick<KnownUses, "index">,
    usedOn: Map<string, MediaUsage[]>,
    binned: Set<string>,
  ) {
    const going = new Set(
      rows.filter((row) => !isRecent(row)).map((row) => row.id),
    );
    const elsewhere = new Set<string>();
    for (const [key, ids] of known.index)
      if (key !== companionsKey) for (const id of ids) elsewhere.add(id);
    const companionOf = known.index.get(companionsKey) ?? new Set<string>();
    for (const id of going) if (elsewhere.has(id)) going.delete(id);
    for (let dropped = true; dropped; ) {
      dropped = false;
      for (const id of going) {
        if (!companionOf.has(id)) continue;
        const videos = (usedOn.get(id) ?? []).filter(
          (item) => item.type === "media",
        );
        // A companion whose video isn't named, or is staying in the
        // library, stays.
        if (
          !videos.length ||
          videos.some((item) => !going.has(item.id) && !binned.has(item.id))
        ) {
          going.delete(id);
          dropped = true;
        }
      }
    }
    return going;
  }

  /** The videos these places name that are in the bin. */
  async function binnedVideos(usedOn: Map<string, MediaUsage[]>) {
    const ids = [
      ...new Set(
        [...usedOn.values()]
          .flat()
          .filter((item) => item.type === "media")
          .map((item) => item.id),
      ),
    ];
    const found = new Set<string>();
    await inBatches(ids, async (some) => {
      for (const row of await db
        .select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(and(inArray(mediaAssets.id, some), inBin)))
        found.add(row.id);
    });
    return found;
  }

  /**
   * Takes these files out of the bin, each with the companions binned with
   * it (and theirs: an other format has a poster). Returns every id that
   * came back.
   */
  async function restoreFiles(ids: string[], on: Reader = db) {
    const wanted = new Set<string>();
    for (let next = ids, depth = 0; next.length && depth < 3; depth += 1) {
      const rows = await on
        .select()
        .from(mediaAssets)
        .where(and(inArray(mediaAssets.id, next), inBin));
      for (const row of rows) wanted.add(row.id);
      next = rows
        .flatMap((row) => [row.posterId, row.captionsId, row.alternateId])
        .filter((id): id is string => Boolean(id) && !wanted.has(id as string));
    }
    const back = wanted.size
      ? await on
          .update(mediaAssets)
          .set({ deletedAt: null })
          .where(and(inArray(mediaAssets.id, [...wanted]), inBin))
          .returning({ id: mediaAssets.id })
      : [];
    return new Set(back.map((row) => row.id));
  }

  /**
   * Deletes one file for good unless something uses it, in which case its
   * places are returned and nothing changes. Usage is read now, and only
   * what could name this file (see usesNow).
   */
  async function removeUnused(
    row: Row,
    still: SQL,
  ): Promise<
    | { used: MediaUsage[]; heldByBin: boolean }
    | { used: null; removed: boolean }
  > {
    const usedOn = await usagesFrom(await usesNow([row.id]), [row.id]);
    const used = usedOn.get(row.id) ?? [];
    if (used.length) {
      // Held only by videos that are themselves in the bin.
      const binned = await binnedVideos(usedOn);
      return {
        used,
        heldByBin: used.every(
          (item) => item.type === "media" && binned.has(item.id),
        ),
      };
    }
    return { used: null, removed: await files.deleteRow(row, still) };
  }

  /** Deletes an asset nothing uses or is about to (see usages). */
  async function remove(id: string) {
    const row = await find(id);
    if (!row) throw notFound();
    // The bin's files leave it by Restore, the purge or Empty the bin,
    // each of which looks after a video's companions. Not from here.
    if (row.deletedAt)
      throw fail(
        409,
        `${row.filename} is in the bin. Restore it first, then delete it, or leave it: the bin removes it 30 days after it was binned.`,
        "CONFLICT",
      );
    const result = await removeUnused(row, inLibrary);
    if (result.used)
      throw fail(
        409,
        result.heldByBin
          ? `${row.filename} goes with ${listNames(result.used.map((each) => each.title))}, in the bin. Restore that, or select this file and Delete to send it to the bin too.`
          : `${row.filename} is used on ${listNames(result.used.map((each) => each.title))}. Remove it there first, then delete it.`,
        mediaErrorCodes.inUse,
      );
    // Binned or deleted by someone else since it was read.
    if (!result.removed) throw notFound();
    forgetUses();
  }

  /**
   * What a bulk delete of these files would do, for the question before
   * it: how many would go, and how many are kept because they're in use
   * or under a day old. From the kept index; the delete reads its own.
   */
  async function checkMany(ids: string[]): Promise<MediaBulkDeleteCheck> {
    const asked = [...new Set(ids)];
    const rows = await rowsOf(asked);
    const known = await knownUses({ strict: true });
    const usedOn = await usagesFrom(
      known,
      rows.map((row) => row.id),
    );
    const going = goingAmong(rows, known, usedOn, await binnedVideos(usedOn));
    const kept = rows.filter((row) => !going.has(row.id));
    const inUse = kept.filter((row) => known.used.has(row.id)).length;
    return {
      deletable: going.size,
      inUse,
      recent: kept.length - inUse,
      missing: asked.length - rows.length,
    };
  }

  /**
   * Moves the files among these that nothing uses to the bin and keeps
   * the rest, saying why (PRD 131): in use, with where, or uploaded in
   * the last day. Nothing is removed: a binned file's row and stored
   * files stay, and it's still served at every address it had, so a use
   * the search missed keeps working. Usage is read here, now, never taken
   * from the browser or a kept index, and read again once the files are
   * in the bin: one put to use meanwhile comes straight back out and is
   * reported as kept. The purge removes a binned file 30 days on, unless
   * it's restored or found in use (see purgeBin).
   */
  async function removeMany(ids: string[]): Promise<
    MediaBulkDeleteResult & {
      /** The binned files' names, for the audit log. */
      names: Map<string, string>;
    }
  > {
    const asked = [...new Set(ids)];
    const rows = await rowsOf(asked);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const known = await usesNow();
    const usedOn = await usagesFrom(known, [...byId.keys()]);
    const going = goingAmong(rows, known, usedOn, await binnedVideos(usedOn));
    const binned = new Set<string>();
    if (going.size) {
      const moved = await db
        .update(mediaAssets)
        .set({ deletedAt: now() })
        .where(and(inArray(mediaAssets.id, [...going]), inLibrary))
        .returning({ id: mediaAssets.id });
      for (const row of moved) binned.add(row.id);
      await options.afterBulkBin?.([...binned]);
      // Looked at again now they're in the bin: a page saved since the
      // first look keeps its file in the library.
      const again = await usesNow();
      const uses = await usagesFrom(again, [...binned]);
      const free = goingAmong(
        rows.filter((row) => binned.has(row.id)),
        again,
        uses,
        await binnedVideos(uses),
      );
      const back = [...binned].filter((id) => !free.has(id));
      // A video that comes back brings the companions that went with it.
      for (const id of back) {
        const row = byId.get(id);
        for (const companion of [
          row?.posterId,
          row?.captionsId,
          row?.alternateId,
        ])
          if (companion && binned.has(companion) && !back.includes(companion))
            back.push(companion);
      }
      if (back.length) {
        await db
          .update(mediaAssets)
          .set({ deletedAt: null })
          .where(inArray(mediaAssets.id, back));
        for (const id of back) {
          binned.delete(id);
          going.delete(id);
          usedOn.set(id, uses.get(id) ?? []);
        }
      }
    }
    forgetUses();
    return {
      deleted: asked.filter((id) => binned.has(id)),
      kept: asked.flatMap((id) => {
        const row = byId.get(id);
        if (!row || going.has(id)) return [];
        // A video that went to the bin with this request uses nothing here.
        const uses = (usedOn.get(id) ?? []).filter(
          (item) => item.type !== "media" || !binned.has(item.id),
        );
        return [
          {
            id,
            filename: row.filename,
            why: uses.length ? ("used" as const) : ("recent" as const),
            usedOn: uses,
          },
        ];
      }),
      // Not in the library: deleted or binned by someone else meanwhile.
      missing: asked.filter(
        (id) => !byId.has(id) || (going.has(id) && !binned.has(id)),
      ),
      names: new Map(
        rows
          .filter((row) => binned.has(row.id))
          .map((row) => [row.id, row.filename]),
      ),
    };
  }

  /**
   * Takes these files out of the bin, each with the companions binned
   * with it: a video comes back with its poster, captions and other
   * format.
   */
  async function restoreMany(ids: string[]): Promise<MediaBulkRestoreResult> {
    const asked = [...new Set(ids)].filter((id) => mediaIdPattern.test(id));
    const restored = await restoreFiles(asked);
    forgetUses();
    return {
      restored: [
        ...asked.filter((id) => restored.has(id)),
        ...[...restored].filter((id) => !asked.includes(id)),
      ],
      missing: [...new Set(ids)].filter((id) => !restored.has(id)),
    };
  }

  /**
   * Removes for good the files binned over 30 days ago (mediaBinDays),
   * or with `all` every binned file (Empty the bin now), oldest first,
   * `limit` a run, one at a time through the single delete's usage read.
   *
   * - A file in use isn't removed: it's put back in the library with the
   *   companions binned with it, and passed to `onRestored`.
   * - A file held only by a video that's itself in the bin waits: it
   *   isn't picked while that video is binned, so a video found in use
   *   on a later run still has its poster and captions to come back
   *   with. It goes once the video has.
   * - Two videos that are each other's other format hold each other, so
   *   they're taken as one: both go if nothing else uses either, both
   *   come back if something does.
   * - A file restored since the run began is left: each delete is
   *   conditional on the row still being binned (before the cutoff).
   *
   * `onPurged` and `onRestored` run as each file is done, so what
   * happened is recorded even if a later file fails. When usage can't be
   * read at all (the docs: 503) the run stops and that's returned as
   * `failed`. Any other error is one file's: it's logged, returned in
   * `errors`, and the run goes on, so one bad row never blocks the bin.
   * Stops early when `signal` aborts.
   */
  async function purgeBin({
    limit = 100,
    signal,
    all = false,
    onPurged,
    onRestored,
    budgetMs,
  }: {
    limit?: number;
    signal?: AbortSignal;
    /** Empty the bin now: every binned file, not only those 30 days in. */
    all?: boolean;
    onPurged?: (file: PurgedFile) => void | Promise<void>;
    onRestored?: (file: RestoredFile) => void | Promise<void>;
    /** Stop picking up files after this long (a request's patience). */
    budgetMs?: number;
  } = {}) {
    const due = all
      ? inBin
      : (lt(mediaAssets.deletedAt, mediaPurgeBefore(now())) as SQL);
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          due,
          // Not one a binned video holds, unless it holds that video
          // back (each other's other format): those go as one.
          sql`not exists (select 1 from ${mediaAssets} as holder where holder.deleted_at is not null and (holder.poster_id = ${mediaAssets.id} or holder.captions_id = ${mediaAssets.id} or holder.alternate_id = ${mediaAssets.id}) and holder.id not in (coalesce(${mediaAssets.posterId}, ''), coalesce(${mediaAssets.captionsId}, ''), coalesce(${mediaAssets.alternateId}, '')))`,
        ),
      )
      .orderBy(asc(mediaAssets.deletedAt), asc(mediaAssets.id))
      .limit(limit);
    const purged: PurgedFile[] = [];
    const restored: RestoredFile[] = [];
    const errors: { id: string; filename: string; message: string }[] = [];
    const done = new Set<string>();
    let failed: unknown = null;
    // The file is done by now: a caller's own record of it failing (the
    // audit log) is said as that, not as a file that couldn't be handled.
    const told = async (row: Row, tell: () => unknown) => {
      try {
        await tell();
      } catch (error) {
        logger.warn(
          {
            errorName: error instanceof Error ? error.name : "Error",
            id: row.id,
          },
          "A file left the media bin, and recording that failed",
        );
        errors.push({
          id: row.id,
          filename: row.filename,
          message: `Done, but not recorded: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    };
    const started = Date.now();
    const restore = async (row: Row, usedOn: MediaUsage[]) => {
      const back = await restoreFiles([row.id]);
      for (const id of back) done.add(id);
      if (!back.has(row.id)) return;
      const file = {
        id: row.id,
        filename: row.filename,
        usedOn,
        with: [...back].filter((id) => id !== row.id),
      };
      restored.push(file);
      await told(row, () => onRestored?.(file));
    };
    const removeOne = async (row: Row) => {
      done.add(row.id);
      if (!(await files.deleteRow(row, due))) return;
      const file = { id: row.id, filename: row.filename };
      purged.push(file);
      await told(row, () => onPurged?.(file));
    };
    for (const row of rows) {
      if (signal?.aborted) break;
      // Out of time (Empty the bin's request): the rest is for the next.
      if (budgetMs && Date.now() - started > budgetMs) break;
      if (done.has(row.id)) continue;
      try {
        const usedOn = await usagesFrom(await usesNow([row.id]), [row.id]);
        const used = usedOn.get(row.id) ?? [];
        if (!used.length) {
          await removeOne(row);
          continue;
        }
        const binned = await binnedVideos(usedOn);
        if (
          !used.every((item) => item.type === "media" && binned.has(item.id))
        ) {
          await restore(row, used);
          continue;
        }
        // Held only by binned videos. If those are its own companions
        // (two formats of one video), the unit is judged together;
        // otherwise it waits for the video that holds it.
        const own = new Set(
          [row.posterId, row.captionsId, row.alternateId].filter(Boolean),
        );
        const holders = used.map((item) => item.id);
        if (!holders.every((id) => own.has(id))) continue;
        const others = await db
          .select()
          .from(mediaAssets)
          .where(and(inArray(mediaAssets.id, holders), due));
        // One of them isn't due yet: wait for it.
        if (others.length !== new Set(holders).size) continue;
        const unit = new Set([row.id, ...holders]);
        const theirs = await usagesFrom(await usesNow(holders), holders);
        const outside = others.flatMap((other) =>
          (theirs.get(other.id) ?? []).filter(
            (item) => item.type !== "media" || !unit.has(item.id),
          ),
        );
        // Another binned video holds one of them: the unit waits for it,
        // as a single file would.
        const binnedToo = await binnedVideos(theirs);
        const real = outside.filter(
          (item) => item.type !== "media" || !binnedToo.has(item.id),
        );
        if (real.length) await restore(row, real);
        else if (!outside.length)
          for (const each of [row, ...others]) await removeOne(each);
      } catch (error) {
        const status = (error as { status?: number }).status;
        logger.warn(
          {
            errorName: error instanceof Error ? error.name : "Error",
            id: row.id,
          },
          status === 503
            ? "Emptying the media bin stopped: what uses its files can't be read. The next run carries on"
            : "Emptying the media bin skipped a file it couldn't handle",
        );
        // Usage can't be read at all: nothing more is safe to remove.
        if (status === 503) {
          failed = error;
          break;
        }
        done.add(row.id);
        errors.push({
          id: row.id,
          filename: row.filename,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return {
      purged,
      restored,
      errors,
      // The rows picked that this run didn't get to, or left waiting.
      left: rows.filter((row) => !done.has(row.id)).length,
      failed,
    };
  }

  /**
   * Empty the bin now (part B): up to `limit` binned files removed for
   * good, each through the single delete's usage check, as the purge
   * does. One in use goes back to the library and is returned. `left` is
   * how many are still in the bin.
   */
  async function emptyBin(limit: number, budgetMs = 20_000) {
    const { purged, restored, errors, failed } = await purgeBin({
      limit,
      all: true,
      budgetMs,
    });
    forgetUses();
    // Usage couldn't be read and nothing was done: say so (503).
    if (failed && !purged.length && !restored.length) throw failed;
    const [left] = await db
      .select({ value: count() })
      .from(mediaAssets)
      .where(inBin);
    return { purged, restored, failed: errors, left: left?.value ?? 0 };
  }

  /**
   * Brings these files back from the bin, with the companions binned
   * with them, because something uses them again (a restored version).
   * Returns the files that came back. Inside a restore's transaction
   * (`on`) they come back with the draft or not at all; the caller says
   * so afterwards with usageChanged.
   */
  async function unbin(
    ids: string[],
    on: Reader = db,
  ): Promise<MediaRestored["unbinned"]> {
    const wanted = [...new Set(ids)].filter((id) => mediaIdPattern.test(id));
    if (!wanted.length) return [];
    const back = [...(await restoreFiles(wanted, on))];
    if (on === db) forgetUses();
    if (!back.length) return [];
    const found: MediaRestored["unbinned"] = [];
    await inBatches(back, async (some) => {
      found.push(
        ...(await on
          .select({ id: mediaAssets.id, filename: mediaAssets.filename })
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, some))
          .orderBy(asc(mediaAssets.filename), asc(mediaAssets.id))),
      );
    });
    return found;
  }

  return {
    remove,
    checkMany,
    removeMany,
    restoreMany,
    purgeBin,
    emptyBin,
    unbin,
  };
}

export type MediaBinService = ReturnType<typeof createMediaBin>;
