/**
 * Replace everywhere for the media library (PRD 131, part B):
 * preview and transactional application of address rewrites across all
 * eligible tables (`replacePlan`, `replaceUses`).
 */
import { randomUUID } from "node:crypto";
import {
  type MediaKind,
  type MediaReplacePlan,
  type MediaReplaceUsesResult,
  type MediaUsage,
  mediaErrorCodes,
  mediaVideoLinks,
} from "@repo/contracts";
import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  ne,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { mediaRewrite } from "./rewrite.js";
import {
  codePlace,
  fail,
  kindWords,
  linkColumns,
  listNames,
  type MediaRuntime,
  notFound,
  type Reader,
  type Row,
  replaceLock,
  targetOf,
} from "./shared.js";
import type { MediaUsageService } from "./usage.js";
import { idsNamedIn, sourceKey } from "./usage-index.js";
import type { MediaSource } from "./usage-sources.js";

const { mediaAssets, mediaReplacements } = schema;

type ReplaceOutcome = {
  from: Row;
  to: Row;
  /** The places that stop using the first file. */
  changed: MediaUsage[];
  /** The places that use it still, after the write. */
  left: MediaUsage[];
  /** Agents' changes waiting for review that name it: they refuse it. */
  blocked: MediaUsage[];
};

/** Thrown to undo a Replace everywhere that was only a preview. */
class Preview extends Error {
  constructor(readonly outcome: ReplaceOutcome) {
    super("A preview: nothing is kept");
  }
}

const placeKey = (item: MediaUsage) => `${item.type}:${item.id}`;

/** A page's row without its own head code, draft and published. */
const outsideCode = (row: Record<string, unknown>) => ({
  ...row,
  headCode: null,
  published:
    row.published && typeof row.published === "object"
      ? { ...row.published, headCode: undefined }
      : row.published,
});

/**
 * What Replace everywhere leaves on a row it writes besides the
 * addresses, by what the table keeps:
 *
 * - `updated_at` moves, always. Every editor that checks for a stale
 *   save compares it, so one opened before the replace is refused (409)
 *   instead of saving the first file back.
 * - `published_at` moves with it where the row keeps a published copy
 *   beside its draft (`published: "copy"`) and the two were in step:
 *   "updated after it was published" reads as unpublished changes
 *   there, and a replace, which writes both copies, isn't one. A row
 *   that had unpublished changes keeps its published date, and them.
 *   Where `published_at` is the day the row first went live ("first":
 *   an answer, a term, a post, a product), it stays.
 * - `updated_by` is the admin, wherever the table keeps it.
 * - An agent's revision waiting on the row (an answer's, a term's) that
 *   was based on the row as it stood is based on it still: one that
 *   names the file has already refused the replace, so this one doesn't,
 *   and publishing it brings nothing back. The date is set on the
 *   revision as the write leaves it (`written`, the column after its
 *   addresses are rewritten), never on the stored one in its place, so
 *   the two changes can't undo each other.
 */
function stamps(
  table: MediaSource["table"],
  published: MediaSource["published"],
  at: Date,
  actorId?: string,
  written: Record<string, unknown> = {},
) {
  const columns = getTableColumns(table);
  const set: Record<string, unknown> = {};
  const { updatedAt, publishedAt, agentRevision } = columns;
  if (updatedAt) {
    // Compared as the server reads them, to the millisecond.
    const was = sql`date_trunc('milliseconds', ${updatedAt})`;
    set.updatedAt = at;
    if (publishedAt && published === "copy")
      set.publishedAt = sql`case when date_trunc('milliseconds', ${publishedAt}) >= ${was} then ${at.toISOString()}::timestamptz else ${publishedAt} end`;
    if (agentRevision) {
      const revision =
        (written.agentRevision as SQL | undefined) ?? sql`${agentRevision}`;
      set.agentRevision = sql`case when (${agentRevision}->>'baseUpdatedAt')::timestamptz = ${was} then jsonb_set(${revision}, '{baseUpdatedAt}', to_jsonb(${at.toISOString()}::text)) else ${revision} end`;
    }
  }
  if (columns.updatedBy && actorId) set.updatedBy = actorId;
  return set;
}

/**
 * The pages a rewrite will write, by what it changes: the page itself
 * (`rest`: its content, its published copy, its share image) and its own
 * head code, draft or published (`code`), which Used on names apart.
 */
async function pageParts(on: Reader, written: string) {
  const { pages } = schema;
  const { rows } = (await on.execute(
    sql`select ${pages.id} as id, (coalesce(${pages.headCode}, '') || ' ' || coalesce(${pages.published}->>'headCode', '')) ~ ${written} as code, ((to_jsonb(${pages}) - 'head_code') #- '{published,headCode}')::text ~ ${written} as rest from ${pages} where ${pages}::text ~ ${written}`,
  )) as unknown as { rows: { id: string; code: boolean; rest: boolean }[] };
  return {
    code: new Set(rows.filter((row) => row.code).map((row) => row.id)),
    rest: new Set(rows.filter((row) => row.rest).map((row) => row.id)),
  };
}

export function createMediaReplace(
  runtime: MediaRuntime,
  usage: Pick<
    MediaUsageService,
    "sources" | "placedBy" | "readUses" | "usagesFrom" | "forgetUses"
  >,
) {
  const { db, options, now, find } = runtime;
  const { sources, placedBy, readUses, usagesFrom, forgetUses } = usage;
  const previewLockMs = Math.round(options.previewTimeouts?.lockMs ?? 2000);
  const previewStatementMs = Math.round(
    options.previewTimeouts?.statementMs ?? 5000,
  );

  /**
   * Replace everywhere, done for real or only tried (`keep` false): the
   * same write either way, in a transaction that's rolled back for a
   * preview, so what the preview says will change is exactly what does.
   *
   * The write, in every source not marked `manual` or `blocks`, in every
   * text and JSON column of the rows that hold one of these forms (no
   * other row is written):
   *
   * - its address `/media/<id>/original.<ext>`, with the `?v=` it was
   *   cached under, becomes the second file's canonical address;
   * - a size, `/media/<id>/<width>.webp`, stays that width on the second
   *   file when it has sizes, and is its own address when it has none;
   * - a video's `media:<id>` becomes the second's;
   * - its place in a bucket, `<id>/<revision>/original.<ext>` or
   *   `…/<width>.webp`, becomes the second file's current revision and
   *   public file, the host left as it was, when the second file has a
   *   bucket address to give (sizes, or a video).
   *
   * And a video that had it as poster, captions or other format points at
   * the second file, where the second file may be that (see linkChanges:
   * an other format is the other type, and never the video itself).
   *
   * Not written: a file kept by id elsewhere (an episode's audio, the
   * podcast's artwork, a profile photo), a demo clip named by its key, the
   * docs, the `manual` sources, and any other way of naming it. Those are
   * what's `left`. A place that changed and still names the file is in
   * `changed` and in `left`.
   *
   * `updated_by` is the admin on the rows that changed, and `updated_at`
   * moves on every one of them, so an editor opened before the replace is
   * refused its save (409) rather than putting the first file back. Where
   * the row keeps a published copy beside its draft and the two were in
   * step, `published_at` moves with it, so nothing reads as unpublished
   * changes that wasn't (see `stamps`). A row saved with another (a
   * product's variant) moves that row's date too.
   *
   * The replacement is recorded in `media_replacements`, in the same
   * transaction: history isn't rewritten, and a version restored later is
   * taken through it (see restoredWith).
   */
  async function replaceIn(
    fromId: string,
    toId: string,
    { keep, actorId }: { keep: boolean; actorId?: string },
  ): Promise<ReplaceOutcome> {
    const [from, to] = await Promise.all([find(fromId), find(toId)]);
    if (!from || !to) throw notFound();
    if (from.id === to.id)
      throw fail(400, "Pick a different file to replace it with");
    if (from.kind !== to.kind)
      throw fail(
        409,
        `Replace ${kindWords[from.kind as MediaKind] ?? "a file"} with another of the same kind: ${to.filename} is ${kindWords[to.kind as MediaKind] ?? "a file"}.`,
        mediaErrorCodes.kindMismatch,
      );
    if (to.deletedAt)
      throw fail(
        409,
        `${to.filename} is in the bin. Restore it first.`,
        "CONFLICT",
      );
    // A private file opens only through a signed link: pages would hold an
    // address that answers 404.
    if (to.visibility !== "public")
      throw fail(
        409,
        `${to.filename} is a private file (a member's own). Pick one of the site's files.`,
        "CONFLICT",
      );
    const id = from.id;
    // Each form of its address and what it becomes (see mediaRewrite). A
    // row is written only if one of them is in it (`written`), so nothing
    // is marked as updated that wasn't.
    const { pairs, written, named } = mediaRewrite(id, targetOf(to));
    const at = now();
    const byKey = new Map(
      sources.all.map((source) => [sourceKey(source), source]),
    );
    try {
      return await db.transaction(async (tx) => {
        // A preview holds what it writes until it's undone. It doesn't
        // queue behind someone's save, and nothing in it runs long.
        if (!keep) {
          await tx.execute(
            sql.raw(`set local lock_timeout = '${previewLockMs}ms'`),
          );
          await tx.execute(
            sql.raw(`set local statement_timeout = '${previewStatementMs}ms'`),
          );
        }
        // Alone with the record of replacements until it commits (see
        // replaceLock). A preview keeps nothing, so it doesn't queue.
        else await tx.execute(replaceLock(false));
        const read = async () => {
          const known = {
            ...(await readUses(true, [id], tx)),
            fresh: true,
            behind: false,
          };
          return {
            known,
            usedOn: (await usagesFrom(known, [id], tx)).get(id) ?? [],
          };
        };
        const before = await read();
        // Agents' changes waiting for review: a pending page edit or tool
        // call, and an agent's revision of an answer or a term, which is
        // kept on the row itself.
        const blocked = before.usedOn.filter(
          (item) =>
            item.type === "proposal" ||
            byKey.get(placedBy.get(item) ?? "")?.blocks,
        );
        for (const source of sources.all) {
          const key = sourceKey(source);
          if (
            source.blocks &&
            before.known.index.get(key)?.has(id) &&
            !blocked.some(
              (item) => item.type === "proposal" || placedBy.get(item) === key,
            )
          )
            blocked.push({
              type: "proposal",
              id: key,
              title: source.label,
              path: "",
              edit: source.edit,
            });
          const columns = getTableColumns(source.table);
          if (!("agentRevision" in columns)) continue;
          const [waiting] = (
            await tx.execute(
              sql`select 1 from ${source.table} where ${columns.agentRevision}::text ~ ${named} limit 1`,
            )
          ).rows;
          if (waiting)
            blocked.push({
              type: "proposal",
              id: `${key}:revision`,
              title: `An agent's revision waiting for review (${source.label.toLowerCase()})`,
              path: "",
              edit: source.edit,
            });
        }
        if (blocked.length) {
          if (keep)
            throw fail(
              409,
              `${listNames(blocked.map((each) => each.title))} ${blocked.length === 1 ? "is" : "are"} waiting for review and ${blocked.length === 1 ? "uses" : "use"} ${from.filename}. Approve or dismiss ${blocked.length === 1 ? "it" : "them"} first.`,
              mediaErrorCodes.replaceBlocked,
            );
          // Nothing would be written: every place is left as it is.
          throw new Preview({
            from,
            to,
            changed: [],
            left: before.usedOn.filter((item) => !blocked.includes(item)),
            blocked,
          });
        }
        // An agent's page edit that's waiting and doesn't name the file
        // (one that does has refused the replace) was read against the
        // page as it stood. Its base moves with the page's date, so it's
        // as ready to accept after the replace as it was before.
        await tx
          .update(schema.pageEdits)
          .set({ baseUpdatedAt: at })
          .where(
            and(
              eq(schema.pageEdits.status, "pending"),
              sql`exists (select 1 from ${schema.pages} where ${schema.pages.id} = ${schema.pageEdits.pageId} and date_trunc('milliseconds', ${schema.pages.updatedAt}) = date_trunc('milliseconds', ${schema.pageEdits.baseUpdatedAt}) and ${schema.pages}::text ~ ${written})`,
            ),
          );
        // The places the write changed, as usages() names them
        // (`type:id`): a place that changed and still names the file (by
        // a form that isn't written) changed in part.
        const touched = new Set<string>();
        // By source, the changed rows that still name the file (by a form
        // that isn't written), and how many they are.
        const inPart = new Map<string, { keys: Set<string>; rows: number }>();
        for (const source of sources.all) {
          if (source.manual || source.blocks || source.addresses === false)
            continue;
          const columns = getTableColumns(source.table);
          const set: Record<string, unknown> = {};
          for (const [key, column] of Object.entries(columns)) {
            const type = column.getSQLType();
            const cast =
              type === "jsonb"
                ? sql`::jsonb`
                : type === "json"
                  ? sql`::json`
                  : null;
            // Keys and columns the database works out itself stay as they
            // are.
            if (
              (type !== "text" && !cast) ||
              column.primary ||
              column.generated
            )
              continue;
            let text = sql`${column}::text`;
            for (const [pattern, into] of pairs)
              text = sql`regexp_replace(${text}, ${pattern}, ${into}, 'g')`;
            set[key] = sql`${text}${cast ?? sql``}`;
          }
          if (!Object.keys(set).length) continue;
          // The row's dates, and who changed it (see stamps).
          Object.assign(
            set,
            stamps(source.table, source.published, at, actorId, set),
          );
          // A page's own head code is a place of its own: which of the two
          // a row's write changes is read before it.
          const parts =
            source.table === schema.pages ? await pageParts(tx, written) : null;
          // The rows to write: the ones that count as a use, or every row
          // for a source whose other rows can come back (a deleted
          // component's kept copy, see `rewrites`).
          const writing = and(
            sql`${source.table}::text ~ ${written}`,
            source.rewrites === "all" ? undefined : source.where?.(at),
          );
          // The row these are saved with is locked first, in id order: its
          // own save takes it before its rows (a product, then its
          // variants), and the other way round the two would wait on each
          // other.
          const parentId = source.parent
            ? getTableColumns(source.parent.table).id
            : undefined;
          if (source.parent && parentId)
            await tx
              .select({ id: parentId })
              .from(source.parent.table)
              .where(
                inArray(
                  parentId,
                  tx
                    .select({ id: source.parent.key })
                    .from(source.table)
                    .where(writing),
                ),
              )
              .orderBy(asc(parentId))
              .for("no key update");
          const rows = (await tx
            .update(source.table)
            .set(set)
            .where(writing)
            .returning()) as Record<string, unknown>[];
          // That row has the stale-save check: its date moves too (a
          // product's, for its variants).
          if (source.parent && parentId && rows.length) {
            const { table, id: parentOf } = source.parent;
            const moved = stamps(
              table,
              sources.all.find((each) => each.table === table)?.published,
              at,
              actorId,
            );
            if (Object.keys(moved).length)
              await tx
                .update(table)
                .set(moved)
                .where(
                  inArray(parentId, [
                    ...new Set(rows.map((row) => parentOf(row as never))),
                  ]),
                );
          }
          // The places these rows are: named by the source itself, or, for
          // a source coreUsages names, the place it gives each row (its
          // own id, or the one `places` reads: a translation's is its
          // answer's with the language).
          const describe = source.describe as
            | ((row: unknown) => MediaUsage)
            | undefined;
          const placeIds = describe
            ? []
            : source.places
              ? await source.places(rows as never[], tx)
              : rows.map((row) => (typeof row.id === "string" ? row.id : null));
          for (const [index, row] of rows.entries()) {
            const place = describe?.(row);
            const placeId = placeIds[index];
            const keys = place
              ? [placeKey(place)]
              : parts
                ? [
                    ...(parts.rest.has(row.id as string)
                      ? [`page:${row.id}`]
                      : []),
                    ...(parts.code.has(row.id as string)
                      ? [`page:${row.id}${codePlace}`]
                      : []),
                  ]
                : placeId
                  ? [`${source.yields}:${placeId}`]
                  : [];
            for (const key of keys) touched.add(key);
            // Still named, somewhere a place of its own doesn't cover (a
            // page's head code is one).
            if (
              !idsNamedIn(JSON.stringify(parts ? outsideCode(row) : row)).has(
                id,
              )
            )
              continue;
            const part = inPart.get(sourceKey(source)) ?? {
              keys: new Set<string>(),
              rows: 0,
            };
            for (const key of keys) part.keys.add(key);
            part.rows += 1;
            inPart.set(sourceKey(source), part);
          }
        }
        // A video that played with the first file plays with the second,
        // where the second can be that: a poster is an image and captions
        // are captions by the same-kind rule, and an other format is the
        // other type of video, never the video itself.
        for (const link of mediaVideoLinks) {
          const column = mediaAssets[linkColumns[link]];
          const videos = await tx
            .update(mediaAssets)
            .set({ [linkColumns[link]]: to.id, updatedAt: at })
            .where(
              and(
                eq(column, id),
                ne(mediaAssets.id, to.id),
                link === "alternate"
                  ? ne(mediaAssets.mime, to.mime)
                  : undefined,
              ),
            )
            .returning({ id: mediaAssets.id });
          for (const video of videos) touched.add(`media:${video.id}`);
        }
        // Kept for the versions in history, which aren't rewritten: one
        // restored later is taken through this (see restoredWith). A
        // preview's is undone with the rest.
        //
        // Its time is taken now, after the rows are written, not when the
        // replace began: a version published in between (its save held a
        // row this waited for) holds the first file and is dated before
        // this, so restoring it still goes through the replacement.
        await tx.insert(mediaReplacements).values({
          id: randomUUID(),
          fromId: id,
          toId: to.id,
          createdAt: now(),
          createdBy: actorId ?? null,
        });
        const after = await read();
        const still = new Set(after.usedOn.map(placeKey));
        const wasTouched = (item: MediaUsage) => touched.has(placeKey(item));
        // What's left is named by its place. A row that changed and still
        // names the file in a column nothing describes (a page's
        // description) isn't among the places read afterwards, or reads
        // as the source's own name ("A page"): it's the place it was
        // before the write, so it's in both lists.
        const left = [...after.usedOn];
        for (const [key, part] of inPart) {
          const source = byKey.get(key);
          if (!source) continue;
          const places = before.usedOn.filter(
            (each) =>
              !still.has(placeKey(each)) && part.keys.has(placeKey(each)),
          );
          for (const place of places)
            if (!left.includes(place)) left.push(place);
          // The source's own name stays only for another row that names it.
          const generic = left.findIndex(
            (item) => item.id === key && placedBy.get(item) === key,
          );
          if (generic < 0 || !places.length || source.ids?.length) continue;
          const [others] = (
            await tx.execute(
              sql`select count(*)::int as value from ${source.table} where ${and(sql`${source.table}::text ~ ${named}`, source.where?.(at))}`,
            )
          ).rows as { value: number }[];
          if ((others?.value ?? 0) <= part.rows) left.splice(generic, 1);
        }
        const outcome: ReplaceOutcome = {
          from,
          to,
          // Every place the write changed: the ones that no longer use the
          // file, and the ones that changed and still name it another way
          // (those are in `left` too, for what remains).
          changed: before.usedOn.filter(
            (item) => !still.has(placeKey(item)) || wasTouched(item),
          ),
          left,
          blocked: [],
        };
        if (!keep) throw new Preview(outcome);
        return outcome;
      });
    } catch (error) {
      if (error instanceof Preview) return error.outcome;
      // The preview gave up waiting for a row someone is saving (55P03),
      // or one of its statements ran out of time (57014). A save that
      // held one row and wanted another this held is the same thing met
      // from both sides (40P01, a deadlock: Postgres undoes this one), in
      // a preview or the replace itself. Either way nothing was changed,
      // and each says which it was.
      const code = (error as { cause?: { code?: string }; code?: string })
        ?.cause?.code;
      if ((!keep && code === "55P03") || code === "40P01")
        throw fail(
          409,
          "Something that uses this file is being saved just now. Try again in a moment.",
          "CONFLICT",
        );
      if (!keep && code === "57014")
        throw fail(
          409,
          "Checking where this file is used took too long, so nothing was changed. Try again in a moment.",
          "CONFLICT",
        );
      throw error;
    }
  }

  /**
   * Replace everywhere (part B), tried and undone: the places that would
   * stop using `fromId` (`rewritten`), the ones that would still use it
   * (`manual`: change those by hand) and the agents' changes that refuse
   * it (`blocked`). It's the write itself, rolled back (see replaceIn),
   * so it can't promise a change the write doesn't make.
   */
  async function replacePlan(
    fromId: string,
    toId: string,
  ): Promise<MediaReplacePlan> {
    const outcome = await replaceIn(fromId, toId, { keep: false });
    return {
      rewritten: outcome.changed,
      manual: outcome.left,
      blocked: outcome.blocked,
    };
  }

  /**
   * Gives one file's uses to another of the same kind, in one transaction
   * (see replaceIn for exactly what's written). Refused (409) while an
   * agent's change that names it waits for review, for another kind, and
   * for a target that's private or in the bin. Returns the places changed
   * and the places still using the first file.
   */
  async function replaceUses(
    fromId: string,
    toId: string,
    actorId?: string,
  ): Promise<MediaReplaceUsesResult> {
    const outcome = await replaceIn(fromId, toId, { keep: true, actorId });
    forgetUses();
    return { changed: outcome.changed, left: outcome.left };
  }

  return {
    replacePlan,
    replaceUses,
  };
}

export type MediaReplaceService = ReturnType<typeof createMediaReplace>;
