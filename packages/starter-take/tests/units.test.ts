import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTarget, slug } from "../src/main.ts";
import {
  joinStatements,
  mergeHandWritten,
  splitStatements,
  statementKey,
} from "../src/migrations.ts";
import { leftOut } from "../src/paths.ts";
import { isPlanningNote, parsePr, parsePrd } from "../src/upstream.ts";

test("reads the PRD and pull request from a subject", () => {
  assert.equal(parsePrd("Members talk in the community (PRD 102) (#12)"), 102);
  assert.equal(parsePrd("The newsletter (PRD-101, part A)"), 101);
  assert.equal(parsePrd("Fix the footer's year (#13)"), null);
  assert.equal(parsePr("Members talk in the community (PRD 102) (#12)"), 12);
  assert.equal(parsePr("Mention #12 in passing"), null);
  assert.equal(isPlanningNote("docs: claim PRD 102"), true);
  assert.equal(isPlanningNote("docs(prd): plan PRD 139"), true);
  assert.equal(isPlanningNote("Document the docs page (PRD 40)"), false);
});

test("reads what to take", () => {
  assert.deepEqual(parseTarget("136"), { kind: "prd", prd: 136 });
  assert.deepEqual(parseTarget("PRD-136"), { kind: "prd", prd: 136 });
  assert.deepEqual(parseTarget("#277"), { kind: "pr", pr: 277 });
  assert.deepEqual(parseTarget("pr-277"), { kind: "pr", pr: 277 });
  assert.deepEqual(parseTarget("ABC1234"), { kind: "commit", sha: "abc1234" });
  assert.throws(() => parseTarget("newsletter"), /isn't a PRD number/);
});

test("names a branch from a title", () => {
  assert.equal(
    slug("Rename the starter to Operator Stack"),
    "rename-the-starter-to-operator-stack",
  );
  assert.equal(
    slug("Café: the members' area, part 2!"),
    "cafe-the-members-area-part-2",
  );
  assert.equal(slug("!!!"), "change");
});

test("leaves out migrations, regenerated files and upstream's records", () => {
  assert.equal(
    leftOut("packages/db/drizzle/0142_verified-reviews.sql"),
    "migration",
  );
  assert.equal(leftOut("packages/db/drizzle/meta/_journal.json"), "migration");
  assert.equal(
    leftOut("apps/server/src/modules/docs/history.json"),
    "regenerated",
  );
  assert.equal(leftOut("CHANGELOG.md"), "record");
  assert.equal(leftOut("docs/prds/136-starter-take.md"), "record");
  assert.equal(leftOut("docs/handbook/50-taking-updates.md"), null);
  assert.equal(leftOut("packages/db/src/schema/community.ts"), null);
});

test("compares statements without comments, spacing or the semicolon", () => {
  assert.equal(
    statementKey('-- note\nCREATE TABLE "a" (\n  "id" text\n);'),
    'CREATE TABLE "a" ( "id" text )',
  );
});

test("keeps hand-written statements after the generated one they followed", () => {
  const upstream = splitStatements(
    [
      "-- Before anything.\nSELECT 1;",
      'CREATE TABLE "a" ("id" text);',
      "INSERT INTO \"a\" VALUES ('x');",
      'ALTER TABLE "b" ADD COLUMN "c" text;',
    ].join("--> statement-breakpoint\n"),
    "0010_a",
  );
  const generated = splitStatements(
    [
      'ALTER TABLE "b" ADD COLUMN "c" text;',
      'CREATE TABLE "a" ("id" text);',
    ].join("--> statement-breakpoint\n"),
  );
  const merged = mergeHandWritten(upstream, generated);
  assert.deepEqual(
    merged.hand.map((statement) => statement.key),
    ["SELECT 1", "INSERT INTO \"a\" VALUES ('x')"],
  );
  assert.deepEqual(merged.extra, []);
  assert.deepEqual(merged.statements, [
    "-- starter:take: written by hand upstream in 0010_a\n-- Before anything.\nSELECT 1;",
    'ALTER TABLE "b" ADD COLUMN "c" text;',
    'CREATE TABLE "a" ("id" text);',
    "-- starter:take: written by hand upstream in 0010_a\nINSERT INTO \"a\" VALUES ('x');",
  ]);
  const extra = mergeHandWritten(upstream, splitStatements('DROP TABLE "z";'));
  assert.deepEqual(
    extra.extra.map((statement) => statement.key),
    ['DROP TABLE "z"'],
  );
  assert.equal(
    joinStatements(["SELECT 1;", "-- note", "SELECT 2;"]),
    "SELECT 1;--> statement-breakpoint\n-- note\n--> statement-breakpoint\nSELECT 2;\n",
  );
});
