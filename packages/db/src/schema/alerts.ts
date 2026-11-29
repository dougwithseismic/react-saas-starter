import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Admin alerts (PRD 48): one settings row (`id = 'alerts'`) with the webhook
// the alerts post to and the events an admin turned off. New events start on.
export const alertSettings = pgTable("alert_settings", {
  id: text("id").primaryKey(),
  webhookUrl: text("webhook_url").default("").notNull(),
  muted: text("muted").array().default([]).notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
});

// Every alert, queued and then posted. The key makes an event go out once
// however many replicas or runs notice it; failed posts retry with backoff.
export const alertDeliveries = pgTable(
  "alert_deliveries",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull().unique(),
    event: text("event").notNull(),
    title: text("title").notNull(),
    body: text("body").default("").notNull(),
    url: text("url"),
    // pending, sent or failed (gave up after the last attempt).
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: at("next_attempt_at").defaultNow().notNull(),
    lastError: text("last_error"),
    createdAt: at("created_at").defaultNow().notNull(),
    sentAt: at("sent_at"),
  },
  (t) => [
    index("alert_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("alert_deliveries_created_idx").on(t.createdAt),
  ],
);
