import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Pages built in the admin page editor. `content` is the draft admins edit;
// `published` is the copy visitors see, set only by publishing.
export const pages = pgTable("pages", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").default("").notNull(),
  // Craft.js serialized nodes, validated by pageContentSchema.
  content: jsonb("content").$type<Record<string, unknown>>().notNull(),
  published: jsonb("published").$type<{
    title: string;
    description: string;
    content: Record<string, unknown>;
  }>(),
  publishedAt: at("published_at"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  // Moves on draft edits only, so publishing does not look like a change.
  updatedAt: at("updated_at").defaultNow().notNull(),
});
