import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { newsletterPosts } from "./newsletter.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The newsletter beyond its own language and list (PRD 100, part C2):
// translated posts and the newsletters it recommends.

// A post's words in one of the site's other languages (PRD 54): a draft by
// field key, published by a person, served at /<language>/newsletter/<slug>.
// `source` holds the original's text each field was translated from, so a
// later edit to the post shows as outdated.
export const newsletterPostTranslations = pgTable(
  "newsletter_post_translations",
  {
    postId: text("post_id")
      .notNull()
      .references(() => newsletterPosts.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    fields: jsonb("fields")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    published: jsonb("published").$type<Record<string, string> | null>(),
    source: jsonb("source")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    // Saved last by an agent's tool, until a person saves it.
    draftedByAgent: boolean("drafted_by_agent").notNull().default(false),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    publishedAt: at("published_at"),
  },
  (t) => [primaryKey({ columns: [t.postId, t.language] })],
);

// Other newsletters the creator vouches for, in their order. Clicks are
// readers who went through /api/newsletter/recommendations/<id>/go.
export const newsletterRecommendations = pgTable("newsletter_recommendations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  description: text("description").default("").notNull(),
  image: text("image").default("").notNull(),
  position: integer("position").default(0).notNull(),
  clicks: integer("clicks").default(0).notNull(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
