import {
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The media library (PRD 75): files admins upload in Admin → Media or from
// the editor. The bytes live in the storage adapter (a bucket, or a folder
// in development) under `<id>/<revision>/`, the original beside its WebP
// sizes; `revision` changes when the file is replaced, so cached copies of
// the old one are never served as the new.
export const mediaAssets = pgTable(
  "media_assets",
  {
    // 32 hex characters, as in /media/<id>/<file>.
    id: text("id").primaryKey(),
    // image, video, document, captions (WebVTT) or other.
    kind: text("kind").notNull(),
    // public (served at /media/...) or private (signed links for admins).
    visibility: text("visibility").default("public").notNull(),
    filename: text("filename").notNull(),
    // As read from the file's bytes, not its name.
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    alt: text("alt").default("").notNull(),
    // Where the subject is, as fractions across and down, or null (centre).
    focus: jsonb("focus").$type<{ x: number; y: number }>(),
    // The WebP sizes made from a raster image; empty for files served as
    // they are (SVG, animated images, video, PDF).
    renditions: jsonb("renditions")
      .$type<{ width: number; height: number; bytes: number }[]>()
      .default([])
      .notNull(),
    // A tiny blurred WebP data URL and the dominant colour, for opaque
    // images.
    placeholder: text("placeholder"),
    color: text("color"),
    // One level of folders; "" is none.
    folder: text("folder").default("").notNull(),
    revision: text("revision").notNull(),
    uploadedBy: text("uploaded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // A video's companions (PRD 89), each a library file of its own: the
    // poster image shown before it plays, its WebVTT captions, and the same
    // video in another format (a WebM beside an MP4). Kept with the video,
    // so every page and doc that plays it gets them.
    posterId: text("poster_id").references((): AnyPgColumn => mediaAssets.id, {
      onDelete: "set null",
    }),
    captionsId: text("captions_id").references(
      (): AnyPgColumn => mediaAssets.id,
      { onDelete: "set null" },
    ),
    alternateId: text("alternate_id").references(
      (): AnyPgColumn => mediaAssets.id,
      { onDelete: "set null" },
    ),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    // In the bin since (PRD 131): a bulk delete sets it instead of removing
    // the row. The file is hidden from the library and the pickers and is
    // still served at every address it had, so a use nobody found keeps
    // working; 30 days on, the purge removes it, or restores it if it's in
    // use. Null: in the library.
    deletedAt: at("deleted_at"),
  },
  (table) => [
    index("media_assets_created_idx").on(table.createdAt),
    index("media_assets_folder_idx").on(table.folder),
    // Which videos use a file, for "Used on" and for clearing a deleted
    // companion's link.
    index("media_assets_poster_idx").on(table.posterId),
    index("media_assets_captions_idx").on(table.captionsId),
    index("media_assets_alternate_idx").on(table.alternateId),
    // The bin, oldest first, for its view and the purge.
    index("media_assets_deleted_idx").on(table.deletedAt),
  ],
);

// Stored files waiting to be removed (PRD 131): a deleted file's keys are
// written here in the same transaction as its row, and each leaves once the
// store has let it go. One that's still here (the store refused, or the
// server stopped part-way) is removed by the next sweep, so a deleted file
// never stays in the bucket for good.
export const mediaRemovals = pgTable(
  "media_removals",
  {
    // `<id>/<revision>/<file>`, as the store keeps it.
    key: text("key").primaryKey(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (table) => [index("media_removals_created_idx").on(table.createdAt)],
);

// Every Replace everywhere (PRD 131): the file whose uses were given away
// and the file that took them, written in the replace's own transaction.
// History isn't rewritten, so a page or component version restored later
// passes through these, oldest first, and shows the file its uses moved to
// (A to B, then B to C, gives C). Neither id is a foreign key: the first
// file is usually deleted soon after, and the row must outlive it.
export const mediaReplacements = pgTable(
  "media_replacements",
  {
    id: text("id").primaryKey(),
    fromId: text("from_id").notNull(),
    toId: text("to_id").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [index("media_replacements_from_idx").on(table.fromId)],
);
