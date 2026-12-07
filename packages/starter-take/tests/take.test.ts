import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  branches,
  branchOf,
  communityBackfill,
  communitySql,
  exists,
  type Fixture,
  freshCopy,
  git,
  makeFixture,
  read,
  run,
  stubTasks,
  write,
} from "./fixture.ts";

let fixture: Fixture;
before(() => {
  fixture = makeFixture();
});
after(() => {
  rmSync(fixture.dir, { recursive: true, force: true });
});

const from = () => ["--upstream", fixture.upstream];

test("lists what's new upstream by PRD, oldest first, with migrations marked", async () => {
  const copy = freshCopy(fixture, "list");
  const { tasks } = stubTasks();
  const { code, output } = await run(copy, [...from()], tasks);
  assert.equal(code, 0, output);
  assert.match(output, /Added the remote upstream/);
  assert.match(output, /your first commit has its files exactly/);
  // Titles from docs/prds, then the changelog, then the subject.
  const newsletter = output.indexOf("PRD 101  The newsletter");
  const community = output.indexOf("PRD 102  Community  (migrations)");
  const rename = output.indexOf(
    "PRD 103  Rename the starter to Operator Stack",
  );
  assert.ok(
    newsletter >= 0 && community > newsletter && rename > community,
    output,
  );
  assert.match(
    output,
    /Members talk in the community \(PRD 102\) \(#12\) {2}· migration 0001_community/,
  );
  // Both parts of PRD 101 sit under it, in order.
  assert.ok(
    output.indexOf("write and send posts") < output.indexOf("schedule posts") &&
      output.indexOf("schedule posts") < community,
    output,
  );
  assert.doesNotMatch(output, /docs: claim/);
  assert.match(
    output,
    /Not part of a PRD[^\n]*\n.*Fix the footer's year \(#13\)/,
  );
});

test("lists from a clone too, where the shared history gives the base", async () => {
  const clone = join(fixture.dir, "clone");
  git(fixture.dir, ["clone", "--quiet", fixture.upstream, clone]);
  git(clone, ["reset", "--quiet", "--hard", fixture.shas.first ?? ""]);
  const { tasks } = stubTasks();
  const { code, output } = await run(clone, ["--upstream", "origin"], tasks);
  assert.equal(code, 0, output);
  assert.match(output, /the last upstream commit your history shares/);
  assert.match(output, /PRD 101 {2}The newsletter/);
});

test("a dry run shows the commits and files and changes nothing", async () => {
  const copy = freshCopy(fixture, "dry-run");
  const head = git(copy, ["rev-parse", "HEAD"]);
  const { tasks, calls } = stubTasks();
  const { code, output } = await run(
    copy,
    ["102", "--dry-run", ...from()],
    tasks,
  );
  assert.equal(code, 0, output);
  assert.match(output, /make the branch take\/102-community/);
  assert.match(output, /A {2}src\/community\.ts/);
  assert.match(output, /M {2}packages\/db\/src\/schema\.ts/);
  assert.match(output, /upstream's 0001_community becomes your next migration/);
  assert.match(output, /CHANGELOG\.md \(upstream's own record\)/);
  assert.match(output, /Dry run: nothing was changed/);
  assert.equal(git(copy, ["rev-parse", "HEAD"]), head);
  assert.deepEqual(branches(copy), ["main"]);
  assert.equal(git(copy, ["status", "--porcelain"]), "");
  assert.deepEqual(calls.generate, []);
  assert.equal(calls.verify, 0);
});

test("takes a PRD's commits in order onto a new branch, then installs and verifies", async () => {
  const copy = freshCopy(fixture, "clean");
  const main = git(copy, ["rev-parse", "main"]);
  const { tasks, calls } = stubTasks();
  const { code, output } = await run(copy, ["101", ...from()], tasks);
  assert.equal(code, 0, output);
  assert.equal(branchOf(copy), "take/101-the-newsletter");
  assert.equal(
    git(copy, ["rev-parse", "main"]),
    main,
    "the copy's branch never moves",
  );
  const log = git(copy, [
    "log",
    "--reverse",
    "--format=%s|%an",
    "main..HEAD",
  ]).split("\n");
  assert.deepEqual(log, [
    "The newsletter: write and send posts (PRD 101, part A) (#11)|Starter Maintainer",
    "The newsletter: schedule posts (PRD 101, part B) (#15)|Starter Maintainer",
    "Record taking PRD 101 from upstream|Copy Owner",
  ]);
  assert.match(
    git(copy, ["log", "-1", "--format=%B", "HEAD~2"]),
    new RegExp(`\\(cherry picked from commit ${fixture.shas.newsletterA}\\)`),
  );
  assert.equal(
    read(copy, "src/newsletter.ts"),
    "export const newsletter = { send: true, schedule: true };\n",
  );
  assert.match(read(copy, "src/app.ts"), /"newsletter"/);
  assert.match(read(copy, "src/brand.ts"), /Acme/);
  // Upstream's own records stay out.
  assert.equal(read(copy, "CHANGELOG.md"), "# Changelog\n");
  assert.equal(read(copy, "docs/BACKLOG.md"), "# Backlog\n");
  const record = JSON.parse(read(copy, ".starter/taken.json"));
  assert.equal(record.base, fixture.shas.first);
  assert.deepEqual(
    record.taken.map(
      (entry: { commit: string; prd: number; pr: number; takenOn: string }) => [
        entry.commit,
        entry.prd,
        entry.pr,
        entry.takenOn,
      ],
    ),
    [
      [fixture.shas.newsletterA, 101, 11, "2026-12-07"],
      [fixture.shas.newsletterB, 101, 15, "2026-12-07"],
    ],
  );
  assert.deepEqual(
    calls.install,
    [{ lockfileOnly: false }],
    "package.json changed",
  );
  assert.equal(calls.verify, 1);
  assert.deepEqual(calls.generate, []);
  assert.match(output, /pnpm verify passed/);
  assert.match(output, /Nothing was pushed or merged/);
  assert.equal(git(copy, ["status", "--porcelain"]), "");
  assert.equal(exists(copy, ".git/starter-take.json"), false);
});

test("regenerates a taken migration after the copy's own, keeping hand-written SQL", async () => {
  const copy = freshCopy(fixture, "migration");
  const { tasks, calls } = stubTasks({ community: communitySql });
  const { code, output } = await run(copy, ["102", ...from()], tasks);
  assert.equal(code, 0, output);
  assert.deepEqual(calls.generate, [{ name: "community", custom: false }]);
  const tags = JSON.parse(
    read(copy, "packages/db/drizzle/meta/_journal.json"),
  ).entries.map((entry: { tag: string }) => entry.tag);
  assert.deepEqual(tags, ["0000_init", "0001_invoices", "0002_community"]);
  assert.equal(
    read(copy, "packages/db/drizzle/0001_invoices.sql"),
    'CREATE TABLE "invoices" ("id" text PRIMARY KEY NOT NULL);\n',
  );
  assert.equal(exists(copy, "packages/db/drizzle/0001_community.sql"), false);
  assert.equal(
    read(copy, "packages/db/drizzle/0002_community.sql"),
    `${communitySql}--> statement-breakpoint\n-- starter:take: written by hand upstream in 0001_community\n${communityBackfill}\n`,
  );
  // The schema change came across with the code, beside the copy's own table.
  const schema = read(copy, "packages/db/src/schema.ts");
  assert.match(schema, /invoices/);
  assert.match(schema, /community/);
  const message = git(copy, ["log", "-1", "--format=%B", "HEAD~1"]);
  assert.match(
    message,
    /Migration 0002_community regenerated by pnpm starter:take from upstream's 0001_community/,
  );
  // The commit carries its migration.
  assert.match(
    git(copy, ["show", "--name-only", "--format=", "HEAD~1"]),
    /0002_community\.sql/,
  );
  const record = JSON.parse(read(copy, ".starter/taken.json"));
  assert.deepEqual(record.taken[0].migrations, [
    "0001_community → 0002_community",
  ]);
  assert.match(output, /review: 1 statement upstream wrote by hand/);
  assert.deepEqual(calls.install, []);
});

test("stops on a conflict with the next steps, and --continue finishes it", async () => {
  const copy = freshCopy(fixture, "continue");
  const { tasks, calls } = stubTasks();
  const stopped = await run(copy, ["103", ...from()], tasks);
  assert.equal(stopped.code, 1, stopped.output);
  assert.match(
    stopped.output,
    /conflicts with your copy in:\n {2}src\/brand\.ts/,
  );
  assert.match(
    stopped.output,
    /earlier upstream changes to these files that you haven't taken:\n {2}[0-9a-f]{7} Make the brand colour green \(#16\)/,
  );
  assert.match(stopped.output, /pnpm starter:take --continue/);
  assert.match(stopped.output, /pnpm starter:take --abort/);
  assert.equal(branchOf(copy), "take/103-rename-the-starter-to-operator-stack");
  assert.equal(exists(copy, ".git/starter-take.json"), true);

  const early = await run(copy, ["--continue"], tasks);
  assert.equal(early.code, 1);
  assert.match(early.output, /still unmerged: src\/brand\.ts/);

  write(copy, {
    "src/brand.ts":
      'export const name = "Acme";\nexport const tagline = "Operate the stack";\nexport const colour = "blue";\n',
  });
  git(copy, ["add", "src/brand.ts"]);
  const done = await run(copy, ["--continue"], tasks);
  assert.equal(done.code, 0, done.output);
  assert.equal(
    git(copy, ["log", "-1", "--format=%s", "HEAD~1"]),
    "Rename the starter to Operator Stack (PRD 103) (#14)",
  );
  assert.match(read(copy, "src/brand.ts"), /Acme[\s\S]*Operate the stack/);
  assert.equal(exists(copy, ".git/starter-take.json"), false);
  assert.equal(git(copy, ["status", "--porcelain"]), "");
  assert.equal(calls.verify, 1);
});

test("--abort throws the take away and goes back to the copy's branch", async () => {
  const copy = freshCopy(fixture, "abort");
  const head = git(copy, ["rev-parse", "HEAD"]);
  const { tasks, calls } = stubTasks();
  const stopped = await run(copy, ["103", ...from()], tasks);
  assert.equal(stopped.code, 1, stopped.output);
  const aborted = await run(copy, ["--abort"], tasks);
  assert.equal(aborted.code, 0, aborted.output);
  assert.equal(branchOf(copy), "main");
  assert.equal(git(copy, ["rev-parse", "HEAD"]), head);
  assert.deepEqual(branches(copy), ["main"]);
  assert.equal(git(copy, ["status", "--porcelain"]), "");
  assert.equal(exists(copy, ".git/starter-take.json"), false);
  assert.equal(read(copy, "src/brand.ts").includes("Acme"), true);
  assert.equal(calls.verify, 0);
  const again = await run(copy, ["--continue"], tasks);
  assert.equal(again.code, 1);
  assert.match(again.output, /No take is in progress/);
});

test("marks what's taken, skips it, and finds a cherry-pick made by hand", async () => {
  const copy = freshCopy(fixture, "taken");
  const { tasks } = stubTasks();
  assert.equal((await run(copy, ["101", ...from()], tasks)).code, 0);
  const listed = await run(copy, [], tasks);
  assert.match(listed.output, /PRD 101 {2}The newsletter {2}\(taken\)/);
  assert.match(
    listed.output,
    /schedule posts \(PRD 101, part B\) \(#15\) {2}· taken/,
  );
  const again = await run(copy, ["101"], tasks);
  assert.equal(again.code, 0, again.output);
  assert.match(
    again.output,
    /Nothing to take: PRD 101 \(The newsletter\) is already in your copy/,
  );
  assert.deepEqual(branches(copy).sort(), ["main", "take/101-the-newsletter"]);

  // A cherry-pick by hand, without its "cherry picked from" line.
  git(copy, ["cherry-pick", fixture.shas.footer ?? ""]);
  const present = await run(copy, [], tasks);
  assert.match(
    present.output,
    /Fix the footer's year \(#13\) {2}· already in your copy/,
  );
  const footer = await run(copy, ["#13"], tasks);
  assert.equal(footer.code, 0, footer.output);
  assert.match(footer.output, /Nothing to take: #13/);
});

test("refuses to take anything on a dirty tree", async () => {
  const copy = freshCopy(fixture, "dirty");
  const { tasks } = stubTasks();
  write(copy, { "notes.txt": "mine\n" });
  const untracked = await run(copy, ["101", ...from()], tasks);
  assert.equal(untracked.code, 1);
  assert.match(untracked.output, /working tree has changes[\s\S]*notes\.txt/);
  write(copy, { "notes.txt": null, "src/app.ts": "// edited\n" });
  const edited = await run(copy, ["101", ...from()], tasks);
  assert.equal(edited.code, 1);
  assert.match(edited.output, /src\/app\.ts/);
  assert.deepEqual(branches(copy), ["main"]);
  // A dry run only reads, so it still works.
  assert.equal(
    (await run(copy, ["101", "--dry-run", ...from()], tasks)).code,
    0,
  );
});

test("asks for an upstream it can't find", async () => {
  const copy = freshCopy(fixture, "no-upstream");
  const { tasks } = stubTasks();
  const { code, output } = await run(copy, [], tasks);
  assert.equal(code, 2);
  assert.match(
    output,
    /git remote add upstream https:\/\/github\.com\/dougwithseismic\/react-saas-starter\.git/,
  );
});
