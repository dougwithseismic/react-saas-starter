/*
 * Fixture repositories in a temp folder: an upstream with PRD-tagged commits
 * (one adds a migration and a schema change) and a copy made from it the way
 * GitHub's "Use this template" does, with its own migration and a
 * customisation. Git runs without the machine's own configuration.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "../src/main.ts";
import type { Tasks } from "../src/take.ts";

for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"])
  delete process.env[name];
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Copy Owner",
  GIT_AUTHOR_EMAIL: "owner@example.com",
  GIT_COMMITTER_NAME: "Copy Owner",
  GIT_COMMITTER_EMAIL: "owner@example.com",
});

export function git(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

export function read(root: string, path: string) {
  return readFileSync(join(root, path), "utf8");
}

export function exists(root: string, path: string) {
  return existsSync(join(root, path));
}

export function write(root: string, files: Record<string, string | null>) {
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    if (content === null) rmSync(full, { force: true });
    else {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
  }
}

const upstreamAuthor = {
  GIT_AUTHOR_NAME: "Starter Maintainer",
  GIT_AUTHOR_EMAIL: "maintainer@example.com",
};

export function commit(
  root: string,
  message: string,
  files: Record<string, string | null>,
  date = "2026-12-01T10:00:00Z",
  env: Record<string, string> = {},
) {
  write(root, files);
  git(root, ["add", "--all"]);
  git(root, ["commit", "--quiet", "--no-verify", "-m", message], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
    ...env,
  });
  return git(root, ["rev-parse", "HEAD"]);
}

export function journal(tags: string[]) {
  return `${JSON.stringify(
    {
      version: "7",
      dialect: "postgresql",
      entries: tags.map((tag, idx) => ({
        idx,
        version: "7",
        when: 1790000000000 + idx,
        tag,
        breakpoints: true,
      })),
    },
    null,
    2,
  )}\n`;
}

export function snapshot(id: string, prevId: string, tables: string[]) {
  return `${JSON.stringify({ id, prevId, tables }, null, 2)}\n`;
}

const brand = (name: string, tagline?: string, colour = "blue") =>
  `export const name = "${name}";\n${tagline ? `export const tagline = "${tagline}";\n` : ""}export const colour = "${colour}";\n`;

const schema = (own: string[], upstream: string[]) =>
  [
    "// The copy's own tables go here.",
    ...own.map((table) => `export const ${table} = "${table}";`),
    "",
    'export const accounts = "accounts";',
    "",
    "// The starter keeps its tables apart,",
    "// so a copy's own stay out of the way",
    "// of what it ships later.",
    "",
    "// The starter's newer tables follow.",
    ...upstream.map((table) => `export const ${table} = "${table}";`),
    "",
  ].join("\n");

export const communitySql =
  'CREATE TABLE "community" ("id" text PRIMARY KEY NOT NULL);';
export const communityBackfill =
  '-- Everyone starts in the community.\nUPDATE "accounts" SET "community" = true;';

/** What the copy starts as: upstream's first commit. */
const firstFiles: Record<string, string> = {
  "package.json": `${JSON.stringify({ name: "fixture", private: true, scripts: { verify: "true" } }, null, 2)}\n`,
  "README.md": "# Fixture\n",
  "CHANGELOG.md": "# Changelog\n",
  "docs/BACKLOG.md": "# Backlog\n",
  "docs/prds/101-newsletter.md":
    "# PRD 101: The newsletter\n\nPosts by email.\n",
  "src/app.ts": 'export const features = [\n  "accounts",\n  "billing",\n];\n',
  "src/brand.ts": brand("Starter"),
  "packages/db/src/schema.ts": schema([], []),
  "packages/db/drizzle/0000_init.sql":
    'CREATE TABLE "accounts" ("id" text PRIMARY KEY NOT NULL);\n',
  "packages/db/drizzle/meta/_journal.json": journal(["0000_init"]),
  "packages/db/drizzle/meta/0000_snapshot.json": snapshot("u0", "0", [
    "accounts",
  ]),
};

export type Fixture = {
  dir: string;
  upstream: string;
  /** A copy made from upstream's first commit, with its own commits. */
  copy: string;
  shas: Record<string, string>;
};

export function makeFixture(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), "starter-take-"));
  const upstream = join(dir, "upstream");
  const copy = join(dir, "copy");
  mkdirSync(upstream);
  mkdirSync(copy);
  const shas: Record<string, string> = {};

  git(upstream, ["init", "--quiet", "-b", "main"]);
  shas.first = commit(
    upstream,
    "Initial commit",
    firstFiles,
    "2026-12-01T09:00:00Z",
    upstreamAuthor,
  );

  // The copy: the same files in one commit, then its own changes.
  git(copy, ["init", "--quiet", "-b", "main"]);
  commit(copy, "Initial commit", firstFiles, "2026-12-01T12:00:00Z");
  commit(
    copy,
    "Brand it as Acme",
    { "src/brand.ts": brand("Acme") },
    "2026-12-01T13:00:00Z",
  );
  commit(
    copy,
    "Add invoices",
    {
      "packages/db/src/schema.ts": schema(["invoices"], []),
      "packages/db/drizzle/0001_invoices.sql":
        'CREATE TABLE "invoices" ("id" text PRIMARY KEY NOT NULL);\n',
      "packages/db/drizzle/meta/_journal.json": journal([
        "0000_init",
        "0001_invoices",
      ]),
      "packages/db/drizzle/meta/0001_snapshot.json": snapshot("c1", "u0", [
        "accounts",
        "invoices",
      ]),
    },
    "2026-12-01T14:00:00Z",
  );

  shas.newsletterA = commit(
    upstream,
    "The newsletter: write and send posts (PRD 101, part A) (#11)",
    {
      "src/newsletter.ts": "export const newsletter = { send: true };\n",
      "src/app.ts":
        'export const features = [\n  "accounts",\n  "newsletter",\n  "billing",\n];\n',
      "CHANGELOG.md":
        "# Changelog\n\n## 2026-12-02\n\n### The newsletter (PRD 101) · New\n- Write posts and send them.\n",
      "docs/BACKLOG.md": "# Backlog\n\n- [x] PRD 101 part A\n",
    },
    "2026-12-02T10:00:00Z",
    upstreamAuthor,
  );
  shas.claim = commit(
    upstream,
    "docs: claim PRD 102",
    { "docs/BACKLOG.md": "# Backlog\n\n- [x] PRD 101 part A\n- [~] PRD 102\n" },
    "2026-12-02T11:00:00Z",
    upstreamAuthor,
  );
  shas.community = commit(
    upstream,
    "Members talk in the community (PRD 102) (#12)",
    {
      "src/community.ts": "export const community = { spaces: [] };\n",
      "packages/db/src/schema.ts": schema([], ["community"]),
      "packages/db/drizzle/0001_community.sql": `${communitySql}--> statement-breakpoint\n${communityBackfill}\n`,
      "packages/db/drizzle/meta/_journal.json": journal([
        "0000_init",
        "0001_community",
      ]),
      "packages/db/drizzle/meta/0001_snapshot.json": snapshot("u1", "u0", [
        "accounts",
        "community",
      ]),
      "CHANGELOG.md":
        "# Changelog\n\n## 2026-12-03\n\n### Community (PRD 102) · New\n- Members talk.\n\n## 2026-12-02\n\n### The newsletter (PRD 101) · New\n- Write posts and send them.\n",
    },
    "2026-12-03T10:00:00Z",
    upstreamAuthor,
  );
  shas.footer = commit(
    upstream,
    "Fix the footer's year (#13)",
    { "src/footer.ts": "export const year = 2026;\n" },
    "2026-12-03T11:00:00Z",
    upstreamAuthor,
  );
  shas.colour = commit(
    upstream,
    "Make the brand colour green (#16)",
    { "src/brand.ts": brand("Starter", undefined, "green") },
    "2026-12-03T12:00:00Z",
    upstreamAuthor,
  );
  shas.rename = commit(
    upstream,
    "Rename the starter to Operator Stack (PRD 103) (#14)",
    { "src/brand.ts": brand("Operator Stack", "Operate the stack", "green") },
    "2026-12-04T10:00:00Z",
    upstreamAuthor,
  );
  shas.newsletterB = commit(
    upstream,
    "The newsletter: schedule posts (PRD 101, part B) (#15)",
    {
      "src/newsletter.ts":
        "export const newsletter = { send: true, schedule: true };\n",
      "package.json": `${JSON.stringify({ name: "fixture", private: true, scripts: { verify: "true" }, dependencies: { "left-pad": "^1.3.0" } }, null, 2)}\n`,
    },
    "2026-12-05T10:00:00Z",
    upstreamAuthor,
  );
  return { dir, upstream, copy, shas };
}

/** A fresh copy of the copy, so each test starts from the same place. */
export function freshCopy(fixture: Fixture, name: string) {
  const path = join(fixture.dir, name);
  cpSync(fixture.copy, path, { recursive: true });
  return path;
}

export type Calls = {
  generate: { name: string; custom: boolean }[];
  install: { lockfileOnly: boolean }[];
  script: string[];
  verify: number;
};

/**
 * Tasks that stand in for pnpm: generate writes what drizzle-kit would for
 * the given SQL (the next number, a journal entry and a snapshot), and
 * returns true without writing when it's given null (no schema changes).
 */
export function stubTasks(generated: Record<string, string | null> = {}) {
  const calls: Calls = { generate: [], install: [], script: [], verify: 0 };
  const tasks: Tasks = {
    generate: (root, options) => {
      calls.generate.push(options);
      const sql = options.custom
        ? "-- Custom SQL migration file, put your code below! --"
        : generated[options.name];
      if (sql === null || sql === undefined) return true;
      const journalPath = join(root, "packages/db/drizzle/meta/_journal.json");
      const current = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: { tag: string }[];
      };
      const tags = current.entries.map((entry) => entry.tag);
      const number = String(tags.length).padStart(4, "0");
      const tag = `${number}_${options.name}`;
      write(root, {
        [`packages/db/drizzle/${tag}.sql`]: `${sql}\n`,
        "packages/db/drizzle/meta/_journal.json": journal([...tags, tag]),
        [`packages/db/drizzle/meta/${number}_snapshot.json`]: snapshot(
          `g${number}`,
          "previous",
          [],
        ),
      });
      return true;
    },
    install: (_root, options) => {
      calls.install.push(options);
      return true;
    },
    script: (_root, name) => {
      calls.script.push(name);
      return true;
    },
    verify: () => {
      calls.verify += 1;
      return true;
    },
  };
  return { tasks, calls };
}

/** Runs the command in a folder and collects what it prints. */
export async function run(cwd: string, args: string[], tasks: Tasks) {
  const lines: string[] = [];
  const code = await main(args, {
    cwd,
    tasks,
    interactive: false,
    today: () => "2026-12-07",
    io: {
      out: (text) => lines.push(text),
      err: (text) => lines.push(text),
      ask: async () => false,
    },
  });
  return { code, output: lines.join("\n") };
}

export function branchOf(cwd: string) {
  return git(cwd, ["branch", "--show-current"]);
}

export function branches(cwd: string) {
  return git(cwd, ["branch", "--format=%(refname:short)"])
    .split("\n")
    .filter(Boolean);
}
