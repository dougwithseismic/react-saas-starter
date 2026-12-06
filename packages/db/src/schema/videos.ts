import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

// Video analytics (PRD 132). One row per video the site's player has
// measured, keyed `youtube:<id>`, `vimeo:<id>` or `media:<id>`: its title
// and length as last seen, so Admin → Analytics → Videos can name it.
export const videos = pgTable("videos", {
  key: text("key").primaryKey(),
  title: text("title"),
  duration: doublePrecision("duration"),
  // The page it last played on.
  path: text("path"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// One play of a video on a page, rewritten as it goes: how deep the viewer
// got, how long they watched, how many times they played each hundredth of
// it, and where they seeked. By the first-party visitor cookie only, never an
// account: what a person watched isn't kept against their name.
export const videoViews = pgTable(
  "video_views",
  {
    // Made by the browser; a write from another visitor never touches it.
    id: text("id").primaryKey(),
    videoKey: text("video_key")
      .notNull()
      .references(() => videos.key, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    // The page, ids replaced, no query or hash.
    path: text("path").notNull(),
    // desktop, tablet or phone.
    device: text("device").notNull(),
    duration: doublePrecision("duration").notNull(),
    // Seconds played, rewatches included.
    watched: doublePrecision("watched").default(0).notNull(),
    // The deepest point reached by playing, 0 to 100.
    deepest: doublePrecision("deepest").default(0).notNull(),
    // The share of hundredths played at least once, 0 to 1.
    coverage: doublePrecision("coverage").default(0).notNull(),
    // Plays of each hundredth (100 of them).
    buckets: integer("buckets").array().notNull(),
    // [{ from, to }] in seconds, the first 40.
    seeks: jsonb("seeks")
      .$type<{ from: number; to: number }[]>()
      .default([])
      .notNull(),
    // Forward seeks, all of them.
    skips: integer("skips").default(0).notNull(),
    completed: boolean("completed").default(false).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("video_views_video_idx").on(t.videoKey, t.startedAt),
    index("video_views_time_idx").on(t.startedAt),
  ],
);

// A note pinned to a point on a video's timeline (PRD 132): "Pricing
// slide", "CTA shows". Admins see them all over the retention curve; a
// public one is a tick on visitors' timelines too.
export const videoMarkers = pgTable(
  "video_markers",
  {
    id: text("id").primaryKey(),
    videoKey: text("video_key")
      .notNull()
      .references(() => videos.key, { onDelete: "cascade" }),
    at: doublePrecision("at").notNull(),
    label: text("label").notNull(),
    public: boolean("public").default(false).notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("video_markers_video_idx").on(t.videoKey, t.at)],
);
