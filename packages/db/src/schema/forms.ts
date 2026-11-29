import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });
// Shapes are formDefinitionSchema and submissionContextSchema in
// @repo/contracts; the server parses them on the way in and out.
type Json = Record<string, unknown>;

// Forms (PRD 73). The builder edits `draft`; Publish copies it to
// `published`, which is what visitors see and what the server validates
// against. A live form keeps taking answers while its draft changes.
export const forms = pgTable(
  "forms",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    // draft (never published), live or closed.
    status: text("status").notNull().default("draft"),
    draft: jsonb("draft").$type<Json>().notNull(),
    published: jsonb("published").$type<Json>(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    publishedAt: at("published_at"),
  },
  (t) => [index("forms_updated_idx").on(t.updatedAt)],
);

// One row per answer set a visitor sent. Spam is kept (status spam) so a
// false positive can be restored; it never fires events or integrations.
export const formSubmissions = pgTable(
  "form_submissions",
  {
    id: text("id").primaryKey(),
    formId: text("form_id")
      .notNull()
      .references(() => forms.id, { onDelete: "cascade" }),
    // visitor, or admin for answers typed in by hand. Only visitors' answers
    // count towards results and the daily cap.
    source: text("source").notNull().default("visitor"),
    // new, read, archived or spam.
    status: text("status").notNull().default("new"),
    starred: boolean("starred").notNull().default(false),
    // Answers keyed by field key, checked against the published form.
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull(),
    context: jsonb("context").$type<Json>().notNull(),
    // The first email answer, lowercased, for search and follow-up.
    email: text("email"),
    // Lowercased answers as one string, for the inbox search.
    searchText: text("search_text").notNull().default(""),
    visitorId: text("visitor_id"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("form_submissions_form_idx").on(t.formId, t.createdAt),
    index("form_submissions_status_idx").on(t.formId, t.status),
    index("form_submissions_email_idx").on(t.email),
  ],
);
