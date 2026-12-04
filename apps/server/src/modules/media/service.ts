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
  type MediaKind,
  type MediaLinked,
  type MediaList,
  type MediaManifest,
  type MediaManifestEntry,
  type MediaMime,
  type MediaStorageStatus,
  type MediaUpdate,
  type MediaUsage,
  type MediaVideoLink,
  mediaErrorCodes,
  mediaIdPattern,
  mediaIdsIn,
  mediaKinds,
  mediaLimits,
  type mediaListQuerySchema,
  mediaPath,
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
  gt,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { expandTrees } from "../components/live.js";
import type { Components } from "../components/service.js";
import { prepareImage, UnreadableImageError } from "./images.js";
import { blankMp4Metadata, stripSvgMetadata } from "./metadata.js";
import { sniff, svgRefusal } from "./sniff.js";
import type { MediaStorage } from "./storage.js";

const { mediaAssets } = schema;
type Row = typeof mediaAssets.$inferSelect;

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
  /** The public docs' videos, read when "Used on" is worked out. */
  docVideos?: () => DocVideoUse[] | Promise<DocVideoUse[]>;
  /**
   * The published components (PRD 78), to find the images their instances
   * show in tests' variants and audiences' content.
   */
  components?: Pick<Components, "live">;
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
  status: 400 | 404 | 409 | 413 | 415 | 422,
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
      isNew ? new Map<string, MediaUsage[]>() : usages([row.id]),
      companionsOf([row]),
    ]);
    return toAsset(row, used.get(row.id) ?? [], uploader ?? null, companions);
  }

  /** A page holding an instance of each of these components, by component. */
  async function pagesWith(componentIds: string[]) {
    const found = new Map<string, string>();
    if (!componentIds.length) return found;
    const { pages } = schema;
    // A cheap text match first; the tree says which.
    const rows = await db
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
   * Where library assets show or are about to, by asset id: pages (draft,
   * published, each translation, test variants, audience content and agents'
   * pending edits), reusable components (draft and published; a deleted
   * one's left out), answers and their translations, the site's share image,
   * downloads, forms (drafts and published), authors, and agents' proposals
   * waiting for approval. A regular expression over the stored text and JSON,
   * naming only the ids asked about, picks the rows; the ids are read from
   * them here. Accounts' own avatars and organisation logos aren't checked:
   * they're set by their owners, not from the library.
   */
  async function usages(ids: string[]): Promise<Map<string, MediaUsage[]>> {
    const found = new Map<string, MediaUsage[]>();
    if (!ids.length) return found;
    const wanted = new Set(ids);
    // Ids come from rows (32 hex characters), so they're safe in a pattern.
    // A file's address, or a video directive's media:<id> (PRD 97 part B).
    const pattern = `(/media/|media:)(${ids.join("|")})`;
    const has = (column: SQL | SQL.Aliased | unknown) =>
      sql`${column}::text ~ ${pattern}`;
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
    ] = await Promise.all([
      db
        .select({
          ...pageColumns,
          content: pages.content,
          published: pages.published,
          shareImage: pages.shareImage,
        })
        .from(pages)
        .where(
          or(has(pages.content), has(pages.published), has(pages.shareImage)),
        ),
      db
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
      db
        .select({ ...pageColumns, content: experimentVariants.content })
        .from(experimentVariants)
        .innerJoin(
          experiments,
          eq(experiments.id, experimentVariants.experimentId),
        )
        .innerJoin(pages, eq(pages.id, experiments.pageId))
        .where(has(experimentVariants.content)),
      db
        .select({ ...pageColumns, content: pageRules.content })
        .from(pageRules)
        .innerJoin(pages, eq(pages.id, pageRules.pageId))
        .where(has(pageRules.content)),
      // An agent's edit waiting for review would put the file back.
      db
        .select({
          ...pageColumns,
          edit: pageEdits.id,
          fields: pageEdits.fields,
        })
        .from(pageEdits)
        .innerJoin(pages, eq(pages.id, pageEdits.pageId))
        .where(and(eq(pageEdits.status, "pending"), has(pageEdits.fields))),
      db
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
      db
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
      db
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
      db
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
      db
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
      db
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
      db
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
      db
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
      // Public docs that play it, from their ::video lines.
      Promise.resolve(options.docVideos?.() ?? []).catch((error: unknown) => {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Reading the docs' videos failed; they're left out of Used on",
        );
        return [] as DocVideoUse[];
      }),
      // Store products (PRD 93): their images, share image, the image
      // each variant shows and a digital product's file (part C).
      db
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
      db
        .select({
          productId: storeVariants.productId,
          image: storeVariants.image,
        })
        .from(storeVariants)
        .where(has(storeVariants.image)),
      db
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
      db
        .select({ draft: siteStyles.draft, published: siteStyles.published })
        .from(siteStyles)
        .where(or(has(siteStyles.draft), has(siteStyles.published))),
      // Reusable components (PRD 78): every instance shows the main, so a
      // file in one is on every page it's placed on, or will be.
      db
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
      db
        .select({
          id: newsletterPosts.id,
          slug: newsletterPosts.slug,
          title: newsletterPosts.title,
          audioId: sql<string>`${newsletterPosts.episode}->>'audioId'`,
        })
        .from(newsletterPosts)
        .where(inArray(sql`${newsletterPosts.episode}->>'audioId'`, ids)),
      db
        .select({
          artworkId: sql<string>`${newsletterPodcast.show}->>'artworkId'`,
        })
        .from(newsletterPodcast)
        .where(inArray(sql`${newsletterPodcast.show}->>'artworkId'`, ids)),
    ]);
    for (const row of own)
      add([row.content, row.published, row.shareImage], page(row));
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
    const placed = await pagesWith(componentRows.map((row) => row.id));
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
  async function manifestOf(ids: string[]): Promise<MediaManifest> {
    if (!ids.length) return {};
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(inArray(mediaAssets.id, ids), eq(mediaAssets.visibility, "public")),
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

  return {
    async list(
      query: z.output<typeof mediaListQuerySchema>,
      { privacy = fullView }: { privacy?: Privacy } = {},
    ): Promise<MediaList> {
      const shown = siteMedia(privacy);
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
      const missingAlt = and(
        eq(mediaAssets.kind, "image"),
        eq(mediaAssets.alt, ""),
      ) as SQL;
      if (query.missingAlt) filters.push(missingAlt);
      const where = filters.length ? and(...filters) : undefined;
      const [rows, [total], folders, kinds, [missing]] = await Promise.all([
        db
          .select({
            asset: mediaAssets,
            uploader: { id: schema.user.id, name: schema.user.name },
          })
          .from(mediaAssets)
          .leftJoin(schema.user, eq(schema.user.id, mediaAssets.uploadedBy))
          .where(where)
          .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ value: count() }).from(mediaAssets).where(where),
        db
          .select({ name: mediaAssets.folder, count: count() })
          .from(mediaAssets)
          .where(and(ne(mediaAssets.folder, ""), shown))
          .groupBy(mediaAssets.folder)
          .orderBy(mediaAssets.folder),
        db
          .select({ kind: mediaAssets.kind, count: count() })
          .from(mediaAssets)
          .where(shown)
          .groupBy(mediaAssets.kind),
        db
          .select({ value: count() })
          .from(mediaAssets)
          .where(and(missingAlt, shown)),
      ]);
      const [used, companions] = await Promise.all([
        usages(rows.map(({ asset }) => asset.id)),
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
      };
    },

    async get(id: string, privacy: Privacy = fullView) {
      const row = await find(id);
      if (!row) throw notFound();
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
      const used = (await usages([id])).get(id) ?? [];
      if (used.length)
        throw fail(
          409,
          `${row.filename} is used on ${listNames(used.map((each) => each.title))}. Remove it there first, then delete it.`,
          mediaErrorCodes.inUse,
        );
      await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
      await removeQuietly([...keysOf(row), ...retireNow(id)], "a deleted file");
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
      const [smallest] = row.renditions;
      const pick =
        row.renditions.filter((each) => each.width <= width).at(-1) ?? smallest;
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
