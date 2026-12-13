import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

/**
 * Isolated Drizzle Kit configuration for buyer custom tables in `app` schema
 * (PRD 183). Generates migrations into `packages/db/drizzle-app/` tracked in
 * `drizzle.__app_migrations`, completely decoupled from Core `packages/db/drizzle/`
 * (`drizzle.__drizzle_migrations`) while letting `0000_*.sql` run `CREATE SCHEMA "app"` cleanly.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/app/index.ts",
  out: "./drizzle-app",
  schemaFilter: ["app"],
  migrations: {
    table: "__app_migrations",
    schema: "drizzle",
  },
  dbCredentials: { url: process.env.DATABASE_URL },
  strict: true,
});
