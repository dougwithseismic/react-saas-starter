/**
 * Stored-file lifecycle for the media library (PRD 44, 131):
 * writing prepared revisions to storage, retiring replaced revisions after a
 * grace window, queueing and draining permanent removals (`media_removals`),
 * deleting asset rows transactionally, and sweeping orphaned/stale revisions.
 */
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  lt,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  inBatches,
  type MediaRuntime,
  mediaFilesOf,
  mediaKeysOf,
  type PreparedMediaFile,
  type Row,
} from "./shared.js";
import { inTurn } from "./usage-index.js";

const { mediaAssets, mediaRemovals } = schema;

type Timer = ReturnType<typeof setTimeout>;

export function createMediaFiles(runtime: MediaRuntime) {
  const { db, storage, status, retireAfterMs, sweepAfterMs, logger, now } =
    runtime;

  /** Writes a prepared file under a revision, removing what it wrote if a write fails. */
  async function store(
    id: string,
    revision: string,
    prepared: PreparedMediaFile,
  ) {
    const files = mediaFilesOf(id, revision, prepared);
    const keys = files.map(({ key }) => key);
    // Every write settles before any cleanup, so a write still running
    // can't land after its files were removed.
    const results = await Promise.allSettled(
      files.map(({ key, data, type }) => storage.put(key, data, type)),
    );
    const failure = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (failure) {
      const error: unknown = failure.reason;
      await storage.remove(keys).catch(() => {});
      logger.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          detail: error instanceof Error ? error.message : "",
        },
        "Storing an uploaded file failed",
      );
      throw new HTTPException(503, {
        message: "The file couldn't be stored just now. Try again in a moment.",
        cause: { code: "STORAGE_UNAVAILABLE" },
      });
    }
    return keys;
  }

  async function removeQuietly(keys: string[], what: string) {
    try {
      await storage.remove(keys);
    } catch (error) {
      logger.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          keys: keys.length,
        },
        `Removing ${what} from storage failed; the files are orphaned but unreachable`,
      );
    }
  }

  /**
   * Notes these stored files as waiting to go (media_removals), in the
   * transaction that deletes their rows: whatever happens next, the sweep
   * finds them.
   */
  async function queueRemovals(tx: Database | Transaction, keys: string[]) {
    for (let at = 0; at < keys.length; at += 1000)
      await tx
        .insert(mediaRemovals)
        .values(keys.slice(at, at + 1000).map((key) => ({ key })))
        .onConflictDoNothing();
  }

  /**
   * Removes queued stored files, eight at a time, each tried three times.
   * A file the store let go leaves the queue; one it didn't stays, for the
   * next sweep. Returns how many stayed.
   */
  async function drainRemovals(queued: string[]) {
    if (!queued.length) return 0;
    // A key whose file and revision have a row is live again: a demo clip's
    // id and revision are made from what it shows, so publishing it again
    // gives it the same ones. It's taken off the queue, never removed.
    const ids = [...new Set(queued.map((key) => key.slice(0, 32)))];
    const live = new Set<string>();
    await inBatches(ids, async (some) => {
      for (const row of await db
        .select({ id: mediaAssets.id, revision: mediaAssets.revision })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, some)))
        live.add(`${row.id}/${row.revision}/`);
    });
    const alive = queued.filter((key) =>
      live.has(key.slice(0, key.indexOf("/", 33) + 1)),
    );
    const keys = queued.filter((key) => !alive.includes(key));
    const gone: string[] = [...alive];
    const stuck: string[] = [];
    await inTurn(keys, 8, async (key) => {
      // Looked at once more, just before it goes: the batch's look was a
      // moment ago.
      const [again] = await db
        .select({ revision: mediaAssets.revision })
        .from(mediaAssets)
        .where(eq(mediaAssets.id, key.slice(0, 32)));
      if (again && key.startsWith(`${key.slice(0, 32)}/${again.revision}/`)) {
        gone.push(key);
        return;
      }
      for (let attempt = 1; ; attempt += 1)
        try {
          await storage.remove([key]);
          gone.push(key);
          return;
        } catch {
          if (attempt === 3) {
            stuck.push(key);
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
        }
    });
    await inBatches(gone, (some) =>
      db.delete(mediaRemovals).where(inArray(mediaRemovals.key, some)),
    );
    if (stuck.length) {
      await inBatches(stuck, (some) =>
        db
          .update(mediaRemovals)
          .set({ attempts: sql`${mediaRemovals.attempts} + 1` })
          .where(inArray(mediaRemovals.key, some)),
      );
      logger.warn(
        { keys: stuck.length },
        "Removing deleted files from storage failed; they're queued for the next sweep",
      );
    }
    return stuck.length;
  }

  // A replaced file's old revision stays a while (retireAfterMs) for pages,
  // caches and downloads still reading it, then goes. Deleting the asset
  // removes them at once. A restart in between leaves them in storage,
  // unused (/media/... only serves the current revision).
  const retiring = new Map<string, Set<{ keys: string[]; timer: Timer }>>();
  function retireLater(id: string, keys: string[]) {
    const pending = retiring.get(id) ?? new Set();
    const entry = {
      keys,
      timer: setTimeout(() => {
        pending.delete(entry);
        if (!pending.size) retiring.delete(id);
        void removeQuietly(keys, "a replaced file");
      }, retireAfterMs),
    };
    entry.timer.unref?.();
    pending.add(entry);
    retiring.set(id, pending);
  }

  /** The old revisions' files still waiting to go. */
  const retiringKeys = (id: string) =>
    [...(retiring.get(id) ?? [])].flatMap((each) => each.keys);

  /** The old revisions still waiting to go, now taken off the timer. */
  function retireNow(id: string) {
    const pending = [...(retiring.get(id) ?? [])];
    retiring.delete(id);
    for (const each of pending) clearTimeout(each.timer);
    return pending.flatMap((each) => each.keys);
  }

  /** The stored files of these rows: every size, and replaced revisions still waiting. */
  const keysOfAll = (rows: Row[]) =>
    rows.flatMap((row) => [...mediaKeysOf(row), ...retiringKeys(row.id)]);

  /**
   * Deletes a row for good, with its stored files, if it's still what
   * `still` says (in the library; or binned before the purge's cutoff, so a
   * file restored a moment ago is left). False when it isn't. The row goes
   * in a transaction with its stored files' keys queued; they're removed
   * after, and one the store refuses stays queued for the sweep. Once the
   * row has gone, nothing that follows fails the caller. Usage is the
   * caller's to have read.
   */
  async function deleteRow(row: Row, still: SQL) {
    // The row as it goes (a Replace since it was read has a new revision).
    const keys = await db.transaction(async (tx) => {
      const [gone] = await tx
        .delete(mediaAssets)
        .where(and(eq(mediaAssets.id, row.id), still))
        .returning();
      if (!gone) return null;
      const files = keysOfAll([gone]);
      await queueRemovals(tx, files);
      return files;
    });
    if (!keys) return false;
    retireNow(row.id);
    try {
      await drainRemovals(keys);
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Removing a deleted file from storage failed; it's queued for the next sweep",
      );
    }
    return true;
  }

  /**
   * Removes the files of replaced revisions that are still in storage,
   * as a restart within retireAfterMs of a Replace leaves them, and
   * returns how many went. Only a file whose asset is in the library, in
   * a revision other than its current one, written over sweepAfterMs ago
   * (so never a replace still writing), and whose asset hasn't changed
   * within retireAfterMs (as Replace promises). Files of assets that
   * aren't in this database are never touched, so a store another
   * database also writes to keeps theirs.
   */
  async function sweep() {
    if (!status.ready) return 0;
    const at = now().getTime();
    // Deleted files the store hasn't let go of yet (see drainRemovals),
    // oldest first, 500 a run, and a quarter of an hour old at least: a
    // delete still running removes its own.
    const waiting = await db
      .select({ key: mediaRemovals.key })
      .from(mediaRemovals)
      .where(lt(mediaRemovals.createdAt, new Date(at - 15 * 60_000)))
      // The least tried first, so a key the store keeps refusing
      // doesn't hold up the rest.
      .orderBy(
        asc(mediaRemovals.attempts),
        asc(mediaRemovals.createdAt),
        asc(mediaRemovals.key),
      )
      .limit(500);
    await drainRemovals(waiting.map((row) => row.key));
    const old = (await storage.listLibrary()).filter(
      (file) => file.modified.getTime() < at - sweepAfterMs,
    );
    const ids = [...new Set(old.map((file) => file.key.slice(0, 32)))];
    const rows = new Map<string, Pick<Row, "revision" | "updatedAt">>();
    for (let start = 0; start < ids.length; start += 500)
      for (const row of await db
        .select({
          id: mediaAssets.id,
          revision: mediaAssets.revision,
          updatedAt: mediaAssets.updatedAt,
        })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, ids.slice(start, start + 500))))
        rows.set(row.id, row);
    const stale = old.flatMap(({ key }) => {
      const [id = "", revision] = key.split("/");
      const row = rows.get(id);
      return row &&
        revision !== row.revision &&
        row.updatedAt.getTime() < at - retireAfterMs
        ? [key]
        : [];
    });
    for (let start = 0; start < stale.length; start += 100)
      await storage.remove(stale.slice(start, start + 100));
    if (stale.length)
      logger.info(
        { files: stale.length },
        "Removed replaced media files left in storage",
      );
    return stale.length;
  }

  return {
    store,
    removeQuietly,
    retireLater,
    deleteRow,
    sweep,
  };
}

export type MediaFilesService = ReturnType<typeof createMediaFiles>;
