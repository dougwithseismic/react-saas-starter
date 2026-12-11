/**
 * Version-restore rewriting and media standing checks (PRD 131, part D):
 * advisory lock coordination with Replace everywhere (`awaitReplaces`),
 * replaying replacement chains on restored page/component versions
 * (`restoredWith`), and reporting binned or deleted references (`standing`).
 */
import type { MediaRestored } from "@repo/contracts";
import { and, asc, gt, inArray, schema, type Transaction } from "@repo/db";
import { mediaRewrite, rewriteText } from "./rewrite.js";
import {
  inBatches,
  type MediaRuntime,
  type Reader,
  type Row,
  replaceLock,
  replacementChain,
  rowsById,
  targetOf,
} from "./shared.js";
import { addressedIn, idsNamedIn } from "./usage-index.js";

const { mediaReplacements } = schema;

/**
 * The files some content names that aren't in the library: the ones in
 * the bin, and the addresses of the ones that aren't there at all.
 */
async function standingOf(
  text: string,
  on: Reader,
  known = new Map<string, Row>(),
) {
  const named = [...idsNamedIn(text)];
  const rows = await rowsById(named, on, known);
  return {
    binned: named.filter((id) => rows.get(id)?.deletedAt),
    // By its address: a demo clip named by its key has no file here
    // until it's published, and isn't one that was deleted.
    missing: [...addressedIn(text)]
      .filter(([id]) => !rows.has(id))
      .map(([, address]) => address),
  };
}

export function createMediaRestore(runtime: MediaRuntime) {
  const { db } = runtime;

  /**
   * For a restore's transaction, first thing, before it locks a row:
   * waits for a Replace everywhere under way to commit, and holds off
   * the next until this transaction ends (see replaceLock). After it,
   * restoredWith reads every replacement there is.
   */
  async function awaitReplaces(tx: Transaction) {
    await tx.execute(replaceLock(true));
  }

  /**
   * Content coming back from history (an old version of a page or a
   * component, made at `since`), as it would read had it been there for
   * every Replace everywhere made after it. History isn't rewritten, so
   * the restore is:
   *
   * - each file the content names is followed through the replacements
   *   recorded since, oldest first (A to B, then B to C, gives C). Each
   *   step is later than the one before, so a chain can't go round, and
   *   it stops after `replacementChain` steps whatever it holds;
   * - where that ends at another file that's still there, the content
   *   gets the same rewrite Replace everywhere made of the rows
   *   (mediaRewrite), all the files at once. One whose last replacement
   *   has been deleted is left as it was;
   * - `binned` and `missing` are what the rewritten content names that
   *   isn't in the library (see standing). A restore reads those again
   *   from what it saved, which can hold more than its version did.
   *
   * Nothing is written here. A restore calls it inside its own
   * transaction (`on`), after awaitReplaces.
   */
  async function restoredWith<T>(
    value: T,
    since: Date,
    on: Reader = db,
  ): Promise<{
    value: T;
    replaced: MediaRestored["replaced"];
    binned: string[];
    missing: string[];
  }> {
    const text = JSON.stringify(value) ?? "";
    const named = [...idsNamedIn(text)];
    const nothing = { value, replaced: [], binned: [], missing: [] };
    if (!named.length) return nothing;
    // The replacements of these files since, and of whatever took their
    // place, oldest first.
    const log = new Map<string, { toId: string; at: number }[]>();
    for (
      let wanted = named, depth = 0;
      wanted.length && depth < replacementChain;
      depth += 1
    ) {
      const steps: { fromId: string; toId: string; createdAt: Date }[] = [];
      await inBatches(wanted, async (some) => {
        steps.push(
          ...(await on
            .select({
              fromId: mediaReplacements.fromId,
              toId: mediaReplacements.toId,
              createdAt: mediaReplacements.createdAt,
            })
            .from(mediaReplacements)
            .where(
              and(
                inArray(mediaReplacements.fromId, some),
                gt(mediaReplacements.createdAt, since),
              ),
            )
            .orderBy(asc(mediaReplacements.createdAt))),
        );
      });
      for (const id of wanted) log.set(id, []);
      steps.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      for (const step of steps)
        log
          .get(step.fromId)
          ?.push({ toId: step.toId, at: step.createdAt.getTime() });
      wanted = [...new Set(steps.map((step) => step.toId))].filter(
        (id) => !log.has(id),
      );
    }
    const endOf = (id: string) => {
      let current = id;
      let at = since.getTime();
      for (let hop = 0; hop < replacementChain; hop += 1) {
        // Its first replacement after it got here.
        const next = log.get(current)?.find((step) => step.at > at);
        if (!next) break;
        current = next.toId;
        at = next.at;
      }
      return current;
    };
    const ends = new Map(
      named.flatMap((id) => {
        const end = endOf(id);
        return end === id ? [] : [[id, end] as const];
      }),
    );
    const rows = await rowsById([...ends.values()], on);
    // Every file at once: each is written towards a marker first, so
    // one file's new address is never taken for another's old one.
    let out = text;
    const markers: [marker: string, id: string][] = [];
    const replaced: MediaRestored["replaced"] = [];
    for (const [fromId, toId] of ends) {
      const to = rows.get(toId);
      if (!to) continue;
      const marker = `@@replaced-by-${markers.length}@@`;
      const next = rewriteText(
        out,
        mediaRewrite(fromId, { ...targetOf(to), id: marker }).pairs,
      );
      if (next === out) continue;
      out = next;
      markers.push([marker, to.id]);
      replaced.push({ from: fromId, to: to.id, filename: to.filename });
    }
    for (const [marker, id] of markers) out = out.replaceAll(marker, id);
    return {
      value: markers.length ? (JSON.parse(out) as T) : value,
      replaced,
      ...(await standingOf(out, on, rows)),
    };
  }

  /**
   * The files some content names that aren't in the library: `binned`,
   * the ones in the bin, and `missing`, the addresses of the ones that
   * aren't there at all. A restore asks it of the draft it saved, once
   * instances of deleted components have become plain layers: what
   * those hold was never in the version itself.
   */
  async function standing(value: unknown, on: Reader = db) {
    return standingOf(JSON.stringify(value) ?? "", on);
  }

  return {
    awaitReplaces,
    restoredWith,
    standing,
  };
}

export type MediaRestoreService = ReturnType<typeof createMediaRestore>;
