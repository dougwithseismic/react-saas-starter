import {
  index,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Comment threads pinned on a page in the editor (PRD 83, part A). The pin
// is anchored to a Craft node (x and y as fractions of its box) at the
// breakpoint it was made at; page_x and page_y are its place in the page
// frame at that width, for when the node is gone.
export const pageCommentThreads = pgTable(
  "page_comment_threads",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    nodeId: text("node_id"),
    x: real("x").notNull(),
    y: real("y").notNull(),
    pageX: real("page_x").notNull(),
    pageY: real("page_y").notNull(),
    breakpoint: text("breakpoint").notNull(),
    resolvedAt: at("resolved_at"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    // The newest comment, or when it was resolved or reopened.
    lastActivityAt: at("last_activity_at").defaultNow().notNull(),
  },
  (t) => [index("page_comment_threads_page_idx").on(t.pageId)],
);

// A thread's comments, the first one included. Plain text with mentions
// stored as `<@userId>`.
export const pageComments = pgTable(
  "page_comments",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => pageCommentThreads.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    editedAt: at("edited_at"),
  },
  (t) => [index("page_comments_thread_idx").on(t.threadId, t.createdAt)],
);

// When each person last opened a thread; newer comments by others are unread.
export const pageCommentReads = pgTable(
  "page_comment_reads",
  {
    threadId: text("thread_id")
      .notNull()
      .references(() => pageCommentThreads.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: at("read_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.userId] })],
);

// Who has a page open in the editor, one row per tab, from its heartbeat.
// A row older than a minute is stale; old rows are swept on each beat.
export const pagePresence = pgTable(
  "page_presence",
  {
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tab: text("tab").notNull(),
    seenAt: at("seen_at").notNull(),
    // The last beat that said the tab was editing.
    editingAt: at("editing_at"),
  },
  (t) => [
    primaryKey({ columns: [t.pageId, t.userId, t.tab] }),
    index("page_presence_seen_idx").on(t.seenAt),
  ],
);
