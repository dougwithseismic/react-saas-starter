import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appSchema,
  listAppTables,
  orgExtensionColumns,
  pgTable,
  text,
  userExtensionColumns,
  validateAppTables,
} from "@repo/db";
import { runAllBoundaryChecks } from "../scripts/check-boundaries.js";

describe("Isolated app schema and platform boundaries (PRD 183)", () => {
  it("lists custom tables defined with appSchema.table(...) including extension columns", () => {
    const orgProfiles = appSchema.table("organization_profiles", {
      ...orgExtensionColumns(),
      industry: text("industry"),
    });
    const userPrefs = appSchema.table("user_prefs", {
      ...userExtensionColumns(),
      locale: text("locale"),
    });

    const tables = listAppTables({ orgProfiles, userPrefs });
    assert.deepEqual(
      tables.map((t) => ({ name: t.name, schema: t.schema })),
      [
        { name: "organization_profiles", schema: "app" },
        { name: "user_prefs", schema: "app" },
      ],
    );
    assert.ok(tables[0]?.columns.includes("organization_id"));
    assert.ok(tables[0]?.columns.includes("industry"));
    assert.ok(tables[1]?.columns.includes("user_id"));
    assert.deepEqual(validateAppTables({ orgProfiles, userPrefs }), []);
  });

  it("flags any buyer table accidentally defined in public schema", () => {
    const badTable = pgTable("accidental_public_table", {
      id: text("id").primaryKey(),
    });
    const violations = validateAppTables({ badTable });
    assert.equal(violations.length, 1);
    assert.match(violations[0] ?? "", /accidental_public_table.*public/);
  });

  it("passes all repo-wide boundary checks cleanly", () => {
    const violations = runAllBoundaryChecks();
    assert.deepEqual(violations, []);
  });
});
