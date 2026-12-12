import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Public roadmap & MRR-weighted feature voting board (PRD 167).
export const roadmapItems = pgTable(
  "roadmap_items",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description").default("").notNull(),
    // "under_review" | "planned" | "in_progress" | "shipped" | "declined"
    status: text("status").default("under_review").notNull(),
    // "feature" | "improvement" | "integration" | "bug"
    category: text("category").default("feature").notNull(),
    authorUserId: text("author_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    voteCount: integer("vote_count").default(0).notNull(),
    isPinned: boolean("is_pinned").default(false).notNull(),
    isPublic: boolean("is_public").default(true).notNull(),
    shippedAt: at("shipped_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("roadmap_items_status_idx").on(t.status),
    index("roadmap_items_rank_idx").on(t.isPinned, t.voteCount, t.createdAt),
  ],
);

// One vote per user per roadmap item; stores verified active organizationId
// for automatic MRR-weighted prioritisation in Admin → Roadmap.
export const roadmapVotes = pgTable(
  "roadmap_votes",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => roadmapItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("roadmap_votes_item_user_uidx").on(t.itemId, t.userId),
    index("roadmap_votes_org_idx").on(t.organizationId),
  ],
);

// Discussion comments on a roadmap item; admins post official responses.
export const roadmapComments = pgTable(
  "roadmap_comments",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => roadmapItems.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    isOfficial: boolean("is_official").default(false).notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("roadmap_comments_item_idx").on(t.itemId, t.createdAt)],
);
