import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

/**
 * An admin's edits to an account email (PRD 116, part B), one row per save.
 * A kind's latest row is what sends; one whose content and design are null
 * is a Reset, so the kind is back on its template in code. Older rows are
 * its history. A design (PRD 146, part C) is published here from its draft.
 */
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    version: integer("version").notNull(),
    subject: text("subject"),
    preview: text("preview"),
    // The editor's TipTap document; null for a Reset.
    content: jsonb("content").$type<Record<string, unknown>>(),
    // The design built on the canvas (PRD 146, part C): what sends when set.
    design: jsonb("design").$type<Record<string, unknown>>(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("email_templates_kind_version_idx").on(t.kind, t.version),
  ],
);

/**
 * The email brand (PRD 145, part A): one row, the design every email is
 * drawn in. No row means the design follows the site's styles.
 */
export const emailBrand = pgTable("email_brand", {
  id: text("id").primaryKey(),
  design: jsonb("design").$type<Record<string, unknown>>().notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Templates an admin saved from a newsletter post or an automation email
 * (PRD 145, part B): its subject, preview line and words (or design, PRD
 * 146), for either to start from. The starting templates are in code (`emailStarters`).
 */
export const emailSavedTemplates = pgTable("email_saved_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  subject: text("subject").notNull().default(""),
  preheader: text("preheader").notNull().default(""),
  body: text("body").notNull(),
  // Built in Design (PRD 146): the blocks a campaign or an automation
  // email starting from it copies. Null: it's written.
  design: jsonb("design").$type<Record<string, unknown> | null>(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * An account email's draft on the canvas (PRD 146, part C), one per kind:
 * what the editor saves as it goes. It sends nothing until it's published
 * as a new `email_templates` version; discarding it deletes the row.
 */
export const emailAccountDrafts = pgTable("email_account_drafts", {
  kind: text("kind").primaryKey(),
  design: jsonb("design").$type<Record<string, unknown>>().notNull(),
  subject: text("subject").notNull(),
  preheader: text("preheader").notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Every email's history (PRD 146, part C), by its key (`post:<id>`,
 * `template:<id>`, `automation:<flow>:<step>`, `account:<kind>`): a copy of
 * its design, subject and preview line, and what changed from the one
 * before. One person's saves within a few minutes are one version, kept up
 * to date until it's sealed (by a publish, a send, a restore, someone
 * else's save, or time); the oldest go past the limit.
 */
export const emailVersions = pgTable(
  "email_versions",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    number: integer("number").notNull(),
    event: text("event", {
      enum: ["saved", "published", "sent", "restored"],
    }).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
    sealed: boolean("sealed").default(false).notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("email_versions_email_number_idx").on(t.email, t.number),
    index("email_versions_created_idx").on(t.createdAt),
  ],
);
