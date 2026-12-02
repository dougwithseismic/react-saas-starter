import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Drizzle's migrator skips a migration whose journal `when` is older than
// the last one applied, so a migration renamed or regenerated out of order
// would never run on a database that's ahead of it.
const journal = JSON.parse(
  readFileSync(
    new URL(
      "../../../../packages/db/drizzle/meta/_journal.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { entries: { idx: number; tag: string; when: number }[] };

test("the migration journal's times strictly increase, in order", () => {
  assert.ok(journal.entries.length > 0);
  journal.entries.forEach((entry, index) => {
    assert.equal(entry.idx, index, `${entry.tag} is at index ${index}`);
    const before = journal.entries[index - 1];
    if (before)
      assert.ok(
        entry.when > before.when,
        `${entry.tag} (${entry.when}) must be later than ${before.tag} (${before.when})`,
      );
  });
});

test("each journal entry has its migration file", () => {
  for (const { tag } of journal.entries)
    assert.doesNotThrow(
      () =>
        readFileSync(
          new URL(
            `../../../../packages/db/drizzle/${tag}.sql`,
            import.meta.url,
          ),
        ),
      `${tag}.sql is missing`,
    );
});
