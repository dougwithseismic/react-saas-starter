import { z } from "zod";

/**
 * The media library (PRD 75): files an admin uploads in Admin → Media or
 * from an image field in the editor. Pages keep an asset's canonical
 * address (`/media/<id>/<file>`); the public page response carries each
 * asset's sizes, alt text and placeholder in `media`, so images render
 * with `srcset` without the page content holding them. See
 * docs/handbook/37-media.md.
 */
export const mediaKinds = [
  "image",
  "video",
  "document",
  "captions",
  // Fonts (PRD 77, part B): uploaded, or copied from Google Fonts, for
  // the site's styles.
  "font",
  // Podcast episodes' audio (PRD 122, part A): never served at /media;
  // the podcast's addresses check who may listen.
  "audio",
  "other",
] as const;
export type MediaKind = (typeof mediaKinds)[number];
export const mediaKindLabels: Record<MediaKind, string> = {
  image: "Images",
  video: "Videos",
  document: "Documents",
  captions: "Captions",
  font: "Fonts",
  audio: "Audio",
  other: "Other",
};
export const mediaVisibilities = ["public", "private"] as const;
export type MediaVisibility = (typeof mediaVisibilities)[number];

const megabytes = (count: number) => count * 1024 * 1024;

/** The types the library takes, recognised by their bytes, not their names. */
export const mediaTypes = {
  "image/jpeg": { kind: "image", extension: "jpg", label: "JPEG" },
  "image/png": { kind: "image", extension: "png", label: "PNG" },
  "image/webp": { kind: "image", extension: "webp", label: "WebP" },
  "image/avif": { kind: "image", extension: "avif", label: "AVIF" },
  "image/gif": { kind: "image", extension: "gif", label: "GIF" },
  "image/svg+xml": { kind: "image", extension: "svg", label: "SVG" },
  "application/pdf": { kind: "document", extension: "pdf", label: "PDF" },
  "video/mp4": { kind: "video", extension: "mp4", label: "MP4" },
  "video/webm": { kind: "video", extension: "webm", label: "WebM" },
  // A video's captions (PRD 89), checked as WebVTT (see captions.ts).
  "text/vtt": { kind: "captions", extension: "vtt", label: "WebVTT" },
  // Web fonts for the site's styles (PRD 77, part B).
  "font/woff2": { kind: "font", extension: "woff2", label: "WOFF2" },
  "font/woff": { kind: "font", extension: "woff", label: "WOFF" },
  "font/ttf": { kind: "font", extension: "ttf", label: "TrueType" },
  "font/otf": { kind: "font", extension: "otf", label: "OpenType" },
  // Podcast episodes (PRD 122, part A).
  "audio/mpeg": { kind: "audio", extension: "mp3", label: "MP3" },
  "audio/mp4": { kind: "audio", extension: "m4a", label: "M4A" },
} as const satisfies Record<
  string,
  { kind: MediaKind; extension: string; label: string }
>;
export type MediaMime = keyof typeof mediaTypes;
export const mediaMimes = Object.keys(mediaTypes) as [
  MediaMime,
  ...MediaMime[],
];

export const mediaLimits = {
  /** Largest file per kind. */
  bytes: {
    image: megabytes(20),
    document: megabytes(25),
    video: megabytes(100),
    captions: megabytes(1),
    font: megabytes(5),
    // About an hour and three quarters at 128 kbps.
    audio: megabytes(100),
    other: 0,
  } satisfies Record<MediaKind, number>,
  /** The largest upload of any kind, checked before the type is known. */
  uploadBytes: megabytes(100),
  /** Pixels a raster image may decode to (about 10,000 × 10,000). */
  pixels: 100_000_000,
  filename: 200,
  alt: 500,
  folder: 60,
  /** Assets a library page lists. */
  pageSize: 60,
} as const;

/** WebP widths made for each raster image, never wider than the original. */
export const mediaWidths = [320, 640, 960, 1280, 1920] as const;
export function renditionWidths(width: number): number[] {
  const largest = Math.min(Math.max(1, Math.round(width)), 1920);
  return [...mediaWidths.filter((each) => each < largest), largest];
}

/** What a file input offers: the types above, by type and extension. */
export const mediaAccept = [
  ...mediaMimes,
  ...new Set(Object.values(mediaTypes).map((type) => `.${type.extension}`)),
  ".jpeg",
].join(",");
/** What a file input offers for one kind of file, such as a replacement. */
export const mediaAcceptFor = (kind: MediaKind) =>
  mediaMimes.filter((mime) => mediaTypes[mime].kind === kind).join(",");
export const imageAccept = mediaAcceptFor("image");

export const mediaIdPattern = /^[0-9a-f]{32}$/;
// A file's address, or a video directive's src="media:<id>" (PRD 97 part B).
const mediaAddress =
  /\/media\/([0-9a-f]{32})\/[\w.-]+|\bmedia:([0-9a-f]{32})(?![0-9a-f])/g;

/** A public address of an asset in the library, by its id and file. */
export const mediaPath = (id: string, file: string) => `/media/${id}/${file}`;

/** The asset an address points at, if it's one of the library's. */
export function mediaIdOf(src: string | undefined | null): string | null {
  if (!src) return null;
  const match = /\/media\/([0-9a-f]{32})\/[\w.-]+(?:[?#].*)?$/.exec(src);
  return match?.[1] ?? null;
}

/**
 * The asset a picture's address is when it's exactly a library address on
 * this site, `/media/<id>/<file>` as the picker sets it (with a revision,
 * `?v=`, at most): never on another host. `mediaIdOf` reads any address
 * that ends like one.
 */
export function libraryPictureId(src: string): string | null {
  const match = /^\/media\/([0-9a-f]{32})\/[\w-][\w.-]*(?:\?v=[\w-]+)?$/.exec(
    src,
  );
  return match?.[1] ?? null;
}

/** Every library asset a page's content (or any value) points at. */
export function mediaIdsIn(value: unknown): string[] {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return [
    ...new Set([...text.matchAll(mediaAddress)].map((m) => m[1] ?? m[2] ?? "")),
  ];
}

export const mediaFolderSchema = z
  .string()
  .trim()
  .max(
    mediaLimits.folder,
    `Keep folder names under ${mediaLimits.folder} characters`,
  )
  .regex(/^[^/\\]*$/, "Folder names can't contain slashes");
export const mediaFilenameSchema = z
  .string()
  .trim()
  .min(1, "Give the file a name")
  .max(mediaLimits.filename);

/** Where the image's subject is, as fractions across and down. */
export const mediaFocusSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type MediaFocus = z.infer<typeof mediaFocusSchema>;

export const mediaRenditionSchema = z.object({
  width: z.number().int(),
  height: z.number().int(),
  bytes: z.number().int(),
});
export type MediaRendition = z.infer<typeof mediaRenditionSchema>;

/**
 * Somewhere an asset shows or is about to: a page (its draft, published
 * copy, a translation, a test variant, an audience's content or an agent's
 * pending edit), an answer or its translation, the site's share image, a
 * download, a form, an author, an agent's proposal waiting for approval,
 * a video it's the poster, captions or other format of (PRD 89), or a
 * public doc that plays it.
 */
export const mediaUsageTypes = [
  "page",
  "answer",
  "site",
  "download",
  "form",
  "author",
  "proposal",
  "media",
  "doc",
  // The store (PRD 93): a product's images or a category's image.
  "product",
  "category",
  // A newsletter post's episode (PRD 122, part A), cover or words.
  "post",
  // Places a bulk delete must keep too (PRD 131): a course, the community
  // (a post, an event, a space), a glossary term, an email template, a
  // member's profile photo, an order's item, and the rest (a saved page
  // template, a topic, a newsletter recommendation).
  "course",
  "community",
  "term",
  "email",
  "member",
  "order",
  "other",
] as const;
export const mediaUsageSchema = z.object({
  type: z.enum(mediaUsageTypes),
  id: z.string(),
  title: z.string(),
  /** Its public address, or "" when it has none of its own. */
  path: z.string(),
  /** Where an admin edits it. */
  edit: z.string(),
});
export type MediaUsage = z.infer<typeof mediaUsageSchema>;

/** Another library file a video points at: its poster, captions or other format. */
export const mediaLinkedSchema = z.object({
  id: z.string(),
  kind: z.enum(mediaKinds),
  filename: z.string(),
  mime: z.string(),
  url: z.string(),
  src: z.string(),
  thumb: z.string(),
});
export type MediaLinked = z.infer<typeof mediaLinkedSchema>;

/**
 * What a video carries with it (PRD 89), wherever it's used: a poster image
 * shown before it plays, WebVTT captions, and the same video in another
 * format (a WebM beside an MP4). Each is a library file of its own.
 */
export const mediaVideoSchema = z.object({
  poster: mediaLinkedSchema.nullable(),
  captions: mediaLinkedSchema.nullable(),
  alternate: mediaLinkedSchema.nullable(),
});
export type MediaVideo = z.infer<typeof mediaVideoSchema>;
/** The update fields that set a video's companions, by the file's id. */
export const mediaVideoLinks = ["poster", "captions", "alternate"] as const;
export type MediaVideoLink = (typeof mediaVideoLinks)[number];
/** The kind of file each companion must be. */
export const mediaVideoLinkKinds: Record<MediaVideoLink, MediaKind> = {
  poster: "image",
  captions: "captions",
  alternate: "video",
};

export const mediaAssetSchema = z.object({
  id: z.string(),
  kind: z.enum(mediaKinds),
  visibility: z.enum(mediaVisibilities),
  filename: z.string(),
  mime: z.string(),
  bytes: z.number().int(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  alt: z.string(),
  focus: mediaFocusSchema.nullable(),
  folder: z.string(),
  renditions: z.array(mediaRenditionSchema),
  /** A tiny blurred WebP as a data URL, for opaque images. */
  placeholder: z.string().nullable(),
  /** The image's dominant colour, like #a1b2c3, for opaque images. */
  color: z.string().nullable(),
  /**
   * The address pages keep, `/media/<id>/original.<ext>`: the same whatever
   * the width and when the file is replaced. Images answer it with their
   * largest WebP size.
   */
  url: z.string(),
  /** The current file's address, cached for a year (changes on replace). */
  src: z.string(),
  /** A small version for thumbnails. */
  thumb: z.string(),
  /** Changes when the file is replaced. */
  revision: z.string(),
  uploadedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  usedOn: z.array(mediaUsageSchema),
  /** A video's poster, captions and other format; null for other kinds. */
  video: mediaVideoSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /**
   * In the bin since (PRD 131), or null. A binned file is hidden from the
   * library and still served; it's removed mediaBinDays later unless it's
   * restored or found in use.
   */
  deletedAt: z.string().nullable().optional(),
});
export type MediaAsset = z.infer<typeof mediaAssetSchema>;

/**
 * Where uploads go. Not ready in production until S3_BUCKET (with its
 * endpoint and keys) or MEDIA_DIR is set: uploads are refused until then,
 * and everything else keeps working.
 */
export const mediaStorageStatusSchema = z.object({
  ready: z.boolean(),
  kind: z.enum(["s3", "disk"]),
  /** What to set, while it isn't ready. */
  problem: z.string().nullable(),
});
export type MediaStorageStatus = z.infer<typeof mediaStorageStatusSchema>;
export const mediaStorageUnsetMessage = "Media storage isn't set up";

const flag = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

/** The Used filter (PRD 131): files something uses, or files nothing does. */
export const mediaUsedFilters = ["used", "unused"] as const;
export type MediaUsedFilter = (typeof mediaUsedFilters)[number];

const mediaFilterFields = {
  q: z.string().trim().max(200).optional(),
  kind: z.enum(mediaKinds).optional(),
  /** One folder's assets; "" is the ones in no folder. Unset, all. */
  folder: z.string().max(mediaLimits.folder).optional(),
  missingAlt: flag,
  /** Worked out on the server from every place a file can be used. */
  used: z.enum(mediaUsedFilters).optional(),
  /** The bin instead of the library: the files a bulk delete put there. */
  binned: flag,
};

export const mediaListQuerySchema = z.object({
  ...mediaFilterFields,
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(200)
    .default(mediaLimits.pageSize),
});
export type MediaListQuery = z.input<typeof mediaListQuerySchema>;

export const mediaListSchema = z.object({
  assets: z.array(mediaAssetSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Every folder, with how many assets it holds. */
  folders: z.array(z.object({ name: z.string(), count: z.number().int() })),
  /** How many assets of each kind, and in all. */
  counts: z.object({
    all: z.number().int(),
    image: z.number().int(),
    video: z.number().int(),
    document: z.number().int(),
    captions: z.number().int(),
    font: z.number().int(),
    audio: z.number().int(),
    other: z.number().int(),
    missingAlt: z.number().int(),
    /** How many files are in the bin. */
    binned: z.number().int().optional(),
  }),
  /** The largest file per kind, for the upload hint. */
  limits: z.object({
    image: z.number().int(),
    video: z.number().int(),
    document: z.number().int(),
  }),
  storage: mediaStorageStatusSchema,
  /**
   * The In use marks come from a reading of usage that was being replaced
   * as this was answered (PRD 131): ask again in a moment for the new one.
   * Unset when the marks are current.
   */
  usageBehind: z.boolean().optional(),
});
export type MediaList = z.infer<typeof mediaListSchema>;

/** How many files "Select all" selects at most. */
export const mediaSelectAllLimit = 2000;
/**
 * How many files one bulk request takes: everything Select all can select,
 * so a selection is decided as a whole (a video with its poster) and never
 * split across requests. The browser sends more in batches.
 */
export const mediaBulkLimit = mediaSelectAllLimit;
/**
 * A bulk delete keeps a file uploaded this recently, in use or not: it may
 * be on a page that hasn't been saved yet.
 */
export const mediaRecentMs = 24 * 60 * 60 * 1000;
/** How long a file stays in the bin, still served, before it's removed. */
export const mediaBinDays = 30;
/** When a file binned at `deletedAt` is due to be removed. */
export const mediaPurgeAt = (deletedAt: string | Date) =>
  new Date(new Date(deletedAt).getTime() + mediaBinDays * 24 * 60 * 60 * 1000);

/** "Select all" asks for every file the filters show, across pages. */
export const mediaSelectionQuerySchema = z.object(mediaFilterFields);
export const mediaSelectionSchema = z.object({
  /** Newest first, as the list shows them; at most mediaSelectAllLimit. */
  files: z.array(z.object({ id: z.string(), inUse: z.boolean() })),
  /** How many files the filters show in all. */
  total: z.number().int(),
});
export type MediaSelection = z.infer<typeof mediaSelectionSchema>;

const mediaBulkIds = z
  .array(z.string().regex(mediaIdPattern, "Pick files from the library"))
  .min(1, "Select at least one file")
  .max(mediaBulkLimit, `Send up to ${mediaBulkLimit} files at a time`);

/**
 * Moves the files nothing uses to the bin and keeps the rest (PRD 131).
 * Nothing is removed: a binned file is still served, and is removed
 * mediaBinDays later unless it's restored or found in use. There is no way
 * to bin a file in use from here: take it off those places first.
 */
export const mediaBulkDeleteSchema = z.strictObject({ ids: mediaBulkIds });
export type MediaBulkDelete = z.infer<typeof mediaBulkDeleteSchema>;
export const mediaBulkDeleteResultSchema = z.object({
  /** The files now in the bin. */
  deleted: z.array(z.string()),
  /**
   * Each file kept: because something uses it, with those places, or
   * because it was uploaded in the last day (mediaRecentMs).
   */
  kept: z.array(
    z.object({
      id: z.string(),
      filename: z.string(),
      why: z.enum(["used", "recent"]),
      usedOn: z.array(mediaUsageSchema),
    }),
  ),
  /** Ids that weren't in the library: deleted or binned meanwhile. */
  missing: z.array(z.string()),
});
export type MediaBulkDeleteResult = z.infer<typeof mediaBulkDeleteResultSchema>;

/** What a bulk delete of these files would do, asked before it's confirmed. */
export const mediaBulkDeleteCheckSchema = z.object({
  deletable: z.number().int(),
  inUse: z.number().int(),
  /** Unused, but uploaded in the last day, so kept. */
  recent: z.number().int(),
  missing: z.number().int(),
});
export type MediaBulkDeleteCheck = z.infer<typeof mediaBulkDeleteCheckSchema>;

/** Takes files out of the bin, each with the companions binned with it. */
export const mediaBulkRestoreSchema = z.strictObject({ ids: mediaBulkIds });
export type MediaBulkRestore = z.infer<typeof mediaBulkRestoreSchema>;
export const mediaBulkRestoreResultSchema = z.object({
  /** Every file back in the library: the ones asked for and their companions. */
  restored: z.array(z.string()),
  /** Ids that weren't in the bin. */
  missing: z.array(z.string()),
});
export type MediaBulkRestoreResult = z.infer<
  typeof mediaBulkRestoreResultSchema
>;

/**
 * Empty the bin now (PRD 131, part B): each binned file is removed for good
 * through the same usage check as the purge. One that something uses isn't
 * removed: it goes back to the library, with where.
 */
export const mediaBinEmptyResultSchema = z.object({
  /** How many files were removed for good. */
  purged: z.number().int(),
  /** Files found in use, now back in the library. */
  restored: z.array(
    z.object({
      id: z.string(),
      filename: z.string(),
      usedOn: z.array(mediaUsageSchema),
    }),
  ),
  /**
   * Files it couldn't remove or restore, with why. They're still in the
   * bin; the rest of the request went on without them.
   */
  failed: z
    .array(
      z.object({ id: z.string(), filename: z.string(), message: z.string() }),
    )
    .optional(),
  /** Still in the bin: ask again (a request takes mediaBinEmptyBatch). */
  left: z.number().int(),
});
export type MediaBinEmptyResult = z.infer<typeof mediaBinEmptyResultSchema>;
/** How many files one "empty the bin" request removes. */
export const mediaBinEmptyBatch = 100;

/**
 * Replace everywhere (PRD 131, part B): one file's uses given to another
 * file of the same kind. `rewritten` are the places changed in the same
 * step; `manual` name the file in a way that can't be rewritten (a demo
 * clip's key, a member's own post, an order's record, the docs) and are
 * for the admin to change by hand; `blocked` are agents' edits and calls
 * waiting for review, which refuse the whole replace until they're decided.
 */
export const mediaReplaceUsesQuerySchema = z.object({
  with: z.string().regex(mediaIdPattern, "Pick a file from the library"),
});
export const mediaReplaceUsesSchema = z.strictObject({
  with: z.string().regex(mediaIdPattern, "Pick a file from the library"),
});
export const mediaReplacePlanSchema = z.object({
  rewritten: z.array(mediaUsageSchema),
  manual: z.array(mediaUsageSchema),
  blocked: z.array(mediaUsageSchema),
});
export type MediaReplacePlan = z.infer<typeof mediaReplacePlanSchema>;
export const mediaReplaceUsesResultSchema = z.object({
  /** The places that now show the other file. */
  changed: z.array(mediaUsageSchema),
  /** The places that still use the first file. */
  left: z.array(mediaUsageSchema),
});
export type MediaReplaceUsesResult = z.infer<
  typeof mediaReplaceUsesResultSchema
>;

/**
 * What restoring an old version of a page or a component did about the
 * library files it names (PRD 131). History isn't rewritten by Replace
 * everywhere, so the version passes through the replacements made since
 * as it's restored.
 */
export const mediaRestoredSchema = z.object({
  /**
   * Files replaced everywhere since the version was made: the draft shows
   * the file their uses went to (`to`, and its name).
   */
  replaced: z.array(
    z.object({ from: z.string(), to: z.string(), filename: z.string() }),
  ),
  /** Files the draft now uses that were in the bin: back in the library. */
  unbinned: z.array(z.object({ id: z.string(), filename: z.string() })),
  /**
   * Addresses in the version of files deleted since. The restore went
   * ahead; they show nothing until other files are picked.
   */
  missing: z.array(z.string()),
});
export type MediaRestored = z.infer<typeof mediaRestoredSchema>;

/** Puts several files in one folder; "" takes them out of theirs. */
export const mediaBulkMoveSchema = z.strictObject({
  ids: mediaBulkIds,
  folder: mediaFolderSchema,
});
export type MediaBulkMove = z.infer<typeof mediaBulkMoveSchema>;
export const mediaBulkMoveResultSchema = z.object({
  moved: z.array(z.string()),
  missing: z.array(z.string()),
});
export type MediaBulkMoveResult = z.infer<typeof mediaBulkMoveResultSchema>;

export const mediaUploadQuerySchema = z.object({
  filename: mediaFilenameSchema,
  folder: mediaFolderSchema.optional(),
});
export const mediaReplaceQuerySchema = z.object({
  filename: mediaFilenameSchema.optional(),
});

const linkedId = z
  .string()
  .regex(mediaIdPattern, "Pick a file from the library")
  .nullable()
  .optional();
export const mediaUpdateSchema = z
  .object({
    alt: z.string().trim().max(mediaLimits.alt).optional(),
    focus: mediaFocusSchema.nullable().optional(),
    folder: mediaFolderSchema.optional(),
    filename: mediaFilenameSchema.optional(),
    // A video's poster image, captions and other format, by file id; null
    // takes it off (PRD 89).
    poster: linkedId,
    captions: linkedId,
    alternate: linkedId,
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    "Change the alt text, focal point, folder, name, poster, captions or other format",
  );
export type MediaUpdate = z.infer<typeof mediaUpdateSchema>;

/** What a page needs to render one asset: sizes, alt text and placeholder. */
export const mediaManifestEntrySchema = z.object({
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  alt: z.string(),
  focus: mediaFocusSchema.nullable(),
  placeholder: z.string().nullable(),
  color: z.string().nullable(),
  /** The current file at its largest size. */
  src: z.string(),
  /** Every WebP size, for `srcset`; empty for files served as they are. */
  srcset: z.string(),
  /**
   * A video's player (PRD 89): its files to choose from (WebM first), the
   * poster's address (its own entry is in the same manifest), the captions
   * file and when it was uploaded, for VideoObject.
   */
  video: z
    .object({
      sources: z.array(z.object({ src: z.string(), type: z.string() })),
      poster: z.string().nullable(),
      captions: z.string().nullable(),
      uploadedAt: z.string(),
    })
    .optional(),
});
export type MediaManifestEntry = z.infer<typeof mediaManifestEntrySchema>;
/** By asset id, every library asset a page points at. */
export const mediaManifestSchema = z.record(
  z.string(),
  mediaManifestEntrySchema,
);
export type MediaManifest = z.infer<typeof mediaManifestSchema>;
/** The editor asks for the assets its page points at, by id. */
export const mediaManifestQuerySchema = z.object({
  ids: z
    .string()
    .max(33 * 200)
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(z.string().regex(mediaIdPattern)).max(200)),
});

/** The error codes media routes answer with, besides the shared ones. */
export const mediaErrorCodes = {
  inUse: "MEDIA_IN_USE",
  unsupported: "UNSUPPORTED_MEDIA_TYPE",
  tooLarge: "PAYLOAD_TOO_LARGE",
  kindMismatch: "MEDIA_KIND_MISMATCH",
  unreadable: "MEDIA_UNREADABLE",
  storageUnset: "MEDIA_STORAGE_NOT_SET_UP",
  /** An agent's edit or call is waiting on a place the file is used. */
  replaceBlocked: "MEDIA_REPLACE_BLOCKED",
  /** What the docs use couldn't be read, so nothing was deleted or filtered. */
  usageUnknown: "MEDIA_USAGE_UNKNOWN",
  /** A published demo file points at a revision whose files aren't in storage. */
  filesMissing: "MEDIA_FILES_MISSING",
} as const;

/** Why a file of this type is too large, or null when it fits. */
export function mediaSizeProblem(mime: MediaMime, bytes: number) {
  const { kind, label } = mediaTypes[mime];
  const limit = mediaLimits.bytes[kind];
  if (bytes <= limit) return null;
  return `${label} files can be up to ${formatBytes(limit)}; this one is ${formatBytes(bytes)}.${kind === "image" ? " Export it smaller or as WebP." : ""}`;
}

/** "2.4 MB", "820 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const [value, unit] =
    bytes < 1024 ** 3 ? [bytes / 1024 ** 2, "MB"] : [bytes / 1024 ** 3, "GB"];
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`;
}
