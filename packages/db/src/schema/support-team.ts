import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { supportConversations } from "./support.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Running support well (PRD 143, part A). Shapes are in
// packages/contracts/src/support-team.ts.

// A saved reply: a titled snippet the whole team shares, `{first_name}`
// filled in when it goes into the composer.
export const supportSavedReplies = pgTable("support_saved_replies", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// An admin's place in round robin: whether they take new conversations,
// and when it last gave them one (the least recent goes next). No row:
// away.
export const supportAvailability = pgTable("support_availability", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  available: boolean("available").notNull().default(false),
  lastAssignedAt: at("last_assigned_at"),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// "How did we do?": one per conversation, with who had it then.
export const supportRatings = pgTable(
  "support_ratings",
  {
    conversationId: text("conversation_id")
      .primaryKey()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    score: text("score").notNull(),
    comment: text("comment"),
    assigneeId: text("assignee_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  // Reports (PRD 143): the ratings given in a range.
  (t) => [index("support_ratings_created_idx").on(t.createdAt)],
);
