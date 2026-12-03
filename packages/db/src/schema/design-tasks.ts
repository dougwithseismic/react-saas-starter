import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { reviewBoards } from "./review-boards.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

/** An image kept with a task, in media storage under design/ (never public). */
type TaskImage = { key: string; label: string; width: number; height: number };

// Explore's design tasks (PRD 109): what an admin asked their agent for on
// a component's view, and what the agent made. `target` is the component
// view's id (`component:<id>`, `ui:Button`…), kept as text so a task
// outlives a deleted component; null asks for a new one. The shapes are
// designTaskSchema's in @repo/contracts.
export const designTasks = pgTable(
  "design_tasks",
  {
    id: text("id").primaryKey(),
    target: text("target"),
    targetName: text("target_name").notNull(),
    preset: text("preset").notNull(),
    count: integer("count").notNull(),
    text: text("text").notNull().default(""),
    // The widths, state and theme in view when it was asked.
    view: jsonb("view").$type<Record<string, unknown>>().notNull(),
    // open, in_progress, needs_input, done or cancelled.
    status: text("status").notNull().default("open"),
    note: text("note"),
    image: jsonb("image").$type<TaskImage>(),
    screenshots: jsonb("screenshots")
      .$type<TaskImage[]>()
      .notNull()
      .default([]),
    // The draft variants the agent saved (a reusable component's ids), and
    // the files it attached (a code component's paths).
    variants: jsonb("variants").$type<string[]>().notNull().default([]),
    files: jsonb("files")
      .$type<{ path: string; name: string; note: string }[]>()
      .notNull()
      .default([]),
    // Part B: variant files an admin discarded, which the agent deletes when
    // it next picks the task up, and an Apply task's variant file.
    discarded: jsonb("discarded").$type<string[]>().notNull().default([]),
    applyFrom: text("apply_from"),
    // PRD 112, part B: an Open a pull request task's review board (none for
    // one made from the code changes alone), and the pull request's address
    // as the agent reported it.
    boardId: text("board_id").references(() => reviewBoards.id, {
      onDelete: "set null",
    }),
    prUrl: text("pr_url"),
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
    index("design_tasks_status_idx").on(t.status, t.createdAt),
    index("design_tasks_target_idx").on(t.target, t.createdAt),
    index("design_tasks_board_idx").on(t.boardId, t.createdAt),
  ],
);
