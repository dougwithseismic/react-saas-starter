import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { courses } from "./courses.js";
import { storeProducts } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Verified reviews (PRD 129). Shapes are in
// packages/contracts/src/reviews.ts.

// A review of one product, one course or the community (`kind`; the
// community has no id). One per person per thing, held by the unique
// indexes below. Its words are plain text. `verified_by` is what made the
// reviewer eligible when they wrote it; whether it still counts is read
// from the store, the courses and the community each time (a refunded
// order's review stays here and shows nowhere). Deleting the reviewer's
// account, the product or the course deletes it.
export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    // product, course or community.
    kind: text("kind").notNull(),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "cascade",
    }),
    courseId: text("course_id").references(() => courses.id, {
      onDelete: "cascade",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    body: text("body").notNull(),
    // purchase, completion or membership.
    verifiedBy: text("verified_by").notNull(),
    // For the community: whole days since their first visit when they
    // wrote it ("Member for 3 months").
    memberDays: integer("member_days"),
    // A moderator hid it, with the reason its reviewer reads. Never edited.
    hiddenAt: at("hidden_at"),
    hiddenBy: text("hidden_by").references(() => user.id, {
      onDelete: "set null",
    }),
    hiddenReason: text("hidden_reason").notNull().default(""),
    // When its reviewer was emailed that it was hidden; cleared when it's
    // shown again, so hiding it again tells them again.
    hiddenToldAt: at("hidden_told_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    check("reviews_rating", sql`${t.rating} between 1 and 5`),
    check(
      "reviews_one_target",
      sql`(${t.kind} = 'product' and ${t.productId} is not null and ${t.courseId} is null)
        or (${t.kind} = 'course' and ${t.courseId} is not null and ${t.productId} is null)
        or (${t.kind} = 'community' and ${t.productId} is null and ${t.courseId} is null)`,
    ),
    uniqueIndex("reviews_product_once")
      .on(t.userId, t.productId)
      .where(sql`${t.productId} is not null`),
    uniqueIndex("reviews_course_once")
      .on(t.userId, t.courseId)
      .where(sql`${t.courseId} is not null`),
    uniqueIndex("reviews_community_once")
      .on(t.userId)
      .where(sql`${t.kind} = 'community'`),
    index("reviews_product_idx")
      .on(t.productId, t.createdAt)
      .where(sql`${t.productId} is not null`),
    index("reviews_course_idx")
      .on(t.courseId, t.createdAt)
      .where(sql`${t.courseId} is not null`),
    index("reviews_created_idx").on(t.createdAt),
    // Deleting a moderator's account clears it from what they hid.
    index("reviews_hidden_by_idx").on(t.hiddenBy),
    // The sender's read: hidden reviews whose reviewer hasn't been told.
    index("reviews_untold_idx")
      .on(t.hiddenAt)
      .where(sql`${t.hiddenAt} is not null and ${t.hiddenToldAt} is null`),
  ],
);

// One ask per person per thing: the row is made before the email goes, so
// a second run, or a second server, finds it and sends nothing. "Not now"
// in members' home sets `dismissed_at`, and the ask doesn't come back.
// `email_group` is the email it went in: a person's asks due in one run
// are made together under one, and a retry sends that email again, under
// the same idempotency key. `email_status`: claimed, sent, failed, or
// skipped (before a retry it no longer applied: reviewed since, "not now",
// refunded, or the person turned requests off). The community's ask is
// never emailed.
export const reviewAsks = pgTable(
  "review_asks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "cascade",
    }),
    courseId: text("course_id").references(() => courses.id, {
      onDelete: "cascade",
    }),
    dismissedAt: at("dismissed_at"),
    emailStatus: text("email_status"),
    emailGroup: text("email_group"),
    emailTries: integer("email_tries").notNull().default(0),
    emailTriedAt: at("email_tried_at"),
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    check(
      "review_asks_one_target",
      sql`(${t.kind} = 'product' and ${t.productId} is not null and ${t.courseId} is null)
        or (${t.kind} = 'course' and ${t.courseId} is not null and ${t.productId} is null)
        or (${t.kind} = 'community' and ${t.productId} is null and ${t.courseId} is null)`,
    ),
    uniqueIndex("review_asks_product_once")
      .on(t.userId, t.productId)
      .where(sql`${t.productId} is not null`),
    uniqueIndex("review_asks_course_once")
      .on(t.userId, t.courseId)
      .where(sql`${t.courseId} is not null`),
    uniqueIndex("review_asks_community_once")
      .on(t.userId)
      .where(sql`${t.kind} = 'community'`),
    // The sender's read: claimed emails a run didn't finish.
    index("review_asks_unsent_idx")
      .on(t.emailTriedAt)
      .where(sql`${t.emailStatus} = 'claimed'`),
    // A retry's rows, one email's at a time.
    index("review_asks_group_idx")
      .on(t.emailGroup)
      .where(sql`${t.emailGroup} is not null`),
    // Deleting a product or a course deletes its asks.
    index("review_asks_product_idx").on(t.productId),
    index("review_asks_course_idx").on(t.courseId),
  ],
);

// The one row of Admin → Reviews → Settings. Absent: the defaults in
// packages/contracts/src/reviews.ts.
export const reviewSettings = pgTable("review_settings", {
  id: text("id").primaryKey(),
  // Days after an order is paid before its buyer is asked.
  askAfterDays: integer("ask_after_days").notNull().default(7),
  // Days in the community before a member can review it.
  memberDays: integer("member_days").notNull().default(30),
  askByEmail: boolean("ask_by_email").notNull().default(true),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Whether a person is emailed review requests. Absent: they are. Turned
// off from an email's link or members' home.
export const reviewEmailSettings = pgTable("review_email_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  emails: boolean("emails").notNull().default(true),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
