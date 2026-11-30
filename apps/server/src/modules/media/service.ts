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
  formIdsIn,
  isOverlaySlug,
  isPartSlug,
  type MediaAsset,
  type MediaKind,
  type MediaList,
  type MediaManifest,
  type MediaManifestEntry,
  type MediaMime,
  type MediaStorageStatus,
  type MediaUpdate,
  type MediaUsage,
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
  pagePath,
  type SitePage,
  siteParts,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { prepareImage, UnreadableImageError } from "./images.js";
import { sniff, svgRefusal } from "./sniff.js";
import type { MediaStorage } from "./storage.js";

const { mediaAssets } = schema;
type Row = typeof mediaAssets.$inferSelect;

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
  logger?: Pick<Logger, "warn" | "info">;
  now?: () => Date;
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
  const logger = options.logger ?? quiet;
  const now = options.now ?? (() => new Date());
  const publicUrl = options.publicUrl?.replace(/\/+$/, "");

  const extension = (mime: string) =>
    mediaTypes[mime as MediaMime]?.extension ?? "bin";
  const originalFile = (row: Pick<Row, "mime">) =>
    `original.${extension(row.mime)}`;
  const keyOf = (row: Pick<Row, "id" | "revision">, file: string) =>
    `${row.id}/${row.revision}/${file}`;
  const keysOf = (
    row: Pick<Row, "id" | "revision" | "mime" | "renditions">,
  ) => [
    keyOf(row, originalFile(row)),
    ...row.renditions.map((each) => keyOf(row, webpFile(each.width))),
  ];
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
  /** A link to a file that works for a while, for private files. */
  function signedPath(row: Row, file: string, seconds = 3600) {
    const expires = Math.floor(now().getTime() / 1000) + seconds;
    return `${mediaPath(row.id, file)}?exp=${expires}&sig=${signature(row.id, file, expires)}`;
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

  function toAsset(
    row: Row,
    usedOn: MediaUsage[] = [],
    uploader: { id: string; name: string } | null = null,
  ): MediaAsset {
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
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function manifestEntry(row: Row): MediaManifestEntry {
    return {
      width: row.width,
      height: row.height,
      alt: row.alt,
      focus: row.focus ?? null,
      placeholder: row.placeholder,
      color: row.color,
      src: fileUrl(row, largestFile(row)),
      srcset: srcset(row),
    };
  }

  async function find(id: string) {
    if (!mediaIdPattern.test(id)) return null;
    const [row] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id));
    return row ?? null;
  }
  /** An asset with its uploader and, unless it's brand new, where it's used. */
  async function withDetails(row: Row, { isNew = false } = {}) {
    const [[uploader], used] = await Promise.all([
      row.uploadedBy
        ? db
            .select({ id: schema.user.id, name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.id, row.uploadedBy))
        : [],
      isNew ? new Map<string, MediaUsage[]>() : usages([row.id]),
    ]);
    return toAsset(row, used.get(row.id) ?? [], uploader ?? null);
  }

  /**
   * Where library assets show or are about to, by asset id: pages (draft,
   * published, each translation, test variants, audience content and agents'
   * pending edits), answers and their translations, the site's share image,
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
    const pattern = `/media/(${ids.join("|")})/`;
    const has = (column: SQL | SQL.Aliased | unknown) =>
      sql`${column}::text ~ ${pattern}`;
    const add = (value: unknown, usage: MediaUsage) => {
      for (const id of mediaIdsIn(value)) {
        if (!wanted.has(id)) continue;
        const list = found.get(id) ?? [];
        if (
          !list.some((each) => each.type === usage.type && each.id === usage.id)
        )
          list.push(usage);
        found.set(id, list);
      }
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
      // A form's questions, images and where it sends people after, and
      // its designed screens (PRD 87, part A).
      db
        .select({
          id: forms.id,
          name: forms.name,
          draft: forms.draft,
          published: forms.published,
          screens: forms.screens,
          publishedScreens: forms.publishedScreens,
        })
        .from(forms)
        .where(
          or(
            has(forms.draft),
            has(forms.published),
            has(forms.screens),
            has(forms.publishedScreens),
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
      add([row.draft, row.published, row.screens, row.publishedScreens], {
        type: "form",
        id: row.id,
        title: `${row.name} (form)`,
        path: "",
        edit: `/admin/forms/${encodeURIComponent(row.id)}`,
      });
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
    return found;
  }

  type Prepared = Awaited<ReturnType<typeof prepare>>;
  /** Checks a file by its bytes and makes what the library keeps of it. */
  async function prepare(bytes: Uint8Array) {
    const sniffed = sniff(bytes);
    if (!sniffed.ok)
      throw fail(415, sniffed.reason, mediaErrorCodes.unsupported);
    const { mime, kind } = sniffed;
    const tooLarge = mediaSizeProblem(mime, bytes.length);
    if (tooLarge) throw fail(413, tooLarge, mediaErrorCodes.tooLarge);
    if (mime === "image/svg+xml") {
      const refusal = svgRefusal(bytes);
      if (refusal) throw fail(415, refusal, mediaErrorCodes.unsupported);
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

  /** Writes a prepared file under a revision, removing what it wrote if a write fails. */
  async function store(id: string, revision: string, prepared: Prepared) {
    const at = (file: string) => keyOf({ id, revision }, file);
    const files = [
      {
        key: at(originalFile(prepared)),
        data: prepared.bytes,
        type: prepared.mime as string,
      },
      ...(prepared.image?.renditions ?? []).map((each) => ({
        key: at(webpFile(each.width)),
        data: each.data as Uint8Array,
        type: "image/webp",
      })),
    ];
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

  const fileColumns = (prepared: Prepared) => ({
    mime: prepared.mime,
    kind: prepared.kind,
    bytes: prepared.bytes.length,
    width: prepared.image?.width ?? null,
    height: prepared.image?.height ?? null,
    renditions: (prepared.image?.renditions ?? []).map(
      ({ width, height, bytes }) => ({ width, height, bytes }),
    ),
    placeholder: prepared.image?.placeholder ?? null,
    color: prepared.image?.color ?? null,
  });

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
  async function manifestOf(ids: string[]): Promise<MediaManifest> {
    if (!ids.length) return {};
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(inArray(mediaAssets.id, ids), eq(mediaAssets.visibility, "public")),
      );
    return Object.fromEntries(rows.map((row) => [row.id, manifestEntry(row)]));
  }

  return {
    async list(
      query: z.output<typeof mediaListQuerySchema>,
    ): Promise<MediaList> {
      const filters: SQL[] = [];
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
          .where(ne(mediaAssets.folder, ""))
          .groupBy(mediaAssets.folder)
          .orderBy(mediaAssets.folder),
        db
          .select({ kind: mediaAssets.kind, count: count() })
          .from(mediaAssets)
          .groupBy(mediaAssets.kind),
        db.select({ value: count() }).from(mediaAssets).where(missingAlt),
      ]);
      const used = await usages(rows.map(({ asset }) => asset.id));
      const counts = {
        all: 0,
        image: 0,
        video: 0,
        document: 0,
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

    async get(id: string) {
      const row = await find(id);
      if (!row) throw notFound();
      return withDetails(row);
    },

    async upload(
      actorId: string,
      input: { filename: string; folder?: string },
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
            visibility: "public",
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
      const [row] = await db
        .update(mediaAssets)
        .set({ ...change, updatedAt: now() })
        .where(eq(mediaAssets.id, mediaIdPattern.test(id) ? id : ""))
        .returning();
      if (!row) throw notFound();
      return withDetails(row);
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
     * Sizes, alt text and placeholders for every public asset a public page
     * may show: its content, header and footer, and the variants of its
     * running tests and its audiences' content, which replace it in the
     * browser.
     */
    async siteManifest(site: SitePage): Promise<MediaManifest> {
      const { experimentVariants, forms, pageRules, pages } = schema;
      const [variants, rules] = await Promise.all([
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
      // Overlays' images too (PRD 79, part C), and the screens of the
      // forms it shows (PRD 87, part A).
      const shown = [
        site.page,
        site.header,
        site.footer,
        site.overlays,
        variants,
        rules,
      ];
      const formIds = [...formIdsIn(shown)].slice(0, 20);
      const screens = formIds.length
        ? await db
            .select({ screens: forms.publishedScreens })
            .from(forms)
            .where(and(inArray(forms.id, formIds), ne(forms.status, "draft")))
        : [];
      return manifestOf(
        mediaIdsIn([...shown, screens.map((row) => row.screens)]),
      );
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
      if (!row) return null;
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

    read: (key: string, range?: { start: number; end: number }) =>
      storage.get(key, range),
    signedPath,
    /** Whether uploads can be kept, and what to set while they can't. */
    status,
    assertWritable,
  };
}
export type Media = ReturnType<typeof createMedia>;
