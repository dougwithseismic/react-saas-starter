import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Whether the site is live, coming soon or down for maintenance (PRD 92):
// one row, id "site", and none means live. Coming soon can go live by
// itself at `launch_at`; maintenance shows `back_by` and sends it as
// Retry-After, but never ends by itself.
export const siteStatus = pgTable("site_status", {
  id: text("id").primaryKey(),
  mode: text("mode", { enum: ["live", "coming-soon", "maintenance"] })
    .default("live")
    .notNull(),
  launchAt: at("launch_at"),
  backBy: at("back_by"),
  changedBy: text("changed_by").references(() => user.id, {
    onDelete: "set null",
  }),
  changedAt: at("changed_at").defaultNow().notNull(),
});

// Links that let anyone see the whole site while it isn't live (PRD 92), at
// /api/site/preview/<token>, which sets a cookie holding the token. Only
// the token's sha256 is kept, so a link can be copied once, when it's made.
// A revoked or expired link opens nothing.
export const sitePreviewLinks = pgTable("site_preview_links", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: at("expires_at").notNull(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  revokedAt: at("revoked_at"),
});
