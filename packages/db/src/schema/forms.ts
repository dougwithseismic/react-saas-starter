import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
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
    // The designed Thank you, Error and Closed screens (PRD 87, part A),
    // formScreensSchema in @repo/contracts. Publish copies `screens` to
    // `published_screens` with the definition; a missing screen shows its
    // default, written from the definition's settings.
    screens: jsonb("screens").$type<Json>().notNull().default({}),
    publishedScreens: jsonb("published_screens").$type<Json>(),
    // The Form screen's layout (PRD 87, part B), formLayoutSchema in
    // @repo/contracts: the steps as blocks, the fields in them and any
    // block between. Publish copies it with the definition. Null until the
    // form is first opened in the builder: the form then shows its fields
    // as the definition lists them.
    layout: jsonb("layout").$type<Json>(),
    publishedLayout: jsonb("published_layout").$type<Json>(),
    // Quiz mode (PRD 99, part B1), formQuizSchema in @repo/contracts: the
    // right answers, pass mark and tries. Kept out of the definition, so
    // nothing visitors load carries the answers; Publish copies it.
    quiz: jsonb("quiz").$type<Json>(),
    publishedQuiz: jsonb("published_quiz").$type<Json>(),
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
    // One submission per send attempt (PRD 87): Try again after a lost reply
    // sends the same attempt, and two at once can't both be stored.
    uniqueIndex("form_submissions_attempt_idx")
      .on(t.formId, sql`(${t.context} ->> 'attempt')`)
      .where(sql`(${t.context} ->> 'attempt') is not null`),
  ],
);

// Each try at a quiz (PRD 99, part B1), scored on the server when it was
// sent: the score in percent, whether it passed, and each question's mark
// (quizResultSchema in @repo/contracts). Counted for the tries left.
export const formQuizAttempts = pgTable(
  "form_quiz_attempts",
  {
    id: text("id").primaryKey(),
    formId: text("form_id")
      .notNull()
      .references(() => forms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    submissionId: text("submission_id").references(() => formSubmissions.id, {
      onDelete: "set null",
    }),
    score: integer("score").notNull(),
    passed: boolean("passed").notNull(),
    result: jsonb("result").$type<Json>().notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("form_quiz_attempts_user_idx").on(t.formId, t.userId),
    index("form_quiz_attempts_submission_idx").on(t.submissionId),
  ],
);

// Destinations (PRD 74): email, Slack, an auto-reply or the newsletter, per
// form. `config` is formDestinationConfigSchema in @repo/contracts; a Slack
// address in it is never returned whole. The last send or test is kept for
// the Connect tab. Webhooks are webhook_endpoints limited to the form.
export const formDestinations = pgTable(
  "form_destinations",
  {
    id: text("id").primaryKey(),
    formId: text("form_id")
      .notNull()
      .references(() => forms.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    config: jsonb("config").$type<Json>().notNull(),
    // sent, failed or skipped.
    lastStatus: text("last_status"),
    lastError: text("last_error"),
    lastAt: at("last_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [index("form_destinations_form_idx").on(t.formId)],
);

// One submission to one destination: queued when the answer arrives (or is
// restored from Spam), sent by the worker, retried with backoff. Unique, so
// an answer goes to a destination once.
export const formDeliveries = pgTable(
  "form_deliveries",
  {
    id: text("id").primaryKey(),
    destinationId: text("destination_id")
      .notNull()
      .references(() => formDestinations.id, { onDelete: "cascade" }),
    submissionId: text("submission_id")
      .notNull()
      .references(() => formSubmissions.id, { onDelete: "cascade" }),
    // pending, sent, failed (gave up) or skipped (nothing to send).
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: at("next_attempt_at").defaultNow(),
    lastError: text("last_error"),
    sentAt: at("sent_at"),
    // The worker holding it, until the lease runs out.
    claimToken: text("claim_token"),
    leaseUntil: at("lease_until"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("form_deliveries_destination_submission_unique").on(
      t.destinationId,
      t.submissionId,
    ),
    index("form_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("form_deliveries_submission_idx").on(t.submissionId),
  ],
);

// Files visitors send with a form's file upload field (PRD 75, part B). The
// bytes live in media storage under `forms/`; only admins download them.
// An upload waits here, unclaimed, until its form is sent; one never sent,
// or left behind by a deleted submission or form, is swept.
export const formFiles = pgTable(
  "form_files",
  {
    id: text("id").primaryKey(),
    formId: text("form_id").references(() => forms.id, {
      onDelete: "set null",
    }),
    submissionId: text("submission_id").references(() => formSubmissions.id, {
      onDelete: "set null",
    }),
    fieldKey: text("field_key").notNull(),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    // The storage key: forms/<id>/<revision>/original.<ext>.
    key: text("key").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("form_files_submission_idx").on(t.submissionId),
    index("form_files_created_idx").on(t.createdAt),
  ],
);
