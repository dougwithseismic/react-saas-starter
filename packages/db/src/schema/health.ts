import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Activation checklist progress & dismissal per organisation (PRD 170).
export const orgActivationState = pgTable("org_activation_state", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  completedSteps: jsonb("completed_steps")
    .$type<string[]>()
    .default([])
    .notNull(),
  dismissedAt: at("dismissed_at"),
  updatedAt: at("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// In-app pulse NPS responses & dismissals (PRD 170).
export const npsResponses = pgTable(
  "nps_responses",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    score: integer("score"),
    // "promoter" | "passive" | "detractor" | "dismissed"
    category: text("category").notNull(),
    comment: text("comment"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("nps_responses_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("nps_responses_org_created_idx").on(
      t.organizationId,
      t.createdAt.desc(),
    ),
    check(
      "nps_responses_score_range",
      sql`${t.score} is null or (${t.score} >= 0 and ${t.score} <= 10)`,
    ),
  ],
);

// Periodic & on-demand workspace customer health snapshots (PRD 170).
export const orgHealthSnapshots = pgTable("org_health_snapshots", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  // "healthy" | "at_risk" | "critical"
  band: text("band").notNull(),
  expansionReady: boolean("expansion_ready").default(false).notNull(),
  factors: jsonb("factors")
    .$type<
      {
        key: string;
        label: string;
        impact: "positive" | "warning" | "negative";
        detail: string;
      }[]
    >()
    .default([])
    .notNull(),
  metrics: jsonb("metrics")
    .$type<Record<string, unknown>>()
    .default({})
    .notNull(),
  computedAt: at("computed_at").defaultNow().notNull(),
});
