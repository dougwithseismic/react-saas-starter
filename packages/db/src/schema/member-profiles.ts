import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { mediaAssets } from "./media.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Member profiles (PRD 101, part A2). Shapes are in
// packages/contracts/src/member-profiles.ts; the server parses them on the
// way in.

// A member's profile, made when they first save it. Until then they show
// by their account's name, as before.
export const memberProfiles = pgTable(
  "member_profiles",
  {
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
  },
  // Whose photo a library file is: for "Used on", and for clearing the link
  // when the file is deleted without reading every profile.
  (table) => [index("member_profiles_avatar_idx").on(table.avatarId)],
);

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

// PRD 124, part A: a field the owner adds to every profile (text, one of a
// list, or a link), set in Admin → Community. A private one shows only to
// admins and the member.
export const memberProfileFields = pgTable("member_profile_fields", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  // text, choice or link.
  kind: text("kind").notNull(),
  // A choice's answers, in order.
  options: jsonb("options").notNull().default([]),
  private: boolean("private").notNull().default(false),
  position: integer("position").notNull().default(0),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A member's answer to a profile field. No row: they haven't filled it in.
export const memberProfileValues = pgTable(
  "member_profile_values",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fieldId: text("field_id")
      .notNull()
      .references(() => memberProfileFields.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.fieldId] }),
    // The directory's filter: everyone with this answer.
    index("member_profile_values_field_idx").on(table.fieldId, table.value),
  ],
);
