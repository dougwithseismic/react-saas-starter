import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The status page (PRD 72): the server checks each component once a minute.
// One row per component per minute, kept seven days for the recent detail;
// `status_daily` keeps the counts for the 90-day bars after that.
export const statusChecks = pgTable(
  "status_checks",
  {
    component: text("component").notNull(),
    // The minute the check ran in, to the minute.
    minute: at("minute").notNull(),
    ok: boolean("ok").notNull(),
    latencyMs: integer("latency_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.component, t.minute] }),
    index("status_checks_minute_idx").on(t.minute),
  ],
);

// Each component's state now: degraded after two failed checks in a row,
// up again as soon as one passes. `detail` says why the last check failed,
// for admins only; the public page never reads it.
export const statusComponents = pgTable("status_components", {
  component: text("component").primaryKey(),
  // up, degraded, or off: email or payments with no key set.
  state: text("state").default("up").notNull(),
  failures: integer("failures").default(0).notNull(),
  since: at("since").defaultNow().notNull(),
  detail: text("detail"),
  lastCheckedAt: at("last_checked_at").defaultNow().notNull(),
});

// Each component's checks per day (UTC), rolled up from the minute rows.
export const statusDaily = pgTable(
  "status_daily",
  {
    component: text("component").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    checks: integer("checks").default(0).notNull(),
    failures: integer("failures").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.component, t.day] })],
);

// Incidents admins post (or an agent drafts and an admin approves).
export const statusIncidents = pgTable(
  "status_incidents",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    // minor or major.
    impact: text("impact").default("minor").notNull(),
    // investigating, identified, monitoring or resolved: the latest update's.
    status: text("status").default("investigating").notNull(),
    components: text("components").array().default([]).notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedAt: at("updated_at").defaultNow().notNull(),
    resolvedAt: at("resolved_at"),
  },
  (t) => [index("status_incidents_created_idx").on(t.createdAt)],
);

// Each note on an incident, the first included; the feed has one item each.
export const statusIncidentUpdates = pgTable(
  "status_incident_updates",
  {
    id: text("id").primaryKey(),
    incidentId: text("incident_id")
      .notNull()
      .references(() => statusIncidents.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    message: text("message").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("status_incident_updates_incident_idx").on(t.incidentId, t.createdAt),
    index("status_incident_updates_created_idx").on(t.createdAt),
  ],
);
