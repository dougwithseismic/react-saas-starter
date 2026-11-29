import {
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
    // image, video, document or other.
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
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("media_assets_created_idx").on(table.createdAt),
    index("media_assets_folder_idx").on(table.folder),
  ],
);
