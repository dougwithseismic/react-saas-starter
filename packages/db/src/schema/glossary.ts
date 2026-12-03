import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { answers, authors, topics } from "./answers.js";
import { user } from "./auth.js";

/** A term's words, as a translation carries them (part B). */
type GlossaryWords = {
  name: string;
  aliases: string[];
  shortDefinition: string;
  body: string;
};

const at = (name: string) => timestamp(name, { withTimezone: true });

// The glossary (PRD 96): one term per page, filed under Answers' topics and
// written by its authors. Visitors only ever see published terms, and every
// mention of one across the site links to it.

export const glossaryTerms = pgTable(
  "glossary_terms",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    // Abbreviations and synonyms ("MRR"), up to 10. Each is unique across
    // the glossary with the names, ignoring case (glossary_names).
    aliases: jsonb("aliases").$type<string[]>().default([]).notNull(),
    // One or two sentences: what search results, assistants and the hover
    // card quote.
    shortDefinition: text("short_definition").default("").notNull(),
    // Markdown.
    body: text("body").default("").notNull(),
    authorId: text("author_id").references(() => authors.id, {
      onDelete: "set null",
    }),
    // draft or published.
    status: text("status").default("draft").notNull(),
    // Off for terms that are also everyday words: only Term links show them.
    autoLink: boolean("auto_link").default(true).notNull(),
    // { label, href, text }; null uses the site default (pricing).
    nextStep: jsonb("next_step").$type<{
      label: string;
      href: string;
      text: string;
    }>(),
    sources: jsonb("sources")
      .$type<{ title: string; url: string }[]>()
      .default([])
      .notNull(),
    // Terms its own explanation doesn't link ("Don't link this term here").
    linkSkips: jsonb("link_skips").$type<string[]>().default([]).notNull(),
    // Set on first publish and kept.
    publishedAt: at("published_at"),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // When an agent last wrote this draft; cleared once a person edits or
    // publishes it.
    agentDraftedAt: at("agent_drafted_at"),
    // An agent's revision of a published term, waiting for a person.
    agentRevision: jsonb("agent_revision").$type<{
      name: string;
      aliases: string[];
      shortDefinition: string;
      body: string;
      topicIds: string[];
      sources: { title: string; url: string }[];
      note: string;
      baseUpdatedAt: string;
      draftedAt: string;
    }>(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("glossary_terms_status_idx").on(t.status)],
);

// Every name and alias, lowercased: the primary key keeps each one to a
// single term, so a mention always links to exactly one place.
export const glossaryNames = pgTable(
  "glossary_names",
  {
    key: text("key").primaryKey(),
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
  },
  (t) => [index("glossary_names_term_idx").on(t.termId)],
);

export const glossaryTermTopics = pgTable(
  "glossary_term_topics",
  {
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    position: integer("position").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.termId, t.topicId] }),
    index("glossary_term_topics_topic_idx").on(t.topicId),
  ],
);

// Related terms the writer picked, in their order.
export const glossaryRelatedTerms = pgTable(
  "glossary_related_terms",
  {
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    relatedId: text("related_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    position: integer("position").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.termId, t.relatedId] }),
    // "Related from": the terms that list this one.
    index("glossary_related_terms_related_idx").on(t.relatedId),
  ],
);

// Answers the writer picked for a term, in their order.
export const glossaryRelatedAnswers = pgTable(
  "glossary_related_answers",
  {
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    position: integer("position").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.termId, t.answerId] }),
    // The terms an answer is related to, and its deletion's cascade.
    index("glossary_related_answers_answer_idx").on(t.answerId),
  ],
);

// A published term's old address after its slug changed (PRD 41), answering
// 301 to wherever the term lives now.
export const glossaryRedirects = pgTable(
  "glossary_redirects",
  {
    fromPath: text("from_path").primaryKey(),
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("glossary_redirects_term_idx").on(t.termId)],
);

// A term's words in one of the site's other languages (PRD 96, part B,
// following PRD 60's answers): a draft beside the original, with the words
// visitors see once a person publishes it, at /<language>/glossary/<slug>.
export const glossaryTermTranslations = pgTable(
  "glossary_term_translations",
  {
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
    // A code from `siteLanguages`, like "fr" or "pt-br".
    language: text("language").notNull(),
    name: text("name").notNull(),
    aliases: jsonb("aliases").$type<string[]>().default([]).notNull(),
    shortDefinition: text("short_definition").default("").notNull(),
    body: text("body").default("").notNull(),
    published: jsonb("published").$type<GlossaryWords>(),
    publishedAt: at("published_at"),
    // The original's words when it was translated, for "Original changed".
    source: jsonb("source").$type<GlossaryWords>().notNull(),
    // When an agent last wrote the draft; cleared once a person edits it.
    agentDraftedAt: at("agent_drafted_at"),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.termId, t.language] }),
    index("glossary_term_translations_language_idx").on(t.language),
  ],
);

// Every translated name and alias, lowercased, per language: as with
// glossary_names, a mention in that language links to exactly one term.
// A translation claims its draft's names and its published ones.
export const glossaryTranslationNames = pgTable(
  "glossary_translation_names",
  {
    language: text("language").notNull(),
    key: text("key").notNull(),
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.language, t.key] }),
    index("glossary_translation_names_term_idx").on(t.termId, t.language),
  ],
);
