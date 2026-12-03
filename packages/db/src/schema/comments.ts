import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { courseLessons } from "./courses.js";
import { newsletterPosts } from "./newsletter.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Comments on course lessons and newsletter posts (PRD 101, part B). Shapes
// are in packages/contracts/src/comments.ts. A member's mute or ban is the
// community's (community_mutes with no space, community_bans): one place
// says who can't write.

// A comment on one lesson or one post, or a reply to one (one level deep).
// Deleting the lesson, the post or the author's account deletes it.
export const comments = pgTable(
  "comments",
  {
    id: text("id").primaryKey(),
    lessonId: text("lesson_id").references(() => courseLessons.id, {
      onDelete: "cascade",
    }),
    postId: text("post_id").references(() => newsletterPosts.id, {
      onDelete: "cascade",
    }),
    // The comment this replies to: always a top-level one.
    parentId: text("parent_id").references((): AnyPgColumn => comments.id, {
      onDelete: "cascade",
    }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Markdown in the comment dialect: no headings or images.
    body: text("body").notNull(),
    // Waiting for approval, and why: first (their first comment), words (a
    // blocked word) or link (a link from a new account).
    heldAt: at("held_at"),
    heldWhy: text("held_why"),
    // When others could first read it: at once, or when it was approved.
    publishedAt: at("published_at"),
    hiddenAt: at("hidden_at"),
    hiddenBy: text("hidden_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // Its author or an admin deleted it; replies to it stay.
    deletedAt: at("deleted_at"),
    deletedBy: text("deleted_by").references(() => user.id, {
      onDelete: "set null",
    }),
    pinnedAt: at("pinned_at"),
    editedAt: at("edited_at"),
    // Its reply and author emails were looked at.
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    check(
      "comments_one_target",
      sql`(${t.lessonId} is null) <> (${t.postId} is null)`,
    ),
    index("comments_lesson_idx")
      .on(t.lessonId, t.createdAt)
      .where(sql`${t.lessonId} is not null`),
    index("comments_post_idx")
      .on(t.postId, t.createdAt)
      .where(sql`${t.postId} is not null`),
    index("comments_parent_idx")
      .on(t.parentId)
      .where(sql`${t.parentId} is not null`),
    index("comments_author_idx").on(t.authorId, t.createdAt),
    index("comments_held_idx")
      .on(t.heldAt)
      .where(sql`${t.heldAt} is not null and ${t.deletedAt} is null`),
    index("comments_unmailed_idx")
      .on(t.publishedAt)
      .where(sql`${t.emailedAt} is null and ${t.publishedAt} is not null`),
  ],
);

// One "helpful" heart per member per comment.
export const commentReactions = pgTable(
  "comment_reactions",
  {
    commentId: text("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId] })],
);

// A member's report of a comment, for Admin → Comments' queue. The queue
// never shows who reported.
export const commentReports = pgTable(
  "comment_reports",
  {
    id: text("id").primaryKey(),
    commentId: text("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    reporterId: text("reporter_id").references(() => user.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
    note: text("note").notNull().default(""),
    // open, resolved (acted on) or dismissed.
    status: text("status").notNull().default("open"),
    // What was done: hidden, deleted or dismissed.
    outcome: text("outcome"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedAt: at("resolved_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("comment_reports_open_idx")
      .on(t.commentId, t.reporterId)
      .where(sql`${t.status} = 'open'`),
    index("comment_reports_status_idx").on(t.status, t.createdAt),
  ],
);

// The site's comment settings: one row, absent until an admin saves them.
export const commentSettings = pgTable("comment_settings", {
  id: text("id").primaryKey(),
  // Comments anywhere at all; each course and post has its own switch too.
  enabled: boolean("enabled").notNull().default(true),
  // Who comments on posts: members (signed in) or paid (a paid plan).
  posts: text("posts").notNull().default("members"),
  holdFirst: boolean("hold_first").notNull().default(true),
  blockedWords: jsonb("blocked_words").$type<string[]>().notNull().default([]),
  // A link from an account younger than this many days waits; 0: never.
  linkHoldDays: integer("link_hold_days").notNull().default(7),
  // At most rate_count comments in rate_minutes per member.
  rateCount: integer("rate_count").notNull().default(5),
  rateMinutes: integer("rate_minutes").notNull().default(10),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
