import {
  boolean,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { supportConversations } from "./support.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Your agent answers support (PRD 142). Shapes are in
// packages/contracts/src/support-agent.ts. The server calls no model: the
// owner's agent answers through the support tools.

// One row: the agent's mode (off, approval or on) and the name customers
// see beside its replies.
export const supportAgentSettings = pgTable("support_agent_settings", {
  id: text("id").primaryKey().default("default"),
  mode: text("mode").notNull().default("off"),
  name: text("name").notNull().default("Assistant"),
  updatedAt: at("updated_at").defaultNow().notNull(),
  updatedBy: text("updated_by"),
});

// A reply the agent drafted, waiting above the composer for an admin's
// Send, Edit or Discard. One per conversation: a new draft replaces it.
// `authorId` is whose token the agent used.
export const supportDrafts = pgTable(
  "support_drafts",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    resolve: boolean("resolve").notNull().default(false),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("support_drafts_conversation_idx").on(t.conversationId)],
);
