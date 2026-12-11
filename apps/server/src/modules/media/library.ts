/**
 * Media library listing, uploads, in-place replacement, metadata updates,
 * video companions, demo clip adoption, and bulk folder moves (PRD 44, 89, 131).
 */
import { randomUUID } from "node:crypto";
import {
  type MediaBulkMoveResult,
  type MediaKind,
  type MediaList,
  type MediaMime,
  type MediaSelection,
  type MediaUpdate,
  type MediaUsage,
  type MediaVideoLink,
  mediaErrorCodes,
  mediaIdPattern,
  mediaKinds,
  mediaLimits,
  type mediaListQuerySchema,
  mediaSelectAllLimit,
  mediaTypes,
  mediaVideoLinkKinds,
  mediaVideoLinks,
} from "@repo/contracts";
import {
  and,
  count,
  eq,
  ilike,
  inArray,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { z } from "zod";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { MediaFilesService } from "./files.js";
import {
  escapeLike,
  fail,
  inBin,
  inLibrary,
  kindWords,
  linkColumns,
  linkKindWords,
  linkNames,
  type MediaAdoptAction,
  type MediaFileColumns,
  type MediaFilters,
  type MediaRuntime,
  type MediaScope,
  mediaFileColumns,
  mediaKeysOf,
  missingAlt,
  newestFirst,
  newRevision,
  notFound,
  prepareMediaFile,
  publicLibrary,
  type Row,
  type WithoutBin,
} from "./shared.js";
import type { MediaUsageService } from "./usage.js";

const { mediaAssets } = schema;

export function createMediaLibrary(
  runtime: MediaRuntime,
  usage: Pick<MediaUsageService, "knownUses" | "usagesFrom" | "usagesOf">,
  files: Pick<MediaFilesService, "store" | "removeQuietly" | "retireLater">,
) {
  const {
    db,
    storage,
    status,
    now,
    companionsOf,
    toAsset,
    find,
    siteMedia,
    assertWritable,
  } = runtime;

  /** An asset with its uploader and, unless it's brand new, where it's used. */
  async function withDetails(row: Row, { isNew = false } = {}) {
    const [[uploader], used, companions] = await Promise.all([
      row.uploadedBy
        ? db
            .select({ id: schema.user.id, name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.id, row.uploadedBy))
        : [],
      isNew ? new Map<string, MediaUsage[]>() : usage.usagesOf([row.id]),
      companionsOf([row]),
    ]);
    return toAsset(row, used.get(row.id) ?? [], uploader ?? null, companions);
  }

  /**
   * What a change to a video's companions sets, checked: only a video has
   * them, each is a file of the right kind, never the video itself, and
   * its other format is the other type (a WebM for an MP4).
   */
  async function linkChanges(row: Row, change: MediaUpdate) {
    const set: Partial<
      Record<(typeof linkColumns)[MediaVideoLink], string | null>
    > = {};
    for (const link of mediaVideoLinks) {
      const value = change[link];
      if (value === undefined) continue;
      if (value !== null && row.kind !== "video")
        throw fail(
          400,
          "Only a video has a poster, captions or another format.",
          "INVALID_REQUEST",
        );
      if (value === null) {
        set[linkColumns[link]] = null;
        continue;
      }
      if (value === row.id)
        throw fail(
          400,
          `A video can't be ${linkNames[link].replace("its", "its own")}.`,
          "INVALID_REQUEST",
        );
      const other = await find(value);
      if (!other)
        throw fail(400, "That file isn't in the library.", "NOT_FOUND");
      if (other.kind !== mediaVideoLinkKinds[link])
        throw fail(
          400,
          `A video's ${linkNames[link].slice(4)} must be ${linkKindWords[link]}; ${other.filename} isn't.`,
          "INVALID_REQUEST",
        );
      if (link === "alternate" && other.mime === row.mime)
        throw fail(
          400,
          `The other format must be ${row.mime === "video/webm" ? "an MP4" : "a WebM"}: this video is already ${mediaTypes[row.mime as MediaMime]?.label ?? row.mime}.`,
          "INVALID_REQUEST",
        );
      set[linkColumns[link]] = value;
    }
    return set;
  }

  /**
   * Refuses to make a video the same type as its other format, either way
   * round, as linking one would (see linkChanges).
   */
  async function assertOtherFormat(row: Row, mime: MediaMime) {
    const label = mediaTypes[mime].label;
    const clash = await db
      .select({ id: mediaAssets.id, filename: mediaAssets.filename })
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.mime, mime),
          or(
            row.alternateId ? eq(mediaAssets.id, row.alternateId) : sql`false`,
            eq(mediaAssets.alternateId, row.id),
          ),
        ),
      )
      .limit(1);
    const [other] = clash;
    if (other)
      throw fail(
        409,
        `${other.filename} is this video's other format, and it's ${label} too. Replace this one with ${row.mime === "video/webm" ? "a WebM" : "an MP4"}, or take ${other.filename} off as its other format first.`,
        mediaErrorCodes.kindMismatch,
      );
  }

  /** The rows a list's filters show, before the Used filter (see list). */
  function matching(query: MediaFilters, privacy: Privacy, publicOnly = false) {
    const shown = and(
      siteMedia(privacy),
      publicOnly ? publicLibrary : undefined,
    );
    const filters: SQL[] = shown ? [shown] : [];
    if (query.q) {
      const like = `%${escapeLike(query.q)}%`;
      filters.push(
        or(
          ilike(mediaAssets.filename, like),
          ilike(mediaAssets.alt, like),
        ) as SQL,
      );
    }
    if (query.kind) filters.push(eq(mediaAssets.kind, query.kind));
    if (query.folder !== undefined)
      filters.push(eq(mediaAssets.folder, query.folder));
    if (query.missingAlt) filters.push(missingAlt);
    // The library, or the bin (PRD 131): never both.
    filters.push(query.binned ? inBin : inLibrary);
    return { shown, where: and(...filters) };
  }

  /** Every file these filters show, newest first. */
  async function idsOf(where: SQL | undefined) {
    const rows = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(where)
      .orderBy(...newestFirst);
    return rows.map((row) => row.id);
  }

  async function list(
    query: WithoutBin<z.output<typeof mediaListQuerySchema>>,
    { privacy = fullView, publicOnly = false }: MediaScope = {},
  ): Promise<MediaList> {
    const { shown, where } = matching(query, privacy, publicOnly);
    const at = (query.page - 1) * query.pageSize;
    // One reading of what's used serves the filter and this page's marks.
    // The Used filter picks this page's files by id: where a file is used
    // lives in pages, answers and the rest, not in a column.
    const known = await usage.knownUses({ strict: Boolean(query.used) });
    const among = query.used
      ? (await idsOf(where)).filter(
          (id) => known.used.has(id) === (query.used === "used"),
        )
      : null;
    const pageIds = among?.slice(at, at + query.pageSize);
    const assets = db
      .select({
        asset: mediaAssets,
        uploader: { id: schema.user.id, name: schema.user.name },
      })
      .from(mediaAssets)
      .leftJoin(schema.user, eq(schema.user.id, mediaAssets.uploadedBy));
    // The filters' counts are the library's; the bin has one of its own.
    const live = and(shown, inLibrary);
    const [rows, [total], folders, kinds, [missing], [bin]] = await Promise.all(
      [
        pageIds
          ? pageIds.length
            ? assets
                .where(inArray(mediaAssets.id, pageIds))
                .orderBy(...newestFirst)
            : []
          : assets
              .where(where)
              .orderBy(...newestFirst)
              .limit(query.pageSize)
              .offset(at),
        among
          ? [{ value: among.length }]
          : db.select({ value: count() }).from(mediaAssets).where(where),
        db
          .select({ name: mediaAssets.folder, count: count() })
          .from(mediaAssets)
          .where(and(ne(mediaAssets.folder, ""), live))
          .groupBy(mediaAssets.folder)
          .orderBy(mediaAssets.folder),
        db
          .select({ kind: mediaAssets.kind, count: count() })
          .from(mediaAssets)
          .where(live)
          .groupBy(mediaAssets.kind),
        db
          .select({ value: count() })
          .from(mediaAssets)
          .where(and(missingAlt, live)),
        db
          .select({ value: count() })
          .from(mediaAssets)
          .where(and(shown, inBin)),
      ],
    );
    const [used, companions] = await Promise.all([
      usage.usagesFrom(
        known,
        rows.map(({ asset }) => asset.id),
      ),
      companionsOf(rows.map(({ asset }) => asset)),
    ]);
    const counts = {
      all: 0,
      image: 0,
      video: 0,
      document: 0,
      captions: 0,
      font: 0,
      audio: 0,
      other: 0,
      missingAlt: missing?.value ?? 0,
      binned: bin?.value ?? 0,
    };
    for (const each of kinds) {
      counts.all += each.count;
      if ((mediaKinds as readonly string[]).includes(each.kind))
        counts[each.kind as MediaKind] += each.count;
    }
    return {
      assets: rows.map(({ asset, uploader }) =>
        toAsset(
          asset,
          used.get(asset.id) ?? [],
          uploader?.id ? { id: uploader.id, name: uploader.name } : null,
          companions,
        ),
      ),
      total: total?.value ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      folders,
      counts,
      limits: {
        image: mediaLimits.bytes.image,
        video: mediaLimits.bytes.video,
        document: mediaLimits.bytes.document,
      },
      storage: status,
      // The marks come from a reading that was being replaced: ask again
      // in a moment for the new one.
      ...(known.behind ? { usageBehind: true } : {}),
    };
  }

  /**
   * Every file the filters show, across pages, for "Select all" (PRD
   * 131): its id and whether something uses it, newest first, up to
   * mediaSelectAllLimit of them.
   */
  async function selection(
    query: MediaFilters,
    { privacy = fullView, publicOnly = false }: MediaScope = {},
  ): Promise<MediaSelection> {
    const { where } = matching(query, privacy, publicOnly);
    const [all, known] = await Promise.all([
      idsOf(where),
      usage.knownUses({ strict: Boolean(query.used) }),
    ]);
    const ids = query.used
      ? all.filter((id) => known.used.has(id) === (query.used === "used"))
      : all;
    return {
      files: ids
        .slice(0, mediaSelectAllLimit)
        .map((id) => ({ id, inUse: known.used.has(id) })),
      total: ids.length,
    };
  }

  async function get(
    id: string,
    { privacy = fullView, publicOnly = false }: MediaScope = {},
  ) {
    const row = await find(id);
    if (!row) throw notFound();
    if (publicOnly && (row.visibility !== "public" || row.deletedAt))
      throw notFound();
    const shown = siteMedia(privacy);
    if (shown) {
      const [site] = await db
        .select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.id, id), shown));
      if (!site) throw notFound();
    }
    return withDetails(row);
  }

  async function upload(
    actorId: string,
    input: {
      filename: string;
      folder?: string;
      // Private files open only through signed links (a member's profile
      // photo, PRD 101). Public unless asked.
      visibility?: "public" | "private";
    },
    bytes: Uint8Array,
  ) {
    assertWritable();
    const prepared = await prepareMediaFile(bytes);
    const id = randomUUID().replaceAll("-", "");
    const revision = newRevision();
    const keys = await files.store(id, revision, prepared);
    try {
      const [row] = await db
        .insert(mediaAssets)
        .values({
          id,
          revision,
          filename: input.filename,
          folder: input.folder ?? "",
          visibility: input.visibility ?? "public",
          uploadedBy: actorId,
          ...mediaFileColumns(prepared),
        })
        .returning();
      if (!row) throw new Error("The new file's row wasn't returned");
      return withDetails(row, { isNew: true });
    } catch (error) {
      await files.removeQuietly(keys, "an upload that wasn't saved");
      throw error;
    }
  }

  /** A new file for an asset, keeping its address, alt text and where it's used. */
  async function replace(
    id: string,
    filename: string | undefined,
    bytes: Uint8Array,
  ) {
    assertWritable();
    const row = await find(id);
    if (!row) throw notFound();
    const prepared = await prepareMediaFile(bytes);
    if (prepared.kind !== row.kind)
      throw fail(
        409,
        `Replace ${row.kind === "image" ? "an image" : `a ${row.kind}`} with another ${row.kind}: this file is ${mediaTypes[prepared.mime].label}. Upload it as a new file instead.`,
        mediaErrorCodes.kindMismatch,
      );
    if (row.kind === "video" && prepared.mime !== row.mime)
      await assertOtherFormat(row, prepared.mime);
    const revision = newRevision();
    const keys = await files.store(id, revision, prepared);
    const [updated] = await db
      .update(mediaAssets)
      .set({
        ...mediaFileColumns(prepared),
        revision,
        filename,
        updatedAt: now(),
      })
      // Unless someone else replaced it meanwhile.
      .where(
        and(eq(mediaAssets.id, id), eq(mediaAssets.revision, row.revision)),
      )
      .returning();
    if (!updated) {
      await files.removeQuietly(keys, "a replacement that lost a race");
      throw fail(
        409,
        "Someone else replaced this file just now. Reload to see it.",
        "CONFLICT",
      );
    }
    files.retireLater(id, mediaKeysOf(row));
    return withDetails(updated);
  }

  async function update(id: string, change: MediaUpdate) {
    const { poster, captions, alternate, ...fields } = change;
    let links = {};
    if ([poster, captions, alternate].some((each) => each !== undefined)) {
      const current = await find(id);
      if (!current) throw notFound();
      links = await linkChanges(current, change);
    }
    const [row] = await db
      .update(mediaAssets)
      .set({ ...fields, ...links, updatedAt: now() })
      .where(eq(mediaAssets.id, mediaIdPattern.test(id) ? id : ""))
      .returning();
    if (!row) throw notFound();
    return withDetails(row);
  }

  /**
   * Points the asset at a known id to a revision whose files are already
   * in storage, as the demo publisher does (PRD 89; see demo/publish.ts):
   * it creates the asset, replaces its file in place (keeping its
   * address), only renames it, or keeps it as it is. Every file of the
   * revision must be there, kept or not, so a row never points at
   * nothing. Without `apply` it only says what it would do.
   *
   * A replaced revision's files aren't removed: they're returned, for the
   * caller to remove once pages still loading them are done (`replace`
   * keeps them for retireAfterMs; the publisher removes them on its next
   * run).
   */
  async function adopt(
    id: string,
    input: {
      filename: string;
      folder: string;
      alt: string;
      revision: string;
      columns: MediaFileColumns;
    },
    { apply }: { apply: boolean },
  ): Promise<{
    action: MediaAdoptAction;
    /** The revision's files that aren't in storage. */
    missing: string[];
    /** The replaced revision, and its files to remove later. */
    previous: { revision: string; keys: string[] } | null;
  }> {
    assertWritable();
    if (!mediaIdPattern.test(id)) throw notFound();
    const { columns } = input;
    const row = await find(id);
    if (row && row.revision !== input.revision && row.kind !== columns.kind)
      throw fail(
        409,
        `${row.filename} is ${kindWords[row.kind as MediaKind] ?? "a file"}; this file is ${mediaTypes[columns.mime].label}.`,
        mediaErrorCodes.kindMismatch,
      );
    const keys = mediaKeysOf({ id, revision: input.revision, ...columns });
    const present = await Promise.all(keys.map((key) => storage.head(key)));
    const missing = keys.filter((_, index) => !present[index]);
    const named = {
      filename: input.filename,
      folder: input.folder,
      alt: input.alt,
    };
    const action: MediaAdoptAction = !row
      ? "create"
      : row.revision !== input.revision
        ? "replace"
        : row.filename === named.filename &&
            row.folder === named.folder &&
            row.alt === named.alt
          ? "keep"
          : "rename";
    const previous =
      row && action === "replace"
        ? { revision: row.revision, keys: mediaKeysOf(row) }
        : null;
    if (!apply) return { action, missing, previous };
    if (missing.length)
      throw fail(
        409,
        `${input.filename} (${id}) can't point at revision ${input.revision}: ${missing.length} of its ${keys.length} files ${missing.length === 1 ? "isn't" : "aren't"} in storage (${missing.join(", ")}). Upload them first.`,
        mediaErrorCodes.filesMissing,
      );
    if (action === "keep") return { action, missing, previous };
    if (action === "rename") {
      await db
        .update(mediaAssets)
        .set({ ...named, updatedAt: now() })
        .where(eq(mediaAssets.id, id));
      return { action, missing, previous };
    }
    const values = {
      ...columns,
      ...named,
      revision: input.revision,
      updatedAt: now(),
    };
    if (action === "create") {
      const [made] = await db
        .insert(mediaAssets)
        .values({ id, visibility: "public", ...values })
        .onConflictDoNothing()
        .returning({ id: mediaAssets.id });
      if (!made)
        throw fail(
          409,
          `${input.filename} (${id}) was added by someone else just now. Run it again.`,
          "CONFLICT",
        );
      return { action, missing, previous };
    }
    const [updated] = await db
      .update(mediaAssets)
      .set(values)
      // Unless someone else replaced it meanwhile.
      .where(
        and(
          eq(mediaAssets.id, id),
          eq(mediaAssets.revision, row?.revision ?? ""),
        ),
      )
      .returning({ id: mediaAssets.id });
    if (!updated)
      throw fail(
        409,
        `Someone else replaced ${input.filename} (${id}) just now. Run it again.`,
        "CONFLICT",
      );
    return { action, missing, previous };
  }

  /** Puts these files in one folder ("" takes them out of theirs). */
  async function moveMany(
    ids: string[],
    folder: string,
  ): Promise<MediaBulkMoveResult> {
    const asked = [...new Set(ids)];
    const wanted = asked.filter((id) => mediaIdPattern.test(id));
    const rows = wanted.length
      ? await db
          .update(mediaAssets)
          .set({ folder, updatedAt: now() })
          .where(and(inArray(mediaAssets.id, wanted), inLibrary))
          .returning({ id: mediaAssets.id })
      : [];
    const moved = new Set(rows.map((row) => row.id));
    return {
      moved: asked.filter((id) => moved.has(id)),
      missing: asked.filter((id) => !moved.has(id)),
    };
  }

  return {
    list,
    selection,
    get,
    upload,
    replace,
    update,
    adopt,
    moveMany,
  };
}

export type MediaLibraryService = ReturnType<typeof createMediaLibrary>;
