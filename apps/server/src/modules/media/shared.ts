/**
 * Shared types, constants, file preparation, signed-URL helpers, and
 * asset/manifest mappers for the media library (PRD 44, 89, 101, 131).
 *
 * Leaf module with zero imports from sibling service sub-modules so every
 * domain module can depend on it cleanly without circular imports.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  type MediaAsset,
  type MediaKind,
  type MediaLinked,
  type MediaManifestEntry,
  type MediaMime,
  type MediaStorageStatus,
  type MediaUsage,
  type MediaVideoLink,
  mediaBinDays,
  mediaErrorCodes,
  mediaIdPattern,
  mediaPath,
  type mediaSelectionQuerySchema,
  mediaSizeProblem,
  mediaStorageUnsetMessage,
  mediaTypes,
  mediaVideoLinkKinds,
  mediaVideoLinks,
  parseVtt,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { Components } from "../components/service.js";
import { prepareImage, UnreadableImageError } from "./images.js";
import { blankMp4Metadata, stripSvgMetadata } from "./metadata.js";
import type { RewriteTarget } from "./rewrite.js";
import { sniff, svgRefusal } from "./sniff.js";
import type { MediaStorage } from "./storage.js";

const { mediaAssets } = schema;

/** How many replacements in a row a restored version is taken through. */
export const replacementChain = 25;
/** What a page's own head code adds to its place's id ("About: custom code"). */
export const codePlace = ":code";
/** The database, or a transaction on it: usage can be read inside one. */
export type Reader = Database | Transaction;

/**
 * Promise.all for queries. On the pool they run side by side. On a
 * transaction they run one after another: it has one connection, queries
 * queued on it at once are deprecated by pg, and if one fails the rest
 * would still run on a client the pool has taken back.
 */
export async function allOf<T extends readonly unknown[]>(
  oneAtATime: boolean,
  queries: T,
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  if (!oneAtATime) return Promise.all(queries);
  const results: unknown[] = [];
  // A query builder runs when it's awaited, not when it's made.
  for (const query of queries) results.push(await query);
  return results as { -readonly [K in keyof T]: Awaited<T[K]> };
}

/** A file the purge removed for good. */
export type PurgedFile = { id: string; filename: string };
/** A file the purge found in use and put back, with the companions that came with it. */
export type RestoredFile = PurgedFile & {
  usedOn: MediaUsage[];
  with: string[];
};
/** A file binned before this is due to be removed. */
export const mediaPurgeBefore = (now: Date) =>
  new Date(now.getTime() - mediaBinDays * 24 * 60 * 60 * 1000);

export type Row = typeof mediaAssets.$inferSelect;
// `binned` (the bin instead of the library) is for the admin's own routes;
// every other caller leaves it out and gets the library.
export type WithoutBin<T> = Omit<T, "binned"> & { binned?: boolean };
export type MediaFilters = WithoutBin<
  z.output<typeof mediaSelectionQuerySchema>
>;
/**
 * Whose view of the library: people masked for a read-only account, and
 * with `publicOnly` (a content editor's) the public files outside the bin.
 */
export type MediaScope = { privacy?: Privacy; publicOnly?: boolean };
// How many files one usage search names (see usages): its pattern lists them.
export const usageBatch = 100;

/** A public doc that plays library videos (PRD 89), for "Used on". */
export type DocVideoUse = {
  slug: string;
  title: string;
  path: string;
  ids: string[];
};

export type MediaOptions = {
  storage: MediaStorage;
  /** Whether uploads can be kept (see mediaStorageStatus); ready by default. */
  status?: MediaStorageStatus;
  /** Signs links to private files (BETTER_AUTH_SECRET). */
  secret: string;
  /** S3_PUBLIC_URL: pages load WebP sizes and videos from the bucket. */
  publicUrl?: string;
  /** How long a replaced file's old revision stays (10 minutes). */
  retireAfterMs?: number;
  /**
   * How old a file must be before the sweep may take it (a day), so a
   * replace still writing its files is never touched.
   */
  sweepAfterMs?: number;
  logger?: Pick<Logger, "warn" | "info">;
  now?: () => Date;
  /**
   * The public docs' videos, read when "Used on" is worked out. `strict`
   * is a delete asking: a reader that can't tell (the docs folder has gone
   * missing) must throw then, not answer "none".
   */
  docVideos?: (how: {
    strict: boolean;
  }) => DocVideoUse[] | Promise<DocVideoUse[]>;
  /**
   * How long the index of used files is kept for lists, marks and the
   * Unused filter (15 seconds; 0 reads it every time). Deletes never use a
   * kept one.
   */
  usageCacheMs?: number;
  /**
   * How long a list waits for a new reading when the kept one is older
   * than that, before it shows the old one and says so (half a second).
   */
  usageWaitMs?: number;
  /**
   * For tests: runs after a bulk delete has put its files in the bin and
   * before it looks at usage again.
   */
  afterBulkBin?: (ids: string[]) => void | Promise<void>;
  /**
   * The published components (PRD 78), to find the images their instances
   * show in tests' variants and audiences' content.
   */
  components?: Pick<Components, "live">;
  /**
   * How long the preview of Replace everywhere waits for a row someone is
   * saving (2 seconds) and for any one statement (5 seconds), for tests.
   */
  previewTimeouts?: { lockMs?: number; statementMs?: number };
};

/** Each companion's column on a video's row. */
export const linkColumns = {
  poster: "posterId",
  captions: "captionsId",
  alternate: "alternateId",
} as const satisfies Record<MediaVideoLink, keyof Row>;
export const linkNames: Record<MediaVideoLink, string> = {
  poster: "its poster",
  captions: "its captions",
  alternate: "its other format",
};
export const linkKindWords: Record<MediaVideoLink, string> = {
  poster: "an image",
  captions: "a WebVTT captions file",
  alternate: "a video",
};

export const kindWords: Record<MediaKind, string> = {
  image: "an image",
  video: "a video",
  document: "a document",
  captions: "a captions file",
  font: "a font",
  audio: "an audio file",
  other: "a file",
};

export const quiet = { warn() {}, info() {} };
export const fail = (
  status: 400 | 404 | 409 | 413 | 415 | 422 | 503,
  message: string,
  code?: string,
) =>
  new HTTPException(status, { message, ...(code ? { cause: { code } } : {}) });
export const notFound = () =>
  fail(404, "That file isn't in the library", "NOT_FOUND");

export const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
export const filePattern = /^(?:original\.[a-z0-9]{2,5}|\d{1,4}\.webp)$/;
export const rendition = /^\d{1,4}\.webp$/;
export const webpFile = (width: number) => `${width}.webp`;
export const newRevision = () => randomBytes(4).toString("hex");

export const missingAlt = and(
  eq(mediaAssets.kind, "image"),
  eq(mediaAssets.alt, ""),
) as SQL;
export const inLibrary = isNull(mediaAssets.deletedAt);
export const inBin = isNotNull(mediaAssets.deletedAt);
/**
 * What a content editor (PRD 83, part B) sees of the library: the public
 * files outside the bin, the ones a page's pictures may be. Not members'
 * private profile photos, which open through signed links, nor the bin.
 */
export const publicLibrary = and(
  eq(mediaAssets.visibility, "public"),
  inLibrary,
) as SQL;
export const newestFirst = [desc(mediaAssets.createdAt), desc(mediaAssets.id)];

/**
 * Checks a file by its bytes and makes what the library keeps of it. An
 * SVG's comments and `<metadata>` are taken out (a new buffer) and an MP4's
 * tags blanked (in the buffer given, which changes): see metadata.ts.
 */
export async function prepareMediaFile(upload: Uint8Array) {
  let bytes = upload;
  const sniffed = sniff(bytes);
  if (!sniffed.ok) throw fail(415, sniffed.reason, mediaErrorCodes.unsupported);
  const { mime, kind } = sniffed;
  const tooLarge = mediaSizeProblem(mime, bytes.length);
  if (tooLarge) throw fail(413, tooLarge, mediaErrorCodes.tooLarge);
  if (mime === "image/svg+xml") {
    // Checked as it's kept: taking a comment out can join what's either side.
    bytes = stripSvgMetadata(bytes);
    const refusal = svgRefusal(bytes);
    if (refusal) throw fail(415, refusal, mediaErrorCodes.unsupported);
  }
  if (mime === "video/mp4") blankMp4Metadata(bytes);
  if (mime === "text/vtt") {
    // Captions are read whole (PRD 89): UTF-8, and WebVTT a browser shows.
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw fail(
        415,
        "This captions file isn't UTF-8 text. Save it as UTF-8 WebVTT and upload it again.",
        mediaErrorCodes.unsupported,
      );
    }
    const vtt = parseVtt(text);
    if (!vtt.ok) throw fail(415, vtt.problem, mediaErrorCodes.unsupported);
  }
  try {
    const image = kind === "image" ? await prepareImage(mime, bytes) : null;
    return { mime, kind, bytes, image };
  } catch (error) {
    if (error instanceof UnreadableImageError)
      throw fail(422, error.message, mediaErrorCodes.unreadable);
    throw error;
  }
}
export type PreparedMediaFile = Awaited<ReturnType<typeof prepareMediaFile>>;

/** What a file's row says about its bytes. */
export const mediaFileColumns = (prepared: PreparedMediaFile) => ({
  mime: prepared.mime as MediaMime,
  kind: prepared.kind as MediaKind,
  bytes: prepared.bytes.length,
  width: prepared.image?.width ?? null,
  height: prepared.image?.height ?? null,
  renditions: (prepared.image?.renditions ?? []).map(
    ({ width, height, bytes }) => ({ width, height, bytes }),
  ),
  placeholder: prepared.image?.placeholder ?? null,
  color: prepared.image?.color ?? null,
});
export type MediaFileColumns = ReturnType<typeof mediaFileColumns>;

export const extensionOf = (mime: string) =>
  mediaTypes[mime as MediaMime]?.extension ?? "bin";

export const originalFile = (row: Pick<Row, "mime">) =>
  `original.${extensionOf(row.mime)}`;

export const keyOf = (row: Pick<Row, "id" | "revision">, file: string) =>
  `${row.id}/${row.revision}/${file}`;

/** Where each of a revision's files is kept: the original, then each WebP size. */
export const mediaKeysOf = (
  row: Pick<Row, "id" | "revision" | "mime" | "renditions">,
) => [
  `${row.id}/${row.revision}/original.${extensionOf(row.mime)}`,
  ...row.renditions.map(
    (each) => `${row.id}/${row.revision}/${webpFile(each.width)}`,
  ),
];

/** A prepared file's bytes under a revision, with each one's key and type. */
export const mediaFilesOf = (
  id: string,
  revision: string,
  prepared: PreparedMediaFile,
) => {
  const [original, ...sizes] = mediaKeysOf({
    id,
    revision,
    ...mediaFileColumns(prepared),
  });
  const renditions = prepared.image?.renditions ?? [];
  return [
    { key: original as string, data: prepared.bytes, type: prepared.mime },
    ...renditions.map((each, index) => ({
      key: sizes[index] as string,
      data: each.data as Uint8Array,
      type: "image/webp",
    })),
  ];
};

/** What adopting a file did, or would do (see Media.adopt). */
export type MediaAdoptAction = "create" | "replace" | "rename" | "keep";

/** "Home, Pricing and 2 more". */
export function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3)
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export const inBatches = async (
  keys: string[],
  each: (keys: string[]) => Promise<unknown>,
) => {
  for (let at = 0; at < keys.length; at += 1000)
    await each(keys.slice(at, at + 1000));
};

// Raster originals stay private (they're the uploaded bytes, metadata and
// all); their largest WebP is the public file, and the original's address
// answers with it.
export const largestFile = (row: Row) => {
  const largest = row.renditions.at(-1);
  return largest ? webpFile(largest.width) : originalFile(row);
};

export const thumbFile = (row: Row) => {
  const fits =
    row.renditions.find((each) => each.width >= 640) ?? row.renditions.at(-1);
  return fits ? webpFile(fits.width) : originalFile(row);
};

/** The ids of a video's companions. */
export const linkIds = (row: Row) =>
  row.kind === "video"
    ? mediaVideoLinks.flatMap((link) => row[linkColumns[link]] ?? [])
    : [];

/** A file as what another's uses go to (see mediaRewrite). */
export const targetOf = (row: Row): RewriteTarget => ({
  id: row.id,
  revision: row.revision,
  original: originalFile(row),
  widths: row.renditions.map((each) => each.width).sort((a, b) => a - b),
  video: row.kind === "video",
});

/**
 * One lock between Replace everywhere and the restore of a version. A
 * replace holds it alone from before its first write until it commits;
 * a restore holds it, with any other restores, from before it reads the
 * replacements until its draft is saved. So a restore never reads the
 * record while a replace is half done (it would save the first file
 * after the replace had passed that row), and a replace that follows
 * finds the restored draft and rewrites it. Both take it first, before
 * any row, so neither waits for the other holding one.
 */
export const replaceLock = (shared: boolean) =>
  shared
    ? sql`select pg_advisory_xact_lock_shared(131, hashtext('media.replace-everywhere'))`
    : sql`select pg_advisory_xact_lock(131, hashtext('media.replace-everywhere'))`;

/** A file's row by id, bin or library, for the ids given. */
export async function rowsById(
  ids: string[],
  on: Reader,
  into = new Map<string, Row>(),
) {
  await inBatches(
    [...new Set(ids)].filter((id) => !into.has(id)),
    async (some) => {
      for (const row of await on
        .select()
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, some)))
        into.set(row.id, row);
    },
  );
  return into;
}

/** Shared runtime context and read/format helpers composed across media sub-modules. */
export function createMediaRuntime(db: Database, options: MediaOptions) {
  const { storage } = options;
  const status = options.status ?? {
    ready: true,
    kind: storage.kind,
    problem: null,
  };
  const retireAfterMs = options.retireAfterMs ?? 10 * 60 * 1000;
  const sweepAfterMs = options.sweepAfterMs ?? 24 * 60 * 60 * 1000;
  const logger = options.logger ?? quiet;
  const now = options.now ?? (() => new Date());
  const publicUrl = options.publicUrl?.replace(/\/+$/, "");

  function signature(id: string, file: string, expires: number) {
    return createHmac("sha256", options.secret)
      .update(`media:${id}/${file}/${expires}`)
      .digest("base64url")
      .slice(0, 32);
  }
  /** A link to a private file that works until `expires` (in seconds). */
  function signedUntil(row: Row, file: string, expires: number) {
    return `${mediaPath(row.id, file)}?exp=${expires}&sig=${signature(row.id, file, expires)}`;
  }
  /** A link to a file that works for a while, for private files. */
  function signedPath(row: Row, file: string, seconds = 3600) {
    return signedUntil(row, file, Math.floor(now().getTime() / 1000) + seconds);
  }
  /**
   * A link to a private file that stays the same all day (UTC) and works
   * until the next one ends, so what shows it can be cached and a page drawn
   * twice draws the same address (a member's profile photo, PRD 101).
   */
  function dailyPath(row: Row, file: string) {
    const day = 86_400;
    return signedUntil(
      row,
      file,
      (Math.floor(now().getTime() / 1000 / day) + 2) * day,
    );
  }
  function validSignature(
    id: string,
    file: string,
    expires?: string,
    given?: string,
  ) {
    const at = Number(expires);
    if (!given || !Number.isInteger(at) || at * 1000 < now().getTime())
      return false;
    const expected = Buffer.from(signature(id, file, at));
    const actual = Buffer.from(given);
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }

  // A file at its current revision: a year in caches, since replacing the
  // file changes the address. Only files the library made (WebP sizes) and
  // videos load straight from a public bucket; SVGs and PDFs always come
  // through /media/... with its sandboxing headers.
  const fromBucket = (row: Row, file: string) =>
    Boolean(publicUrl) && (rendition.test(file) || row.kind === "video");
  const fileUrl = (row: Row, file: string) => {
    if (row.visibility === "private") return signedPath(row, file);
    if (fromBucket(row, file)) return `${publicUrl}/${keyOf(row, file)}`;
    return `${mediaPath(row.id, file)}?v=${row.revision}`;
  };
  const srcset = (row: Row) =>
    row.renditions
      .map((each) => `${fileUrl(row, webpFile(each.width))} ${each.width}w`)
      .join(", ");

  /** Another file as a video's companion, or null when it's gone. */
  function linked(row: Row | undefined): MediaLinked | null {
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind as MediaKind,
      filename: row.filename,
      mime: row.mime,
      url: mediaPath(row.id, originalFile(row)),
      src: fileUrl(row, largestFile(row)),
      thumb: fileUrl(row, thumbFile(row)),
    };
  }

  /** The companions of these videos' rows, by id. */
  async function companionsOf(rows: Row[], { publicOnly = false } = {}) {
    const have = new Set(rows.map((row) => row.id));
    const ids = [...new Set(rows.flatMap(linkIds))].filter(
      (id) => !have.has(id),
    );
    const found = new Map(rows.map((row) => [row.id, row]));
    if (!ids.length) return found;
    const more = await db
      .select()
      .from(mediaAssets)
      .where(
        publicOnly
          ? and(
              inArray(mediaAssets.id, ids),
              eq(mediaAssets.visibility, "public"),
            )
          : inArray(mediaAssets.id, ids),
      );
    for (const row of more) found.set(row.id, row);
    return found;
  }

  function toAsset(
    row: Row,
    usedOn: MediaUsage[] = [],
    uploader: { id: string; name: string } | null = null,
    companions: Map<string, Row> = new Map(),
  ): MediaAsset {
    const companion = (link: MediaVideoLink) => {
      const id = row[linkColumns[link]];
      return linked(id ? companions.get(id) : undefined);
    };
    return {
      id: row.id,
      kind: row.kind as MediaKind,
      visibility: row.visibility === "private" ? "private" : "public",
      filename: row.filename,
      mime: row.mime,
      bytes: row.bytes,
      width: row.width,
      height: row.height,
      alt: row.alt,
      focus: row.focus ?? null,
      folder: row.folder,
      renditions: row.renditions,
      placeholder: row.placeholder,
      color: row.color,
      url: mediaPath(row.id, originalFile(row)),
      src: fileUrl(row, largestFile(row)),
      thumb: fileUrl(row, thumbFile(row)),
      revision: row.revision,
      uploadedBy: uploader,
      usedOn,
      video:
        row.kind === "video"
          ? {
              poster: companion("poster"),
              captions: companion("captions"),
              alternate: companion("alternate"),
            }
          : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt?.toISOString() ?? null,
    };
  }

  function manifestEntry(
    row: Row,
    companions: Map<string, Row> = new Map(),
  ): MediaManifestEntry {
    const entry: MediaManifestEntry = {
      width: row.width,
      height: row.height,
      alt: row.alt,
      focus: row.focus ?? null,
      placeholder: row.placeholder,
      color: row.color,
      src: fileUrl(row, largestFile(row)),
      srcset: srcset(row),
    };
    if (row.kind !== "video") return entry;
    // A video's player (PRD 89): WebM first, as it's the smaller file, for
    // browsers that play it; the poster by its address, its own entry
    // beside this one; the captions always from /media/..., same origin
    // as the page, as a <track> needs.
    const companion = (link: MediaVideoLink) => {
      const id = row[linkColumns[link]];
      const found = id ? companions.get(id) : undefined;
      return found?.visibility === "public" &&
        found.kind === mediaVideoLinkKinds[link]
        ? found
        : undefined;
    };
    // The other format only when it is one: a replacement can have made
    // the two the same type.
    const other = companion("alternate");
    const alternate = other?.mime !== row.mime ? other : undefined;
    const poster = companion("poster");
    const captions = companion("captions");
    const sources = [row, ...(alternate ? [alternate] : [])]
      .map((each) => ({
        src: fileUrl(each, originalFile(each)),
        type: each.mime,
      }))
      .sort(
        (a, b) =>
          Number(b.type === "video/webm") - Number(a.type === "video/webm"),
      );
    entry.video = {
      sources,
      poster: poster ? mediaPath(poster.id, originalFile(poster)) : null,
      captions: captions ? fileUrl(captions, originalFile(captions)) : null,
      uploadedAt: row.createdAt.toISOString(),
    };
    return entry;
  }

  async function find(id: string) {
    if (!mediaIdPattern.test(id)) return null;
    const [row] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id));
    return row ?? null;
  }

  /**
   * The library as a read-only account sees it (PRD 114): the site's own
   * files, uploaded by an admin or by the demo seed, and not what members
   * uploaded (a community post's picture), whose names and files are
   * theirs. Profile photos (the members module's "Profiles" folder) are
   * people's faces whoever uploaded them, an admin's own included. Null
   * for everyone else, who see it all.
   */
  function siteMedia(privacy: Privacy): SQL | undefined {
    if (!privacy.masks) return undefined;
    return or(
      sampleRow(mediaAssets.id),
      sampleRow(mediaAssets.uploadedBy),
      and(
        ne(mediaAssets.folder, "Profiles"),
        or(
          inArray(
            mediaAssets.uploadedBy,
            db
              .select({ id: schema.user.id })
              .from(schema.user)
              .where(eq(schema.user.role, "admin")),
          ),
          // An admin's account since deleted: the site's, unless it's in
          // the community's folder.
          and(
            isNull(mediaAssets.uploadedBy),
            ne(mediaAssets.folder, "Community"),
          ),
        ),
      ),
    );
  }

  /** Refuses uploads while there's nowhere to keep them (503). */
  function assertWritable() {
    if (status.ready) return;
    throw new HTTPException(503, {
      message: `${mediaStorageUnsetMessage}. ${status.problem ?? ""}`.trim(),
      cause: { code: mediaErrorCodes.storageUnset },
    });
  }

  return {
    db,
    options,
    storage,
    status,
    retireAfterMs,
    sweepAfterMs,
    logger,
    now,
    publicUrl,
    signedPath,
    dailyPath,
    validSignature,
    fileUrl,
    srcset,
    companionsOf,
    toAsset,
    manifestEntry,
    find,
    siteMedia,
    assertWritable,
  };
}

export type MediaRuntime = ReturnType<typeof createMediaRuntime>;
