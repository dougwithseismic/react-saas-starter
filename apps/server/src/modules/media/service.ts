import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  agentProposalLimits,
  answerPath,
  authorPath,
  categoryPath,
  componentIdsIn,
  demoClipIdsIn,
  formIdsIn,
  isOverlaySlug,
  isPartSlug,
  type MediaAsset,
  type MediaBulkDeleteCheck,
  type MediaBulkDeleteResult,
  type MediaBulkMoveResult,
  type MediaBulkRestoreResult,
  type MediaKind,
  type MediaLinked,
  type MediaList,
  type MediaManifest,
  type MediaManifestEntry,
  type MediaMime,
  type MediaReplacePlan,
  type MediaReplaceUsesResult,
  type MediaRestored,
  type MediaSelection,
  type MediaStorageStatus,
  type MediaUpdate,
  type MediaUsage,
  type MediaVideoLink,
  mediaBinDays,
  mediaErrorCodes,
  mediaIdPattern,
  mediaIdsIn,
  mediaKinds,
  mediaLimits,
  type mediaListQuerySchema,
  mediaPath,
  mediaRecentMs,
  mediaSelectAllLimit,
  type mediaSelectionQuerySchema,
  mediaSizeProblem,
  mediaStorageUnsetMessage,
  mediaTypes,
  mediaVideoLinkKinds,
  mediaVideoLinks,
  type PageContent,
  pagePath,
  parseVtt,
  podcastFeedPath,
  postPath,
  productPath,
  type SitePage,
  siteParts,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { expandTrees } from "../components/live.js";
import type { Components } from "../components/service.js";
import { prepareImage, UnreadableImageError } from "./images.js";
import { blankMp4Metadata, stripSvgMetadata } from "./metadata.js";
import {
  answeringWidth,
  mediaRewrite,
  type RewriteTarget,
  rewriteText,
} from "./rewrite.js";
import { sniff, svgRefusal } from "./sniff.js";
import type { MediaStorage } from "./storage.js";
import {
  addressedIn,
  buildUsageIndex,
  describeSource,
  idsNamedIn,
  inTurn,
  sourceKey,
  type UsageIndex,
  usedIn,
} from "./usage-index.js";
import { type MediaSource, mediaSources } from "./usage-sources.js";

const { mediaAssets, mediaRemovals, mediaReplacements } = schema;
/** How many replacements in a row a restored version is taken through. */
const replacementChain = 25;
/** What a page's own head code adds to its place's id ("About: custom code"). */
const codePlace = ":code";
/** The database, or a transaction on it: usage can be read inside one. */
type Reader = Database | Transaction;
/**
 * Promise.all for queries. On the pool they run side by side. On a
 * transaction they run one after another: it has one connection, queries
 * queued on it at once are deprecated by pg, and if one fails the rest
 * would still run on a client the pool has taken back.
 */
async function allOf<T extends readonly unknown[]>(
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
const mediaPurgeBefore = (now: Date) =>
  new Date(now.getTime() - mediaBinDays * 24 * 60 * 60 * 1000);
type Row = typeof mediaAssets.$inferSelect;
// `binned` (the bin instead of the library) is for the admin's own routes;
// every other caller leaves it out and gets the library.
type WithoutBin<T> = Omit<T, "binned"> & { binned?: boolean };
type MediaFilters = WithoutBin<z.output<typeof mediaSelectionQuerySchema>>;
/**
 * Whose view of the library: people masked for a read-only account, and
 * with `publicOnly` (a content editor's) the public files outside the bin.
 */
export type MediaScope = { privacy?: Privacy; publicOnly?: boolean };
// How many files one usage search names (see usages): its pattern lists them.
const usageBatch = 100;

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
const linkColumns = {
  poster: "posterId",
  captions: "captionsId",
  alternate: "alternateId",
} as const satisfies Record<MediaVideoLink, keyof Row>;
const linkNames: Record<MediaVideoLink, string> = {
  poster: "its poster",
  captions: "its captions",
  alternate: "its other format",
};
const linkKindWords: Record<MediaVideoLink, string> = {
  poster: "an image",
  captions: "a WebVTT captions file",
  alternate: "a video",
};

const kindWords: Record<MediaKind, string> = {
  image: "an image",
  video: "a video",
  document: "a document",
  captions: "a captions file",
  font: "a font",
  audio: "an audio file",
  other: "a file",
};

const quiet = { warn() {}, info() {} };
const fail = (
  status: 400 | 404 | 409 | 413 | 415 | 422 | 503,
  message: string,
  code?: string,
) =>
  new HTTPException(status, { message, ...(code ? { cause: { code } } : {}) });
const notFound = () => fail(404, "That file isn't in the library", "NOT_FOUND");

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
const filePattern = /^(?:original\.[a-z0-9]{2,5}|\d{1,4}\.webp)$/;
const rendition = /^\d{1,4}\.webp$/;
const webpFile = (width: number) => `${width}.webp`;
const newRevision = () => randomBytes(4).toString("hex");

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

const extensionOf = (mime: string) =>
  mediaTypes[mime as MediaMime]?.extension ?? "bin";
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
function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3)
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export function createMedia(db: Database, options: MediaOptions) {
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

  const originalFile = (row: Pick<Row, "mime">) =>
    `original.${extensionOf(row.mime)}`;
  const keyOf = (row: Pick<Row, "id" | "revision">, file: string) =>
    `${row.id}/${row.revision}/${file}`;
  const keysOf = mediaKeysOf;
  const prepare = prepareMediaFile;
  const fileColumns = mediaFileColumns;
  type Prepared = PreparedMediaFile;
  // Raster originals stay private (they're the uploaded bytes, metadata and
  // all); their largest WebP is the public file, and the original's address
  // answers with it.
  const largestFile = (row: Row) => {
    const largest = row.renditions.at(-1);
    return largest ? webpFile(largest.width) : originalFile(row);
  };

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
  const thumbFile = (row: Row) => {
    const fits =
      row.renditions.find((each) => each.width >= 640) ?? row.renditions.at(-1);
    return fits ? webpFile(fits.width) : originalFile(row);
  };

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
  /** The ids of a video's companions. */
  const linkIds = (row: Row) =>
    row.kind === "video"
      ? mediaVideoLinks.flatMap((link) => row[linkColumns[link]] ?? [])
      : [];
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
  /** An asset with its uploader and, unless it's brand new, where it's used. */
  async function withDetails(row: Row, { isNew = false } = {}) {
    const [[uploader], used, companions] = await Promise.all([
      row.uploadedBy
        ? db
            .select({ id: schema.user.id, name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.id, row.uploadedBy))
        : [],
      isNew ? new Map<string, MediaUsage[]>() : usagesOf([row.id]),
      companionsOf([row]),
    ]);
    return toAsset(row, used.get(row.id) ?? [], uploader ?? null, companions);
  }

  /** A page holding an instance of each of these components, by component. */
  async function pagesWith(componentIds: string[], on: Reader = db) {
    const found = new Map<string, string>();
    if (!componentIds.length) return found;
    const { pages } = schema;
    // A cheap text match first; the tree says which.
    const rows = await on
      .select({ id: pages.id, content: pages.content })
      .from(pages)
      .where(
        or(
          ...componentIds.map(
            (id) => sql`${pages.content}::text like ${`%${id}%`}`,
          ),
        ),
      )
      .orderBy(asc(pages.createdAt), asc(pages.id));
    // The first page for each, in that order.
    const wanted = new Set(componentIds);
    for (const row of rows)
      for (const id of componentIdsIn(row.content as PageContent))
        if (wanted.has(id) && !found.has(id)) found.set(id, row.id);
    return found;
  }

  /**
   * The places named here, by asset id: pages (draft, published,
   * each translation, its own head code, test variants, audience content
   * and agents' pending edits), reusable components (draft and published; a deleted one's left
   * out), answers and their translations, the site's share image, downloads,
   * forms (drafts and published), authors, store products and categories,
   * the docs, a video's companions, and agents' proposals waiting for
   * approval. A regular expression over the stored text and JSON, naming
   * only the ids asked about, picks the rows; the ids are read from them
   * here. Only called for files the index says one of these sources names
   * (see usagesFrom).
   */
  async function coreUsages(
    ids: string[],
    docs: DocVideoUse[],
    on: Reader = db,
  ): Promise<Map<string, MediaUsage[]>> {
    const found = new Map<string, MediaUsage[]>();
    if (!ids.length) return found;
    const wanted = new Set(ids);
    // Ids come from rows (32 hex characters), so they're safe in a pattern.
    // A file's address, or a video directive's media:<id> (PRD 97 part B).
    const pattern = `(/media/|media:)(${ids.join("|")})`;
    const has = (column: SQL | SQL.Aliased | unknown) =>
      sql`${column}::text ~ ${pattern}`;
    // Custom code is where an address copied from a live page lands, so
    // there a file is also found by its place in a bucket.
    const inCode = (column: SQL | SQL.Aliased | unknown) =>
      sql`${column} ~ ${`${pattern}|(${ids.join("|")})/[0-9a-f]{8}/`}`;
    const addId = (id: string, usage: MediaUsage) => {
      if (!wanted.has(id)) return;
      const list = found.get(id) ?? [];
      if (
        !list.some((each) => each.type === usage.type && each.id === usage.id)
      )
        list.push(usage);
      found.set(id, list);
    };
    const add = (value: unknown, usage: MediaUsage) => {
      for (const id of mediaIdsIn(value)) addId(id, usage);
    };
    const {
      pages,
      pageTranslations,
      pageEdits,
      experiments,
      experimentVariants,
      pageRules,
      answers,
      answerTranslations,
      siteSettings,
      downloads,
      forms,
      authors,
      agentToolProposals,
      storeProducts,
      storeVariants,
      storeCategories,
      siteStyles,
      siteComponents,
      newsletterPosts,
      newsletterPodcast,
    } = schema;
    const proposalsSince = new Date(
      now().getTime() - agentProposalLimits.days * 24 * 60 * 60 * 1000,
    );
    const page = (row: {
      id: string;
      slug: string;
      title: string;
    }): MediaUsage => {
      const part = isPartSlug(row.slug);
      return {
        type: "page",
        id: row.id,
        title:
          row.slug === siteParts.footer
            ? "Site footer"
            : row.slug === siteParts.header
              ? "Site header"
              : isOverlaySlug(row.slug)
                ? `Overlay: ${row.title}`
                : row.title,
        path: part ? "/" : pagePath(row.slug),
        edit: `/admin/pages/${encodeURIComponent(row.id)}/edit`,
      };
    };
    const pageColumns = { id: pages.id, slug: pages.slug, title: pages.title };
    const [
      own,
      translated,
      variants,
      rules,
      edits,
      answerRows,
      answerTranslated,
      settings,
      downloadRows,
      formRows,
      authorRows,
      proposalRows,
      videoRows,
      docRows,
      productRows,
      variantRows,
      categoryRows,
      styleRows,
      componentRows,
      episodeRows,
      podcastRows,
    ] = await together(on, [
      on
        .select({
          ...pageColumns,
          content: pages.content,
          published: pages.published,
          shareImage: pages.shareImage,
          headCode: pages.headCode,
        })
        .from(pages)
        .where(
          or(
            has(pages.content),
            has(pages.published),
            has(pages.shareImage),
            inCode(pages.headCode),
            inCode(sql`${pages.published}->>'headCode'`),
          ),
        ),
      on
        .select({
          ...pageColumns,
          content: pageTranslations.content,
          published: pageTranslations.published,
        })
        .from(pageTranslations)
        .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
        .where(
          or(has(pageTranslations.content), has(pageTranslations.published)),
        ),
      on
        .select({ ...pageColumns, content: experimentVariants.content })
        .from(experimentVariants)
        .innerJoin(
          experiments,
          eq(experiments.id, experimentVariants.experimentId),
        )
        .innerJoin(pages, eq(pages.id, experiments.pageId))
        .where(has(experimentVariants.content)),
      on
        .select({ ...pageColumns, content: pageRules.content })
        .from(pageRules)
        .innerJoin(pages, eq(pages.id, pageRules.pageId))
        .where(has(pageRules.content)),
      // An agent's edit waiting for review would put the file back.
      on
        .select({
          ...pageColumns,
          edit: pageEdits.id,
          fields: pageEdits.fields,
        })
        .from(pageEdits)
        .innerJoin(pages, eq(pages.id, pageEdits.pageId))
        .where(and(eq(pageEdits.status, "pending"), has(pageEdits.fields))),
      on
        .select({
          id: answers.id,
          slug: answers.slug,
          question: answers.question,
          shortAnswer: answers.shortAnswer,
          body: answers.body,
          nextStep: answers.nextStep,
          sources: answers.sources,
          revision: answers.agentRevision,
        })
        .from(answers)
        .where(
          or(
            has(answers.shortAnswer),
            has(answers.body),
            has(answers.nextStep),
            has(answers.sources),
            has(answers.agentRevision),
          ),
        ),
      on
        .select({
          id: answers.id,
          slug: answers.slug,
          language: answerTranslations.language,
          question: answerTranslations.question,
          shortAnswer: answerTranslations.shortAnswer,
          body: answerTranslations.body,
          published: answerTranslations.published,
        })
        .from(answerTranslations)
        .innerJoin(answers, eq(answers.id, answerTranslations.answerId))
        .where(
          or(
            has(answerTranslations.shortAnswer),
            has(answerTranslations.body),
            has(answerTranslations.published),
          ),
        ),
      on
        .select({
          shareImage: siteSettings.shareImage,
          favicon: siteSettings.favicon,
          appIcon: siteSettings.appIcon,
        })
        .from(siteSettings)
        .where(
          or(
            has(siteSettings.shareImage),
            has(siteSettings.favicon),
            has(siteSettings.appIcon),
          ),
        ),
      on
        .select({
          id: downloads.id,
          title: downloads.title,
          url: downloads.url,
          description: downloads.description,
        })
        .from(downloads)
        .where(or(has(downloads.url), has(downloads.description))),
      // A form's questions, images and where it sends people after, its
      // designed screens (PRD 87, part A) and the blocks between its
      // fields (part B).
      on
        .select({
          id: forms.id,
          name: forms.name,
          draft: forms.draft,
          published: forms.published,
          screens: forms.screens,
          publishedScreens: forms.publishedScreens,
          layout: forms.layout,
          publishedLayout: forms.publishedLayout,
        })
        .from(forms)
        .where(
          or(
            has(forms.draft),
            has(forms.published),
            has(forms.screens),
            has(forms.publishedScreens),
            has(forms.layout),
            has(forms.publishedLayout),
          ),
        ),
      on
        .select({
          id: authors.id,
          slug: authors.slug,
          name: authors.name,
          photoUrl: authors.photoUrl,
          bio: authors.bio,
          links: authors.links,
        })
        .from(authors)
        .where(or(has(authors.photoUrl), has(authors.bio), has(authors.links))),
      // A call waiting for approval would put the file on a page once approved.
      on
        .select({
          id: agentToolProposals.id,
          tool: agentToolProposals.tool,
          input: agentToolProposals.input,
        })
        .from(agentToolProposals)
        .where(
          and(
            eq(agentToolProposals.status, "pending"),
            gt(agentToolProposals.createdAt, proposalsSince),
            has(agentToolProposals.input),
          ),
        ),
      // Videos it's the poster, captions or other format of (PRD 89).
      on
        .select({
          id: mediaAssets.id,
          filename: mediaAssets.filename,
          posterId: mediaAssets.posterId,
          captionsId: mediaAssets.captionsId,
          alternateId: mediaAssets.alternateId,
        })
        .from(mediaAssets)
        .where(
          or(
            inArray(mediaAssets.posterId, ids),
            inArray(mediaAssets.captionsId, ids),
            inArray(mediaAssets.alternateId, ids),
          ),
        ),
      // Public docs that play it, from their ::video lines, as the index
      // read them (see readUses): never read a second time here.
      docs,
      // Store products (PRD 93): their images, share image, the image
      // each variant shows and a digital product's file (part C).
      on
        .select({
          id: storeProducts.id,
          slug: storeProducts.slug,
          title: storeProducts.title,
          media: storeProducts.media,
          shareImage: storeProducts.shareImage,
          description: storeProducts.description,
          download: storeProducts.download,
        })
        .from(storeProducts)
        .where(
          or(
            has(storeProducts.media),
            has(storeProducts.shareImage),
            has(storeProducts.description),
            has(storeProducts.download),
            sql`exists (select 1 from ${storeVariants} where ${storeVariants.productId} = ${storeProducts.id} and ${has(storeVariants.image)})`,
          ),
        ),
      on
        .select({
          productId: storeVariants.productId,
          image: storeVariants.image,
        })
        .from(storeVariants)
        .where(has(storeVariants.image)),
      on
        .select({
          id: storeCategories.id,
          slug: storeCategories.slug,
          title: storeCategories.title,
          image: storeCategories.image,
          description: storeCategories.description,
        })
        .from(storeCategories)
        .where(
          or(has(storeCategories.image), has(storeCategories.description)),
        ),
      // The site's styles (PRD 77, part B): a font's files.
      on
        .select({ draft: siteStyles.draft, published: siteStyles.published })
        .from(siteStyles)
        .where(or(has(siteStyles.draft), has(siteStyles.published))),
      // Reusable components (PRD 78): every instance shows the main, so a
      // file in one is on every page it's placed on, or will be.
      on
        .select({
          id: siteComponents.id,
          name: siteComponents.name,
          draft: siteComponents.draft,
          published: siteComponents.published,
        })
        .from(siteComponents)
        .where(
          and(
            isNull(siteComponents.deletedAt),
            or(has(siteComponents.draft), has(siteComponents.published)),
          ),
        ),
      // Podcast episodes (PRD 122): a post's audio, and the show's artwork.
      on
        .select({
          id: newsletterPosts.id,
          slug: newsletterPosts.slug,
          title: newsletterPosts.title,
          audioId: sql<string>`${newsletterPosts.episode}->>'audioId'`,
        })
        .from(newsletterPosts)
        .where(inArray(sql`${newsletterPosts.episode}->>'audioId'`, ids)),
      on
        .select({
          artworkId: sql<string>`${newsletterPodcast.show}->>'artworkId'`,
        })
        .from(newsletterPodcast)
        .where(inArray(sql`${newsletterPodcast.show}->>'artworkId'`, ids)),
    ]);
    for (const row of own) {
      const { headCode, ...shown } = row.published ?? {};
      add([row.content, shown, row.shareImage], page(row));
      // Only in the page's own head code (its settings in the editor):
      // said, so it isn't looked for on the page.
      // A place of its own, beside the page: a file can be in both.
      for (const id of idsNamedIn(`${row.headCode}\n${headCode ?? ""}`))
        addId(id, {
          ...page(row),
          id: `${row.id}${codePlace}`,
          title: `${page(row).title}: custom code`,
        });
    }
    for (const row of translated) add([row.content, row.published], page(row));
    for (const row of [...variants, ...rules]) add(row.content, page(row));
    for (const row of edits)
      add(row.fields, {
        ...page(row),
        id: row.edit,
        title: `${page(row).title} (an agent's suggested edit)`,
      });
    for (const row of answerRows)
      add(
        [row.shortAnswer, row.body, row.nextStep, row.sources, row.revision],
        {
          type: "answer",
          id: row.id,
          title: row.question,
          path: answerPath(row.slug),
          edit: `/admin/answers/${encodeURIComponent(row.id)}/edit`,
        },
      );
    for (const row of answerTranslated)
      add([row.shortAnswer, row.body, row.published], {
        type: "answer",
        id: `${row.id}/${row.language}`,
        title: `${row.question} (${row.language})`,
        path: `/${row.language}${answerPath(row.slug)}`,
        edit: `/admin/answers/${encodeURIComponent(row.id)}/translations/${encodeURIComponent(row.language)}`,
      });
    for (const row of settings)
      add([row.shareImage, row.favicon, row.appIcon], {
        type: "site",
        id: "site",
        title: "Site settings (share image and icons)",
        path: "/",
        edit: "/admin/site",
      });
    for (const row of downloadRows)
      add([row.url, row.description], {
        type: "download",
        id: row.id,
        title: `${row.title} (download)`,
        path: "",
        edit: "/admin/audience",
      });
    for (const row of formRows)
      add(
        [
          row.draft,
          row.published,
          row.screens,
          row.publishedScreens,
          row.layout,
          row.publishedLayout,
        ],
        {
          type: "form",
          id: row.id,
          title: `${row.name} (form)`,
          path: "",
          edit: `/admin/forms/${encodeURIComponent(row.id)}`,
        },
      );
    for (const row of authorRows)
      add([row.photoUrl, row.bio, row.links], {
        type: "author",
        id: row.id,
        title: `${row.name} (author)`,
        path: authorPath(row.slug),
        edit: "/admin/answers",
      });
    for (const row of proposalRows)
      add(row.input, {
        type: "proposal",
        id: row.id,
        title: `An agent's ${row.tool} call waiting for approval`,
        path: "",
        edit: "/admin/agents",
      });
    for (const row of videoRows)
      for (const link of mediaVideoLinks) {
        const id = row[linkColumns[link]];
        if (id)
          addId(id, {
            type: "media",
            id: row.id,
            title: `${row.filename} (${linkNames[link]})`,
            path: "",
            edit: `/admin/media?selected=${row.id}`,
          });
      }
    for (const row of productRows)
      add(
        [
          row.media,
          row.shareImage,
          row.description,
          row.download,
          variantRows
            .filter((variant) => variant.productId === row.id)
            .map((variant) => variant.image),
        ],
        {
          type: "product",
          id: row.id,
          title: `${row.title} (product)`,
          path: productPath(row.slug),
          edit: `/admin/store/products/${encodeURIComponent(row.id)}`,
        },
      );
    for (const row of categoryRows)
      add([row.image, row.description], {
        type: "category",
        id: row.id,
        title: `${row.title} (category)`,
        path: categoryPath(row.slug),
        edit: `/admin/store/categories?category=${encodeURIComponent(row.id)}`,
      });
    for (const row of styleRows)
      add([row.draft, row.published], {
        type: "site",
        id: "site-styles",
        title: "Site styles (a font, in the editor's Styles tab)",
        path: "/",
        edit: "/admin/pages",
      });
    // A component opens from the editor of a page it's on; one on no page
    // yet, from the pages list.
    const placed = await pagesWith(
      componentRows.map((row) => row.id),
      on,
    );
    for (const row of componentRows) {
      const holder = placed.get(row.id);
      add([row.draft, row.published], {
        type: "page",
        id: row.id,
        title: `${row.name} (component)`,
        path: "",
        edit: holder
          ? `/admin/pages/${encodeURIComponent(holder)}/edit`
          : "/admin/pages",
      });
    }
    for (const row of episodeRows)
      addId(row.audioId, {
        type: "post",
        id: row.id,
        title: `${row.title} (episode)`,
        path: postPath(row.slug),
        edit: `/admin/newsletter/${encodeURIComponent(row.id)}`,
      });
    for (const row of podcastRows)
      addId(row.artworkId, {
        type: "site",
        id: "podcast",
        title: "Podcast artwork",
        path: podcastFeedPath,
        edit: "/admin/newsletter/podcast",
      });
    for (const doc of docRows)
      for (const id of doc.ids)
        addId(id, {
          type: "doc",
          id: doc.slug,
          title: `${doc.title} (docs)`,
          path: doc.path,
          edit: doc.path,
        });
    return found;
  }

  const sources = mediaSources(agentProposalLimits.days);
  /** Whether a reader is a transaction: its reads go one at a time. */
  const inTransaction = (on: Reader) => on !== db;
  const together = <T extends readonly unknown[]>(on: Reader, queries: T) =>
    allOf(inTransaction(on), queries);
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
   * The index, the files any source names, the docs' videos as read with
   * it, and whether they could be read.
   */
  type Known = {
    index: UsageIndex;
    used: Set<string>;
    docs: DocVideoUse[];
    docsOk: boolean;
  };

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
  ): Promise<Known> {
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

  let kept: { at: number; known: Known } | null = null;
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
  let generation = 0;
  let reading: Promise<Known> | null = null;
  /** Reads the index once, however many callers are waiting, and keeps it. */
  function refresh() {
    if (reading) return reading;
    const began = generation;
    const mine: Promise<Known> = readUses(false)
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
  } = {}): Promise<Known & { fresh: boolean; behind: boolean }> {
    if (fresh || usageCacheMs <= 0)
      return { ...(await readUses(strict)), fresh: true, behind: false };
    const stale = !kept || Date.now() - kept.at > usageCacheMs;
    let known: Known;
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
    known: Known & { fresh: boolean },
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
    for (const [at, source] of sources.elsewhere.entries()) {
      const named = described[at] ?? new Map<string, MediaUsage[]>();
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

  /** Writes a prepared file under a revision, removing what it wrote if a write fails. */
  async function store(id: string, revision: string, prepared: Prepared) {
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
  const inBatches = async (
    keys: string[],
    each: (keys: string[]) => Promise<unknown>,
  ) => {
    for (let at = 0; at < keys.length; at += 1000)
      await each(keys.slice(at, at + 1000));
  };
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
  type Timer = ReturnType<typeof setTimeout>;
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

  /** Refuses uploads while there's nowhere to keep them (503). */
  function assertWritable() {
    if (status.ready) return;
    throw new HTTPException(503, {
      message: `${mediaStorageUnsetMessage}. ${status.problem ?? ""}`.trim(),
      cause: { code: mediaErrorCodes.storageUnset },
    });
  }

  /** Sizes, alt text and placeholder for public assets, by id. */
  // A video's entry carries its player; its poster gets an entry of its own,
  // so the page shows it with srcset like any image (PRD 89).
  // With `publicOnly` (a content editor's), not the bin's files either.
  async function manifestOf(
    ids: string[],
    { publicOnly = false }: Pick<MediaScope, "publicOnly"> = {},
  ): Promise<MediaManifest> {
    if (!ids.length) return {};
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          inArray(mediaAssets.id, ids),
          eq(mediaAssets.visibility, "public"),
          publicOnly ? isNull(mediaAssets.deletedAt) : undefined,
        ),
      );
    const companions = await companionsOf(rows, { publicOnly: true });
    const manifest: MediaManifest = {};
    for (const row of rows) {
      manifest[row.id] = manifestEntry(row, companions);
      const posterId = row.kind === "video" ? row.posterId : null;
      const poster = posterId ? companions.get(posterId) : undefined;
      if (poster?.kind === "image" && !manifest[poster.id])
        manifest[poster.id] = manifestEntry(poster);
    }
    return manifest;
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

  const missingAlt = and(
    eq(mediaAssets.kind, "image"),
    eq(mediaAssets.alt, ""),
  ) as SQL;
  const inLibrary = isNull(mediaAssets.deletedAt);
  const inBin = isNotNull(mediaAssets.deletedAt);
  /**
   * What a content editor (PRD 83, part B) sees of the library: the public
   * files outside the bin, the ones a page's pictures may be. Not members'
   * private profile photos, which open through signed links, nor the bin.
   */
  const publicLibrary = and(
    eq(mediaAssets.visibility, "public"),
    inLibrary,
  ) as SQL;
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
  const newestFirst = [desc(mediaAssets.createdAt), desc(mediaAssets.id)];

  /** Every file these filters show, newest first. */
  async function idsOf(where: SQL | undefined) {
    const rows = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(where)
      .orderBy(...newestFirst);
    return rows.map((row) => row.id);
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
    known: Pick<Known, "index">,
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
          (usage) => usage.type === "media",
        );
        // A companion whose video isn't named, or is staying in the
        // library, stays.
        if (
          !videos.length ||
          videos.some((usage) => !going.has(usage.id) && !binned.has(usage.id))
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
          .filter((usage) => usage.type === "media")
          .map((usage) => usage.id),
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
  /** The stored files of these rows: every size, and replaced revisions still waiting. */
  const keysOfAll = (rows: Row[]) =>
    rows.flatMap((row) => [...keysOf(row), ...retiringKeys(row.id)]);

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
          (usage) => usage.type === "media" && binned.has(usage.id),
        ),
      };
    }
    return { used: null, removed: await deleteRow(row, still) };
  }

  const previewLockMs = Math.round(options.previewTimeouts?.lockMs ?? 2000);
  const previewStatementMs = Math.round(
    options.previewTimeouts?.statementMs ?? 5000,
  );
  /** A file as what another's uses go to (see mediaRewrite). */
  const targetOf = (row: Row): RewriteTarget => ({
    id: row.id,
    revision: row.revision,
    original: originalFile(row),
    widths: row.renditions.map((each) => each.width).sort((a, b) => a - b),
    video: row.kind === "video",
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
   * One lock between Replace everywhere and the restore of a version. A
   * replace holds it alone from before its first write until it commits;
   * a restore holds it, with any other restores, from before it reads the
   * replacements until its draft is saved. So a restore never reads the
   * record while a replace is half done (it would save the first file
   * after the replace had passed that row), and a replace that follows
   * finds the restored draft and rewrites it. Both take it first, before
   * any row, so neither waits for the other holding one.
   */
  const replaceLock = (shared: boolean) =>
    shared
      ? sql`select pg_advisory_xact_lock_shared(131, hashtext('media.replace-everywhere'))`
      : sql`select pg_advisory_xact_lock(131, hashtext('media.replace-everywhere'))`;
  /** A file's row by id, bin or library, for the ids given. */
  async function rowsById(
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

  /** Thrown to undo a Replace everywhere that was only a preview. */
  class Preview extends Error {
    constructor(readonly outcome: ReplaceOutcome) {
      super("A preview: nothing is kept");
    }
  }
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
  const placeKey = (usage: MediaUsage) => `${usage.type}:${usage.id}`;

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
          (usage) =>
            usage.type === "proposal" ||
            byKey.get(placedBy.get(usage) ?? "")?.blocks,
        );
        for (const source of sources.all) {
          const key = sourceKey(source);
          if (
            source.blocks &&
            before.known.index.get(key)?.has(id) &&
            !blocked.some(
              (usage) =>
                usage.type === "proposal" || placedBy.get(usage) === key,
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
            left: before.usedOn.filter((usage) => !blocked.includes(usage)),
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
        const wasTouched = (usage: MediaUsage) => touched.has(placeKey(usage));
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
            (usage) => usage.id === key && placedBy.get(usage) === key,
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
            (usage) => !still.has(placeKey(usage)) || wasTouched(usage),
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

  return {
    async list(
      query: WithoutBin<z.output<typeof mediaListQuerySchema>>,
      { privacy = fullView, publicOnly = false }: MediaScope = {},
    ): Promise<MediaList> {
      const { shown, where } = matching(query, privacy, publicOnly);
      const at = (query.page - 1) * query.pageSize;
      // One reading of what's used serves the filter and this page's marks.
      // The Used filter picks this page's files by id: where a file is used
      // lives in pages, answers and the rest, not in a column.
      const known = await knownUses({ strict: Boolean(query.used) });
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
      const [rows, [total], folders, kinds, [missing], [bin]] =
        await Promise.all([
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
        ]);
      const [used, companions] = await Promise.all([
        usagesFrom(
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
    },

    /**
     * Every file the filters show, across pages, for "Select all" (PRD
     * 131): its id and whether something uses it, newest first, up to
     * mediaSelectAllLimit of them.
     */
    async selection(
      query: MediaFilters,
      { privacy = fullView, publicOnly = false }: MediaScope = {},
    ): Promise<MediaSelection> {
      const { where } = matching(query, privacy, publicOnly);
      const [all, known] = await Promise.all([
        idsOf(where),
        knownUses({ strict: Boolean(query.used) }),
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
    },

    async get(
      id: string,
      privacy: Privacy = fullView,
      { publicOnly = false }: Pick<MediaScope, "publicOnly"> = {},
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
    },

    async upload(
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
      const prepared = await prepare(bytes);
      const id = randomUUID().replaceAll("-", "");
      const revision = newRevision();
      const keys = await store(id, revision, prepared);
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
            ...fileColumns(prepared),
          })
          .returning();
        if (!row) throw new Error("The new file's row wasn't returned");
        return withDetails(row, { isNew: true });
      } catch (error) {
        await removeQuietly(keys, "an upload that wasn't saved");
        throw error;
      }
    },

    /** A new file for an asset, keeping its address, alt text and where it's used. */
    async replace(id: string, filename: string | undefined, bytes: Uint8Array) {
      assertWritable();
      const row = await find(id);
      if (!row) throw notFound();
      const prepared = await prepare(bytes);
      if (prepared.kind !== row.kind)
        throw fail(
          409,
          `Replace ${row.kind === "image" ? "an image" : `a ${row.kind}`} with another ${row.kind}: this file is ${mediaTypes[prepared.mime].label}. Upload it as a new file instead.`,
          mediaErrorCodes.kindMismatch,
        );
      if (row.kind === "video" && prepared.mime !== row.mime)
        await assertOtherFormat(row, prepared.mime);
      const revision = newRevision();
      const keys = await store(id, revision, prepared);
      const [updated] = await db
        .update(mediaAssets)
        .set({
          ...fileColumns(prepared),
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
        await removeQuietly(keys, "a replacement that lost a race");
        throw fail(
          409,
          "Someone else replaced this file just now. Reload to see it.",
          "CONFLICT",
        );
      }
      retireLater(id, keysOf(row));
      return withDetails(updated);
    },

    async update(id: string, change: MediaUpdate) {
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
    },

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
    async adopt(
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
      const keys = keysOf({ id, revision: input.revision, ...columns });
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
          ? { revision: row.revision, keys: keysOf(row) }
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
    },

    /** Deletes an asset nothing uses or is about to (see usages). */
    async remove(id: string) {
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
    },

    /** Reads which files are used, behind the caller, so the first list doesn't wait. */
    warmUses() {
      if (usageCacheMs > 0) refresh().catch(() => {});
    },

    /**
     * What a bulk delete of these files would do, for the question before
     * it: how many would go, and how many are kept because they're in use
     * or under a day old. From the kept index; the delete reads its own.
     */
    async checkMany(ids: string[]): Promise<MediaBulkDeleteCheck> {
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
    },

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
    async removeMany(ids: string[]): Promise<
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
            (usage) => usage.type !== "media" || !binned.has(usage.id),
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
    },

    /**
     * Takes these files out of the bin, each with the companions binned
     * with it: a video comes back with its poster, captions and other
     * format.
     */
    async restoreMany(ids: string[]): Promise<MediaBulkRestoreResult> {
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
    },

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
    async purgeBin({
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
      const remove = async (row: Row) => {
        done.add(row.id);
        if (!(await deleteRow(row, due))) return;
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
            await remove(row);
            continue;
          }
          const binned = await binnedVideos(usedOn);
          if (
            !used.every(
              (usage) => usage.type === "media" && binned.has(usage.id),
            )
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
          const holders = used.map((usage) => usage.id);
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
              (usage) => usage.type !== "media" || !unit.has(usage.id),
            ),
          );
          // Another binned video holds one of them: the unit waits for it,
          // as a single file would.
          const binnedToo = await binnedVideos(theirs);
          const real = outside.filter(
            (usage) => usage.type !== "media" || !binnedToo.has(usage.id),
          );
          if (real.length) await restore(row, real);
          else if (!outside.length)
            for (const each of [row, ...others]) await remove(each);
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
    },

    /**
     * Empty the bin now (part B): up to `limit` binned files removed for
     * good, each through the single delete's usage check, as the purge
     * does. One in use goes back to the library and is returned. `left` is
     * how many are still in the bin.
     */
    async emptyBin(limit: number, budgetMs = 20_000) {
      const { purged, restored, errors, failed } = await this.purgeBin({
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
    },

    /**
     * Replace everywhere (part B), tried and undone: the places that would
     * stop using `fromId` (`rewritten`), the ones that would still use it
     * (`manual`: change those by hand) and the agents' changes that refuse
     * it (`blocked`). It's the write itself, rolled back (see replaceIn),
     * so it can't promise a change the write doesn't make.
     */
    async replacePlan(fromId: string, toId: string): Promise<MediaReplacePlan> {
      const outcome = await replaceIn(fromId, toId, { keep: false });
      return {
        rewritten: outcome.changed,
        manual: outcome.left,
        blocked: outcome.blocked,
      };
    },

    /**
     * Gives one file's uses to another of the same kind, in one transaction
     * (see replaceIn for exactly what's written). Refused (409) while an
     * agent's change that names it waits for review, for another kind, and
     * for a target that's private or in the bin. Returns the places changed
     * and the places still using the first file.
     */
    async replaceUses(
      fromId: string,
      toId: string,
      actorId?: string,
    ): Promise<MediaReplaceUsesResult> {
      const outcome = await replaceIn(fromId, toId, { keep: true, actorId });
      forgetUses();
      return { changed: outcome.changed, left: outcome.left };
    },

    /**
     * For a restore's transaction, first thing, before it locks a row:
     * waits for a Replace everywhere under way to commit, and holds off
     * the next until this transaction ends (see replaceLock). After it,
     * restoredWith reads every replacement there is.
     */
    async awaitReplaces(tx: Transaction) {
      await tx.execute(replaceLock(true));
    },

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
    async restoredWith<T>(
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
    },

    /**
     * The files some content names that aren't in the library: `binned`,
     * the ones in the bin, and `missing`, the addresses of the ones that
     * aren't there at all. A restore asks it of the draft it saved, once
     * instances of deleted components have become plain layers: what
     * those hold was never in the version itself.
     */
    async standing(value: unknown, on: Reader = db) {
      return standingOf(JSON.stringify(value) ?? "", on);
    },

    /**
     * Brings these files back from the bin, with the companions binned
     * with them, because something uses them again (a restored version).
     * Returns the files that came back. Inside a restore's transaction
     * (`on`) they come back with the draft or not at all; the caller says
     * so afterwards with usageChanged.
     */
    async unbin(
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
    },

    /** What's used or binned changed in a transaction that has committed. */
    usageChanged() {
      forgetUses();
    },

    /** Puts these files in one folder ("" takes them out of theirs). */
    async moveMany(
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
    },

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
    async sweep() {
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
    },

    /**
     * Sizes, alt text and placeholders for every public asset a public page
     * may show: its content, header and footer, and the variants of its
     * running tests and its audiences' content, which replace it in the
     * browser, with their components' instances as the published layers
     * they show (the page's own come expanded already).
     */
    async siteManifest(site: SitePage): Promise<MediaManifest> {
      const { experimentVariants, forms, pageRules, pages } = schema;
      const [storedVariants, storedRules] = await Promise.all([
        site.experiments?.length
          ? db
              .select({ content: experimentVariants.content })
              .from(experimentVariants)
              .where(inArray(experimentVariants.experimentId, site.experiments))
          : [],
        site.personalised
          ? db
              .select({ content: pageRules.content })
              .from(pageRules)
              .innerJoin(pages, eq(pages.id, pageRules.pageId))
              .where(eq(pages.slug, site.page.slug))
          : [],
      ]);
      const live =
        options.components && (storedVariants.length || storedRules.length)
          ? await options.components.live()
          : null;
      const [variants, rules] = live
        ? expandTrees([storedVariants, storedRules] as const, live, {
            drafts: false,
          })
        : [storedVariants, storedRules];
      // Overlays' images too (PRD 79, part C), the screens and the blocks
      // between the fields of the forms it shows (PRD 87), and the product
      // or category a store page shows (PRD 93).
      const shown = [
        site.page,
        site.header,
        site.footer,
        site.overlays,
        variants,
        rules,
        site.store,
      ];
      const formIds = [...formIdsIn(shown)].slice(0, 20);
      const screens = formIds.length
        ? await db
            .select({
              screens: forms.publishedScreens,
              layout: forms.publishedLayout,
            })
            .from(forms)
            .where(and(inArray(forms.id, formIds), ne(forms.status, "draft")))
        : [];
      const all = [
        ...shown,
        screens.map((row) => row.screens),
        screens.map((row) => row.layout),
      ];
      // And the demo clips it names by key (PRD 91): a clip that isn't
      // published has no row, so it isn't in the manifest and doesn't show.
      return manifestOf([
        ...new Set([...mediaIdsIn(all), ...demoClipIdsIn(all)]),
      ]);
    },
    manifestOf,

    /**
     * The stored file a public address resolves to: the largest WebP no
     * wider than asked (else the smallest), or the original for files
     * served as they are. Private files need a valid signature.
     */
    async open(
      id: string,
      file: string,
      access: { exp?: string; sig?: string } = {},
    ): Promise<{
      row: Row;
      key: string;
      mime: string;
      size: number;
      file: string;
    } | null> {
      if (!filePattern.test(file)) return null;
      const row = await find(id);
      // Audio is a podcast's (PRD 122): it's served only by the podcast
      // routes, which check who may listen.
      if (!row || row.kind === "audio") return null;
      if (
        row.visibility === "private" &&
        !validSignature(id, file, access.exp, access.sig)
      )
        return null;
      if (!row.renditions.length)
        return {
          row,
          key: keyOf(row, originalFile(row)),
          mime: row.mime,
          size: row.bytes,
          file: originalFile(row),
        };
      const asked = /^(\d+)\.webp$/.exec(file)?.[1];
      const width = asked ? Number(asked) : Number.POSITIVE_INFINITY;
      // That width, else the widest that isn't wider, else the smallest.
      const answering = answeringWidth(
        row.renditions.map((each) => each.width),
        width,
      );
      const pick = row.renditions.find((each) => each.width === answering);
      if (!pick) return null;
      return {
        row,
        key: keyOf(row, webpFile(pick.width)),
        mime: "image/webp",
        size: pick.bytes,
        file: webpFile(pick.width),
      };
    },

    /** The uploaded bytes as they came, for admins. */
    async original(id: string) {
      const row = await find(id);
      if (!row) throw notFound();
      return {
        row,
        key: keyOf(row, originalFile(row)),
        mime: row.mime,
        size: row.bytes,
      };
    },

    /**
     * Links to private images' largest sizes that stay the same all day
     * (see dailyPath), by id; one that's gone or isn't an image has none.
     * Each link opens that one file only.
     */
    async dailyImagePaths(ids: string[]) {
      const links = new Map<string, string>();
      const unique = [...new Set(ids)];
      if (!unique.length) return links;
      const rows = await db
        .select()
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, unique));
      for (const row of rows)
        if (row.kind === "image" && row.renditions.length)
          links.set(row.id, dailyPath(row, largestFile(row)));
      return links;
    },

    read: (key: string, range?: { start: number; end: number }) =>
      storage.get(key, range),
    signedPath,
    /** Whether uploads can be kept, and what to set while they can't. */
    status,
    assertWritable,
  };
}
export type Media = ReturnType<typeof createMedia>;
/** What the restore of a version needs of the library (see restoredWith). */
export type RestoringMedia = Pick<
  Media,
  "awaitReplaces" | "restoredWith" | "standing" | "unbin" | "usageChanged"
>;
