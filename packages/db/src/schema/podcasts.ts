import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Podcasts (PRD 122, part A). Episodes are newsletter posts with
// `newsletter_posts.episode`; this holds the show both feeds describe and
// each member's private feed.

// The show: one row, id "podcast". `show` is the podcast settings
// (title, description, artwork, Apple's category and the rest).
export const newsletterPodcast = pgTable("newsletter_podcast", {
  id: text("id").primaryKey(),
  show: jsonb("show").default({}).notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A member's private feed: the address's nonce, signed with the server's
// secret. Resetting it writes a new nonce, so the old address stops.
export const newsletterPodcastFeeds = pgTable("newsletter_podcast_feeds", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
