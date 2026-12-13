/*
 * Your custom database tables (PRD 183). This folder belongs to your app:
 * upstream upgrades never overwrite it.
 *
 * Define tables with `appSchema.table(...)` so they live in the isolated
 * PostgreSQL `app` schema and migrate independently via:
 *   pnpm db:app:generate --name my-feature
 *   pnpm db:app:migrate
 *
 * To add fields to Core users or organisations without touching Core tables,
 * create a 1:1 extension table with `orgExtensionColumns()` or
 * `userExtensionColumns()`:
 *
 *   import { text } from "drizzle-orm/pg-core";
 *   import { appSchema, orgExtensionColumns } from "./schema.js";
 *
 *   export const organizationProfiles = appSchema.table(
 *     "organization_profiles",
 *     {
 *       ...orgExtensionColumns(),
 *       industry: text("industry"),
 *       website: text("website"),
 *     },
 *   );
 *
 *   export const appTables = { organizationProfiles };
 */
export {
  appSchema,
  orgExtensionColumns,
  userExtensionColumns,
} from "./schema.js";

/** Export every custom table here so Drizzle queries and Admin → Developers → Platform see it. */
export const appTables = {} as const;
