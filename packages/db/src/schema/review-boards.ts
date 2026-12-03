import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

/**
 * A content change on a board, as the version showed it. `fingerprint` is
 * a hash of the draft that would go live, so a later edit shows.
 */
type BoardChange = {
  ref: string;
  kind: string;
  id: string;
  label: string;
  detail: string;
  live: boolean;
  fingerprint: string;
};

/**
 * A screenshot of a change's side at one width, in media storage under
 * design/ (never public), taken of the draft `fingerprint` names.
 */
type BoardShot = {
  ref: string;
  fingerprint: string;
  side: string;
  width: number;
  key: string;
  imageWidth: number;
  imageHeight: number;
};

/** What a publish from Ship did. */
type BoardPublished = {
  done: string[];
  failed: { ref: string; label: string; message: string }[];
};

// Ship's review boards (PRD 112): a version of some content changes with
// their before-and-after screenshots, a brief, the code changes (design
// task ids) and the notes resolved since the last ship (comment thread
// ids). `version` moves on with every change to the board; reviewers'
// decisions name the version they saw. A publish without a review is kept
// as a board too (`review` false), so the last ship is the newest
// `published_at`. The shapes are reviewBoardSchema's in @repo/contracts.
export const reviewBoards = pgTable(
  "review_boards",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    brief: text("brief").notNull().default(""),
    review: boolean("review").notNull().default(true),
    version: integer("version").notNull().default(1),
    changes: jsonb("changes").$type<BoardChange[]>().notNull(),
    shots: jsonb("shots").$type<BoardShot[]>().notNull().default([]),
    code: jsonb("code").$type<string[]>().notNull().default([]),
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    published: jsonb("published").$type<BoardPublished>(),
    publishedAt: at("published_at"),
    publishedBy: text("published_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("review_boards_created_idx").on(t.createdAt),
    index("review_boards_published_idx").on(t.publishedAt),
  ],
);

// A reviewer's Approve or Request changes on one version of a board. Only
// decisions on the board's current version count (reviewBoardState).
export const reviewBoardDecisions = pgTable(
  "review_board_decisions",
  {
    id: text("id").primaryKey(),
    boardId: text("board_id")
      .notNull()
      .references(() => reviewBoards.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    // approved or changes_requested.
    decision: text("decision").notNull(),
    comment: text("comment").notNull().default(""),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("review_board_decisions_board_idx").on(t.boardId, t.createdAt)],
);
