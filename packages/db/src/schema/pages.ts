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

// Old addresses of published pages (PRD 33). Pointing at the page rather
// than its new slug keeps a page renamed twice reachable from both old
// addresses. `from_path` is the old address, e.g. "/old-pricing".
export const pageRedirects = pgTable("page_redirects", {
  fromPath: text("from_path").primaryKey(),
  pageId: text("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  createdAt: at("created_at").defaultNow().notNull(),
});

// The site's own settings (PRD 33): one row, id "site". Empty strings mean
// "use the default" (the home page's title and description, generated share
// cards, no extra robots lines, no verification tag).
export const siteSettings = pgTable("site_settings", {
  id: text("id").primaryKey(),
  name: text("name").default("").notNull(),
  summary: text("summary").default("").notNull(),
  shareImage: text("share_image").default("").notNull(),
  robots: text("robots").default("").notNull(),
  googleVerification: text("google_verification").default("").notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
