import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Unified app-wide in-app notifications (PRD 168, Part A): per-user inbox
// rows delivered live over the real-time SSE channel and optionally mirrored
// via transactional email according to `notification_preferences`.
export const userNotifications = pgTable(
  "user_notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    // "billing" | "team" | "security" | "product" | "system"
    category: text("category").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    // Optional validated relative in-app destination path (e.g. "/organisation/billing").
    href: text("href"),
    actorName: text("actor_name"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    readAt: at("read_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("user_notifications_user_created_idx").on(t.userId, t.createdAt),
    index("user_notifications_user_read_idx").on(t.userId, t.readAt),
  ],
);

// Per-user, per-category delivery preferences for the notification center
// (PRD 168, Part A). Missing rows default to `{ inApp: true, email: true }`.
export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    inApp: boolean("in_app").notNull().default(true),
    email: boolean("email").notNull().default(true),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.category] })],
);
