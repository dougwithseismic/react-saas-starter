/*
 * One take with the real drizzle-kit: upstream and the copy each generate
 * their own migration, and the take regenerates upstream's after the copy's.
 * The other tests stand a stub in for pnpm db:generate.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createPnpmTasks } from "../src/tasks.ts";
import { commit, git, read, run, stubTasks, write } from "./fixture.ts";

const dbModules = resolve(import.meta.dirname, "../../db/node_modules");
const hasDrizzle = existsSync(join(dbModules, "drizzle-kit/bin.cjs"));

const table = (name: string) =>
  `import { pgTable, text } from "drizzle-orm/pg-core";\n\nexport const ${name} = pgTable("${name}", {\n  id: text("id").primaryKey(),\n});\n`;

const files: Record<string, string> = {
  // pnpm checks a folder's dependencies before it runs a script there, and
  // writes this fixture (which has none) an empty lockfile.
  ".gitignore": "node_modules\npnpm-lock.yaml\n",
  "package.json": `${JSON.stringify(
    {
      name: "fixture",
      private: true,
      scripts: {
        "db:generate":
          "cd packages/db && node node_modules/drizzle-kit/bin.cjs generate",
      },
    },
    null,
    2,
  )}\n`,
  "packages/db/drizzle.config.ts": `import { defineConfig } from "drizzle-kit";\n\nexport default defineConfig({\n  dialect: "postgresql",\n  schema: "./src/schema/*.ts",\n  out: "./drizzle",\n  dbCredentials: { url: process.env.DATABASE_URL ?? "" },\n});\n`,
  "packages/db/src/schema/accounts.ts": table("accounts"),
};

function generate(root: string, name: string) {
  execFileSync(
    "node",
    ["node_modules/drizzle-kit/bin.cjs", "generate", "--name", name],
    {
      cwd: join(root, "packages/db"),
      env: {
        ...process.env,
        DATABASE_URL: "postgresql://fixture@127.0.0.1:1/none",
      },
      stdio: "pipe",
    },
  );
}

function repo(path: string) {
  mkdirSync(path, { recursive: true });
  git(path, ["init", "--quiet", "-b", "main"]);
  write(path, files);
  symlinkSync(dbModules, join(path, "packages/db/node_modules"), "dir");
}

test("regenerates upstream's migration with the real drizzle-kit", {
  skip: !hasDrizzle,
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), "starter-take-drizzle-"));
  try {
    const upstream = join(dir, "upstream");
    repo(upstream);
    generate(upstream, "init");
    commit(upstream, "Initial commit", {}, "2026-12-01T09:00:00Z");
    const copy = join(dir, "copy");
    mkdirSync(copy);
    cpSync(upstream, copy, {
      recursive: true,
      filter: (path) => !path.endsWith("/.git"),
    });
    rmSync(join(copy, ".git"), { recursive: true, force: true });
    git(copy, ["init", "--quiet", "-b", "main"]);
    commit(copy, "Initial commit", {}, "2026-12-01T12:00:00Z");

    write(copy, { "packages/db/src/schema/invoices.ts": table("invoices") });
    generate(copy, "invoices");
    commit(copy, "Add invoices", {}, "2026-12-01T13:00:00Z");

    write(upstream, {
      "packages/db/src/schema/community.ts": table("community"),
    });
    generate(upstream, "community");
    const upstreamSql = "packages/db/drizzle/0001_community.sql";
    write(upstream, {
      [upstreamSql]: `${read(upstream, upstreamSql).trimEnd()}\n--> statement-breakpoint\nINSERT INTO "community" ("id") VALUES ('general');\n`,
    });
    commit(
      upstream,
      "Members talk in the community (PRD 102) (#12)",
      {},
      "2026-12-03T10:00:00Z",
    );

    const { tasks: stub } = stubTasks();
    const tasks = { ...stub, generate: createPnpmTasks("pipe").generate };
    const { code, output } = await run(
      copy,
      ["102", "--upstream", upstream],
      tasks,
    );
    assert.equal(code, 0, output);

    const journal = JSON.parse(
      read(copy, "packages/db/drizzle/meta/_journal.json"),
    );
    assert.deepEqual(
      journal.entries.map((entry: { tag: string }) => entry.tag),
      ["0000_init", "0001_invoices", "0002_community"],
    );
    const snapshot = (n: string) =>
      JSON.parse(read(copy, `packages/db/drizzle/meta/${n}_snapshot.json`));
    assert.equal(
      snapshot("0002").prevId,
      snapshot("0001").id,
      "chained after the copy's own migration",
    );
    assert.ok(
      snapshot("0002").tables["public.invoices"] &&
        snapshot("0002").tables["public.community"],
    );
    const sql = read(copy, "packages/db/drizzle/0002_community.sql");
    assert.match(sql, /CREATE TABLE "community"/);
    assert.doesNotMatch(sql, /"invoices"/);
    assert.match(
      sql,
      /-- starter:take: written by hand upstream in 0001_community\nINSERT INTO "community"/,
    );
    assert.equal(
      existsSync(join(copy, "packages/db/drizzle/0001_community.sql")),
      false,
    );
    assert.equal(git(copy, ["status", "--porcelain"]), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
