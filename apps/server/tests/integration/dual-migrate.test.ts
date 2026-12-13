import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createDatabase } from "@repo/db";
import { migrateAppDatabase, migrateDatabase } from "@repo/db/migrate";

const baseUrl = process.env.TEST_DATABASE_URL;

describe("Dual Drizzle migrator (Core public + Buyer app schema, PRD 183)", () => {
  it("applies Core migrations and isolated Buyer app migrations with separate journals idempotently", {
    skip: !baseUrl && "Set TEST_DATABASE_URL to run Postgres migration tests",
  }, async () => {
    assert.ok(baseUrl);
    const dbName = `starter_dual_${Date.now()}`;
    const adminUrl = new URL(baseUrl);
    const targetUrl = new URL(baseUrl);
    adminUrl.pathname = "/postgres";
    targetUrl.pathname = `/${dbName}`;

    const { pool: adminPool } = createDatabase(adminUrl.toString());
    const tempAppDir = mkdtempSync(join(tmpdir(), "starter-drizzle-app-"));

    try {
      await adminPool.query(`CREATE DATABASE "${dbName}"`);

      // Create a realistic buyer custom app migration referencing Core `organization.id`.
      mkdirSync(join(tempAppDir, "meta"), { recursive: true });
      writeFileSync(
        join(tempAppDir, "meta", "_journal.json"),
        JSON.stringify(
          {
            version: "7",
            dialect: "postgresql",
            entries: [
              {
                idx: 0,
                version: "7",
                when: 1765612800000,
                tag: "0000_org_profiles",
                breakpoints: true,
              },
            ],
          },
          null,
          2,
        ),
      );
      writeFileSync(
        join(tempAppDir, "0000_org_profiles.sql"),
        `CREATE SCHEMA "app";
--> statement-breakpoint
CREATE TABLE "app"."organization_profiles" (
  "organization_id" text PRIMARY KEY NOT NULL REFERENCES "public"."organization"("id") ON DELETE cascade,
  "industry" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);`,
      );

      const coreFolder = fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      );

      // First run applies both Core and Buyer App migrations.
      await migrateDatabase(targetUrl.toString(), coreFolder, {
        appMigrationsFolder: tempAppDir,
      });

      // Second run is a clean idempotent no-op.
      await migrateDatabase(targetUrl.toString(), coreFolder, {
        appMigrationsFolder: tempAppDir,
      });

      // Running migrateAppDatabase directly is also an idempotent no-op.
      const secondApp = await migrateAppDatabase(
        targetUrl.toString(),
        tempAppDir,
      );
      assert.equal(secondApp.applied, true);

      const { pool } = createDatabase(targetUrl.toString());
      try {
        const coreJournal = await pool.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM "drizzle"."__drizzle_migrations"',
        );
        const appJournal = await pool.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM "drizzle"."__app_migrations"',
        );
        assert.ok(Number(coreJournal.rows[0]?.count ?? 0) > 100);
        assert.equal(Number(appJournal.rows[0]?.count ?? 0), 1);

        // Verify FK cascade from public.organization -> app.organization_profiles works cleanly.
        await pool.query(
          `INSERT INTO "public"."organization" ("id", "name", "slug", "created_at") VALUES ('org_dual_1', 'Acme', 'acme-dual', now())`,
        );
        await pool.query(
          `INSERT INTO "app"."organization_profiles" ("organization_id", "industry") VALUES ('org_dual_1', 'Fintech')`,
        );
        const inserted = await pool.query<{ industry: string }>(
          `SELECT "industry" FROM "app"."organization_profiles" WHERE "organization_id" = 'org_dual_1'`,
        );
        assert.equal(inserted.rows[0]?.industry, "Fintech");

        await pool.query(
          `DELETE FROM "public"."organization" WHERE "id" = 'org_dual_1'`,
        );
        const afterCascade = await pool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM "app"."organization_profiles" WHERE "organization_id" = 'org_dual_1'`,
        );
        assert.equal(Number(afterCascade.rows[0]?.count ?? 0), 0);
      } finally {
        await pool.end();
      }
    } finally {
      rmSync(tempAppDir, { recursive: true, force: true });
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`,
        [dbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
      await adminPool.end();
    }
  });
});
