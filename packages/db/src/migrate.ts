import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export type MigrateDatabaseOptions = {
  /**
   * Optional buyer custom migrations folder (`packages/db/drizzle-app`).
   * When present with at least one journal entry, applied after Core
   * migrations under isolated PostgreSQL schema `app` and tracking table
   * `app.__app_migrations` (PRD 183).
   */
  appMigrationsFolder?: string;
};

function hasJournalEntries(folder: string): boolean {
  const journalPath = join(folder, "meta", "_journal.json");
  if (!existsSync(journalPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(journalPath, "utf8")) as {
      entries?: unknown[];
    };
    return Array.isArray(parsed.entries) && parsed.entries.length > 0;
  } catch {
    return false;
  }
}

/**
 * Applies Core SQL migrations (`packages/db/drizzle`) using Drizzle's default
 * journal (`drizzle.__drizzle_migrations`), and then applies buyer custom App
 * migrations (`packages/db/drizzle-app`) when configured and non-empty using
 * an isolated journal (`app.__app_migrations`). Running again is a no-op.
 */
export async function migrateDatabase(
  connectionString: string,
  migrationsFolder: string,
  options: MigrateDatabaseOptions = {},
) {
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
    if (
      options.appMigrationsFolder &&
      hasJournalEntries(options.appMigrationsFolder)
    ) {
      await pool.query('CREATE SCHEMA IF NOT EXISTS "app"');
      await migrate(drizzle(pool), {
        migrationsFolder: options.appMigrationsFolder,
        migrationsSchema: "app",
        migrationsTable: "__app_migrations",
      });
    }
  } finally {
    await pool.end();
  }
}

/** Applies only buyer custom App migrations (`packages/db/drizzle-app`). */
export async function migrateAppDatabase(
  connectionString: string,
  appMigrationsFolder: string,
) {
  if (!hasJournalEntries(appMigrationsFolder)) return { applied: false };
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await pool.query('CREATE SCHEMA IF NOT EXISTS "app"');
    await migrate(drizzle(pool), {
      migrationsFolder: appMigrationsFolder,
      migrationsSchema: "app",
      migrationsTable: "__app_migrations",
    });
    return { applied: true };
  } finally {
    await pool.end();
  }
}
