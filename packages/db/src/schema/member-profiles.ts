import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { mediaAssets } from "./media.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Member profiles (PRD 101, part A2). Shapes are in
// packages/contracts/src/member-profiles.ts; the server parses them on the
// way in.

// A member's profile, made when they first save it. Until then they show
// by their account's name, as before.
export const memberProfiles = pgTable("member_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  // Lowercase, unique: /members/<handle>.
  handle: text("handle").notNull().unique(),
  // Empty: the account's name.
  displayName: text("display_name").notNull().default(""),
  bio: text("bio").notNull().default(""),
  location: text("location").notNull().default(""),
  // [{ label, url }], https only.
  links: jsonb("links").notNull().default([]),
  // A private image in the media library, cropped square.
  avatarId: text("avatar_id").references(() => mediaAssets.id, {
    onDelete: "set null",
  }),
  // members, public or hidden.
  visibility: text("visibility").notNull().default("members"),
  // When the member last changed their handle: once a month. Null until
  // they first change the one they started with.
  handleChangedAt: at("handle_changed_at"),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A handle a member had before: its address redirects to their current
// one, and nobody else can take it while it does.
export const memberHandleRedirects = pgTable(
  "member_handle_redirects",
  {
    handle: text("handle").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (table) => [index("member_handle_redirects_user_idx").on(table.userId)],
);
