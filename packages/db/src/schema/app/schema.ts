import {
  getTableConfig,
  PgTable,
  pgSchema,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "../auth.js";
import { organization } from "../organizations.js";

/**
 * Isolated PostgreSQL schema for buyer custom tables (PRD 183).
 *
 * Core & starter module tables live in `public` with migrations in
 * `packages/db/drizzle/`. All buyer custom tables live in `app` with
 * independent migrations in `packages/db/drizzle-app/` tracked in
 * `drizzle.__app_migrations`, so upstream Core upgrades never collide with
 * custom tables or migration sequence numbers.
 */
export const appSchema = pgSchema("app");

/**
 * Standard 1:1 extension columns for extending a Core `organization`
 * without mutating Core tables (Medusa Module Links / extension-table pattern).
 */
export function orgExtensionColumns() {
  return {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  };
}

/**
 * Standard 1:1 extension columns for extending a Core `user` without
 * mutating Core tables.
 */
export function userExtensionColumns() {
  return {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  };
}

export type AppTableInfo = {
  name: string;
  schema: string;
  columns: string[];
};

function isPgTable(value: unknown): value is PgTable {
  return (
    typeof value === "object" && value !== null && value instanceof PgTable
  );
}

/** Introspects every Drizzle table exported by the buyer's app schema. */
export function listAppTables(tables: Record<string, unknown>): AppTableInfo[] {
  const seen = new Set<string>();
  const result: AppTableInfo[] = [];
  for (const value of Object.values(tables)) {
    if (!isPgTable(value)) continue;
    const cfg = getTableConfig(value);
    const schemaName = cfg.schema ?? "public";
    const key = `${schemaName}.${cfg.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      name: cfg.name,
      schema: schemaName,
      columns: cfg.columns.map((col) => col.name),
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Verifies every custom table in `packages/db/src/schema/app/` uses
 * `appSchema.table(...)` (Postgres schema `"app"`) rather than `"public"`.
 */
export function validateAppTables(tables: Record<string, unknown>): string[] {
  const violations: string[] = [];
  for (const table of listAppTables(tables)) {
    if (table.schema !== "app") {
      violations.push(
        `Table "${table.name}" in packages/db/src/schema/app/ uses schema "${table.schema}" instead of appSchema ("app"). Define it with appSchema.table(...).`,
      );
    }
  }
  return violations;
}
