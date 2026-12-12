import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Runtime feature flags & gradual rollouts (PRD 166).
// Evaluated in deterministic precedence order: kill switch -> deny -> allow ->
// plan targeting -> rollout percentage bucket.
export const featureFlags = pgTable("feature_flags", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  enabled: boolean("enabled").default(false).notNull(),
  rolloutPercent: integer("rollout_percent").default(100).notNull(),
  plans: text("plans").array().default([]).notNull(),
  allowOrganizations: text("allow_organizations").array().default([]).notNull(),
  denyOrganizations: text("deny_organizations").array().default([]).notNull(),
  allowUsers: text("allow_users").array().default([]).notNull(),
  denyUsers: text("deny_users").array().default([]).notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
