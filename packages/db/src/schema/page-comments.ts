import {
  index,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { designTasks } from "./design-tasks.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

/** Where a note on a component was pinned (PRD 111), beside x, y and page_x/y. */
type AnnotationPin = {
  state: string | null;
  width: number;
  theme: "light" | "dark";
  element: { name: string; path: string };
  // An app route's screen (`page`) and the Map: PRD 111, part B.
  view: "workshop" | "compare" | "page" | "map";
  /** The component's name when it was pinned. */
  name: string;
};

// Comment threads pinned on a page in the editor (PRD 83, part A). The pin
// is anchored to a Craft node (x and y as fractions of its box) at the
// breakpoint it was made at; page_x and page_y are its place in the page
// frame at that width, for when the node is gone.
//
// A note on a component (PRD 111) is a thread with no page: `component` is
// the workshop's id for it (`ui:Button`, `component:<id>`…), `variant` one
// of a reusable component's variants, and `pin` the state, width and theme
// it was pinned at with the element it snapped to; x and y are fractions
// of that element's box, page_x and page_y its place in its state's frame.
// A note sent to the admin's agent links its design task (PRD 109), and
// `fixed_at` is when an agent said it's fixed, for a person to review.
export const pageCommentThreads = pgTable(
  "page_comment_threads",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id").references(() => pages.id, {
      onDelete: "cascade",
    }),
    component: text("component"),
    // A thread on an email in the editor (PRD 146, part C): its key.
    email: text("email"),
    variant: text("variant"),
    pin: jsonb("pin").$type<AnnotationPin>(),
    designTaskId: text("design_task_id").references(() => designTasks.id, {
      onDelete: "set null",
    }),
    fixedAt: at("fixed_at"),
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
    // A resolved note cleared from the Notes panel (PRD 111, part B): kept,
    // never deleted, and left out of the panel's lists and counts.
    archivedAt: at("archived_at"),
    archivedBy: text("archived_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    // The newest comment, or when it was resolved or reopened.
    lastActivityAt: at("last_activity_at").defaultNow().notNull(),
  },
  (t) => [
    index("page_comment_threads_page_idx").on(t.pageId),
    index("page_comment_threads_email_idx").on(t.email),
    index("page_comment_threads_component_idx").on(
      t.component,
      t.lastActivityAt,
    ),
  ],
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
