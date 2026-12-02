import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The answers library (PRD 34): one buyer question per page, written by a
// named author and grouped by topic. Visitors only ever see published rows.

export const authors = pgTable("authors", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").default("").notNull(),
  bio: text("bio").default("").notNull(),
  // "markdown" once the bio is formatted (PRD 97 part B); null, plain text.
  bioFormat: text("bio_format"),
  photoUrl: text("photo_url").default("").notNull(),
  // [{ label, href }], validated by authorLinkSchema.
  links: jsonb("links")
    .$type<{ label: string; href: string }[]>()
    .default([])
    .notNull(),
  // The account the author writes from, when they have one.
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

export const topics = pgTable("topics", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  // "markdown" once the description is formatted (PRD 97 part B); null,
  // plain text.
  descriptionFormat: text("description_format"),
  createdAt: at("created_at").defaultNow().notNull(),
});

export const answers = pgTable(
  "answers",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    question: text("question").notNull(),
    // The snippet: what search results and assistants quote.
    shortAnswer: text("short_answer").default("").notNull(),
    // Markdown.
    body: text("body").default("").notNull(),
    authorId: text("author_id").references(() => authors.id, {
      onDelete: "set null",
    }),
    // draft or published.
    status: text("status").default("draft").notNull(),
    // { label, href, text }; null uses the site default (pricing).
    nextStep: jsonb("next_step").$type<{
      label: string;
      href: string;
      text: string;
    }>(),
    // Set on first publish and kept, so the date doesn't move on re-publish.
    publishedAt: at("published_at"),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // What the answer was researched from: [{ title, url }]. Agents' drafts
    // may link only to these and to the site's own pages (PRD 59).
    sources: jsonb("sources")
      .$type<{ title: string; url: string }[]>()
      .default([])
      .notNull(),
    // When an agent last wrote this draft (PRD 59). Cleared once a person
    // edits or publishes it, so "Drafted by an agent" shows until then.
    agentDraftedAt: at("agent_drafted_at"),
    // An agent's revision of a published answer, waiting for a person to
    // publish or discard it; the live answer stays as it is meanwhile.
    agentRevision: jsonb("agent_revision").$type<{
      question: string;
      shortAnswer: string;
      body: string;
      topicIds: string[];
      sources: { title: string; url: string }[];
      note: string;
      // The answer's updatedAt the agent read.
      baseUpdatedAt: string;
      draftedAt: string;
    }>(),
    // Glossary term links in the explanation (PRD 96): off for this answer,
    // and the terms it doesn't link ("Don't link this term here").
    // Who can read its full text (PRD 94, part B): null is everyone. The
    // question and short answer always show. Not a draft: it applies at once.
    access: jsonb("access").$type<{
      rule: Record<string, unknown>;
      paywall: string | null;
      meter?: boolean;
      opensAt?: string | null;
    }>(),
    termLinks: boolean("term_links").default(true).notNull(),
    termLinkSkips: jsonb("term_link_skips")
      .$type<string[]>()
      .default([])
      .notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("answers_status_published_idx").on(t.status, t.publishedAt)],
);

export const answerTopics = pgTable(
  "answer_topics",
  {
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    // The order the writer picked; the first topic is the answer's main one.
    position: integer("position").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.answerId, t.topicId] }),
    index("answer_topics_topic_idx").on(t.topicId),
  ],
);

// An answer, topic or author's old address after its slug changed (PRD 41),
// answering 301 to wherever the row lives now. Exactly one target is set.
export const answerRedirects = pgTable(
  "answer_redirects",
  {
    fromPath: text("from_path").primaryKey(),
    answerId: text("answer_id").references(() => answers.id, {
      onDelete: "cascade",
    }),
    topicId: text("topic_id").references(() => topics.id, {
      onDelete: "cascade",
    }),
    authorId: text("author_id").references(() => authors.id, {
      onDelete: "cascade",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    check(
      "answer_redirects_one_target",
      sql`num_nonnulls(${t.answerId}, ${t.topicId}, ${t.authorId}) = 1`,
    ),
  ],
);

/** The words of an answer that a translation carries (PRD 60). */
export type AnswerWords = {
  question: string;
  shortAnswer: string;
  body: string;
};

// An answer in one of the site's other languages (PRD 60), beside the
// original: its own draft words and the copy visitors see once it's
// published, at `/<language>/answers/<slug>`. `source` holds the original's
// words it was translated from, so the admin can say when the original has
// changed since. Topics, author, sources and the next step are the
// original's.
export const answerTranslations = pgTable(
  "answer_translations",
  {
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    // A code from `siteLanguages`, like "fr" or "pt-br".
    language: text("language").notNull(),
    question: text("question").notNull(),
    shortAnswer: text("short_answer").default("").notNull(),
    body: text("body").default("").notNull(),
    published: jsonb("published").$type<AnswerWords>(),
    publishedAt: at("published_at"),
    source: jsonb("source").$type<AnswerWords>().notNull(),
    // When an agent last wrote the draft; cleared once a person edits it.
    agentDraftedAt: at("agent_drafted_at"),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.answerId, t.language] })],
);
