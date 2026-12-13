import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { runCli } from "../src/main.ts";
import { classifyPath } from "../src/paths.ts";
import { readReleaseRecord } from "../src/record.ts";
import type { UpgradeTasks } from "../src/tasks.ts";

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Starter Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Starter Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

function git(cwd: string, args: string[]): string {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: GIT_ENV,
  });
  if ((res.status ?? 1) !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${(res.stderr || res.stdout).trim()}`,
    );
  }
  return res.stdout.trim();
}

function write(dir: string, rel: string, content: string) {
  const full = join(dir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function read(dir: string, rel: string): string {
  return readFileSync(join(dir, rel), "utf8");
}

function runUpgradeCli(cwd: string, argv: string[], tasks?: UpgradeTasks) {
  const lines: string[] = [];
  const errors: string[] = [];
  const stubTasks: UpgradeTasks = tasks ?? {
    install: () => ({ ok: true, output: "" }),
    runScriptIfPresent: () => ({ ok: true, output: "" }),
    verify: () => ({ ok: true, output: "" }),
  };
  const code = runCli(argv, {
    cwd,
    tasks: stubTasks,
    io: {
      out: (line) => lines.push(line),
      err: (line) => errors.push(line),
    },
  });
  return { code, out: lines.join("\n"), err: errors.join("\n") };
}

function setupRepos() {
  const root = mkdtempSync(join(tmpdir(), "starter-upgrade-test-"));
  const upstream = join(root, "upstream");
  const fork = join(root, "fork");
  mkdirSync(upstream, { recursive: true });
  mkdirSync(fork, { recursive: true });

  // Build upstream base commit (v1.0.0)
  git(upstream, ["init", "-b", "main"]);
  write(
    upstream,
    "package.json",
    JSON.stringify({ name: "starter", scripts: {} }, null, 2),
  );
  write(
    upstream,
    "apps/server/src/core.ts",
    "export const version = '1.0.0';\n",
  );
  write(
    upstream,
    "apps/server/src/app/index.ts",
    "// starter example\nexport default {};\n",
  );
  write(
    upstream,
    "packages/contracts/src/app/modules.ts",
    "export default { preset: 'all' };\n",
  );
  write(
    upstream,
    "packages/db/src/schema/app/index.ts",
    "export const appTables = {};\n",
  );
  write(
    upstream,
    "packages/db/drizzle/0000_init.sql",
    "CREATE TABLE users (id text);\n",
  );
  write(
    upstream,
    "apps/web/src/app/extensions.tsx",
    "export default { adminPages: [] };\n",
  );
  write(upstream, "docs/BACKLOG.md", "# Upstream backlog v1.0\n");
  git(upstream, ["add", "-A"]);
  git(upstream, ["commit", "-m", "Initial v1.0.0"]);
  git(upstream, ["tag", "v1.0.0"]);

  // Clone into buyer fork with remote named "upstream"
  git(fork, ["clone", "--origin", "upstream", upstream, "."]);

  // Buyer customizes protected app/ zones and adds custom app migration
  write(
    fork,
    "packages/contracts/src/app/modules.ts",
    "export default { preset: 'saas' };\n",
  );
  write(
    fork,
    "apps/server/src/app/index.ts",
    "// buyer custom hook\nexport default { hooks: { 'user.signed_up': [] } };\n",
  );
  write(
    fork,
    "packages/db/src/schema/app/index.ts",
    "export const projects = 'app.projects';\n",
  );
  write(
    fork,
    "packages/db/drizzle-app/0000_projects.sql",
    'CREATE TABLE "app"."projects" (id text PRIMARY KEY);\n',
  );
  write(
    fork,
    "apps/web/src/app/extensions.tsx",
    "export default { adminPages: [{ slug: 'projects' }] };\n",
  );
  git(fork, ["add", "-A"]);
  git(fork, ["commit", "-m", "Buyer custom app setup"]);

  // Upstream ships v1.1.0: Core fix, new Core SQL migration, upstream internal backlog edit,
  // AND an example comment edit inside protected apps/server/src/app/index.ts
  write(
    upstream,
    "apps/server/src/core.ts",
    "export const version = '1.1.0';\nexport const securityFix = true;\n",
  );
  write(
    upstream,
    "packages/db/drizzle/0001_security_patch.sql",
    "ALTER TABLE users ADD COLUMN locked boolean DEFAULT false;\n",
  );
  write(
    upstream,
    "apps/server/src/app/index.ts",
    "// updated upstream example — must NOT overwrite buyer fork!\nexport default {};\n",
  );
  write(
    upstream,
    "docs/BACKLOG.md",
    "# Upstream backlog v1.1\n- secret plan\n",
  );
  git(upstream, ["add", "-A"]);
  git(upstream, ["commit", "-m", "Release v1.1.0 security patch"]);
  git(upstream, ["tag", "v1.1.0"]);

  return { root, upstream, fork };
}

describe("Linear release upgrades (pnpm starter:upgrade, PRD 184)", () => {
  it("classifies protected buyer zones, upstream records, regenerated files, and Core accurately", () => {
    assert.equal(
      classifyPath("packages/contracts/src/app/modules.ts"),
      "protected",
    );
    assert.equal(
      classifyPath("packages/db/src/schema/app/projects.ts"),
      "protected",
    );
    assert.equal(
      classifyPath("packages/db/drizzle-app/0000_init.sql"),
      "protected",
    );
    assert.equal(classifyPath("apps/server/src/app/index.ts"), "protected");
    assert.equal(classifyPath("apps/web/src/app/extensions.tsx"), "protected");
    assert.equal(classifyPath("apps/web/src/app/blocks.tsx"), "protected");

    assert.equal(classifyPath("docs/BACKLOG.md"), "record");
    assert.equal(
      classifyPath("docs/prds/184-linear-release-upgrades.md"),
      "record",
    );
    assert.equal(classifyPath("CHANGELOG.md"), "record");

    assert.equal(
      classifyPath("apps/server/src/modules/docs/history.json"),
      "regenerated",
    );

    assert.equal(classifyPath("apps/server/src/app.ts"), "core");
    assert.equal(classifyPath("packages/db/drizzle/0191_core.sql"), "core");
  });

  it("reports clean Core Drift Report and upgrades cleanly with zero conflicts while protecting all buyer zones", () => {
    const { root, fork } = setupRepos();
    try {
      const originalHead = git(fork, ["rev-parse", "HEAD"]);

      // 1. Status & Core Drift Report
      const status = runUpgradeCli(fork, []);
      assert.equal(status.code, 0, status.err);
      assert.match(status.out, /Available upstream commits \(1\)/);
      assert.match(status.out, /\[v1\.1\.0\]/);
      assert.match(status.out, /Protected buyer app\/ files modified: 5/);
      assert.match(
        status.out,
        /Core files modified outside app\/:\s+0 \(clean fork!\)/,
      );

      // 2. Dry run changes nothing
      const dry = runUpgradeCli(fork, ["v1.1.0", "--dry-run"]);
      assert.equal(dry.code, 0, dry.err);
      assert.match(dry.out, /would create branch: upgrade\/v1\.1\.0/);
      assert.match(dry.out, /Core SQL migrations:\s+1/);
      assert.equal(git(fork, ["rev-parse", "HEAD"]), originalHead);

      // 3. Execute real linear upgrade to v1.1.0
      const up = runUpgradeCli(fork, ["v1.1.0"]);
      assert.equal(up.code, 0, up.err);
      assert.equal(
        git(fork, ["symbolic-ref", "--short", "HEAD"]),
        "upgrade/v1.1.0",
      );
      // Original main branch was never moved
      assert.equal(git(fork, ["rev-parse", "main"]), originalHead);

      // Core code & Core SQL migration arrived cleanly
      assert.match(read(fork, "apps/server/src/core.ts"), /securityFix = true/);
      assert.ok(
        existsSync(join(fork, "packages/db/drizzle/0001_security_patch.sql")),
      );

      // Every buyer-protected file remained 100% untouched
      assert.match(
        read(fork, "packages/contracts/src/app/modules.ts"),
        /preset: 'saas'/,
      );
      assert.match(
        read(fork, "apps/server/src/app/index.ts"),
        /buyer custom hook/,
      );
      assert.match(
        read(fork, "packages/db/src/schema/app/index.ts"),
        /app\.projects/,
      );
      assert.ok(
        existsSync(join(fork, "packages/db/drizzle-app/0000_projects.sql")),
      );
      assert.match(
        read(fork, "apps/web/src/app/extensions.tsx"),
        /slug: 'projects'/,
      );

      // Upstream internal backlog was NOT brought across
      assert.equal(read(fork, "docs/BACKLOG.md"), "# Upstream backlog v1.0\n");

      // Release record written cleanly
      const record = readReleaseRecord(fork);
      assert.equal(record?.version, "v1.1.0");
      assert.equal(record?.history.length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("handles Core conflicts cleanly with --abort and --continue", () => {
    const { root, fork } = setupRepos();
    try {
      // Buyer modifies a Core file that upstream also edited in v1.1.0
      write(
        fork,
        "apps/server/src/core.ts",
        "export const version = '1.0.0-custom';\n",
      );
      git(fork, ["add", "apps/server/src/core.ts"]);
      git(fork, ["commit", "-m", "Buyer Core edit"]);

      // Drift report flags the Core file
      const check = runUpgradeCli(fork, ["--check"]);
      assert.equal(check.code, 0);
      assert.match(check.out, /Core files modified outside app\/:\s+1/);
      assert.match(check.out, /apps\/server\/src\/core\.ts/);

      // Upgrade pauses cleanly on conflict
      const conflict = runUpgradeCli(fork, ["v1.1.0"]);
      assert.equal(conflict.code, 1);
      assert.match(conflict.err, /apps\/server\/src\/core\.ts/);
      assert.match(conflict.err, /--continue/);
      assert.match(conflict.err, /--abort/);

      // Abort returns cleanly to main and deletes upgrade branch
      const aborted = runUpgradeCli(fork, ["--abort"]);
      assert.equal(aborted.code, 0, aborted.err);
      assert.equal(git(fork, ["symbolic-ref", "--short", "HEAD"]), "main");

      // Retry upgrade, resolve conflict, and --continue
      const conflict2 = runUpgradeCli(fork, ["v1.1.0"]);
      assert.equal(conflict2.code, 1);

      write(
        fork,
        "apps/server/src/core.ts",
        "export const version = '1.1.0-custom';\nexport const securityFix = true;\n",
      );
      git(fork, ["add", "apps/server/src/core.ts"]);

      const continued = runUpgradeCli(fork, ["--continue"]);
      assert.equal(continued.code, 0, continued.err);
      assert.equal(readReleaseRecord(fork)?.version, "v1.1.0");
      assert.match(read(fork, "apps/server/src/core.ts"), /1\.1\.0-custom/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("detects base via tree-hash and upgrades cleanly for GitHub template copies with unrelated git history", () => {
    const { root, upstream } = setupRepos();
    const templateCopy = join(root, "template-copy");
    mkdirSync(templateCopy, { recursive: true });
    try {
      // Simulate GitHub "Use this template": fresh repo initialized from v1.0.0 files (unrelated commit SHA!)
      git(templateCopy, ["init", "-b", "main"]);
      const v1Files = git(upstream, ["ls-tree", "-r", "--name-only", "v1.0.0"])
        .split("\n")
        .filter(Boolean);
      for (const rel of v1Files) {
        const content = git(upstream, ["show", `v1.0.0:${rel}`]);
        write(templateCopy, rel, `${content}\n`);
      }
      // Match exact v1.0.0 tree bytes using git archive so tree hash matches 100%.
      rmSync(templateCopy, { recursive: true, force: true });
      mkdirSync(templateCopy, { recursive: true });
      const archive = spawnSync("git", ["archive", "v1.0.0"], {
        cwd: upstream,
        env: GIT_ENV,
      });
      assert.equal(archive.status, 0);
      const untar = spawnSync("tar", ["-x", "-C", templateCopy], {
        input: archive.stdout,
      });
      assert.equal(untar.status, 0);
      git(templateCopy, ["init", "-b", "main"]);
      git(templateCopy, ["add", "-A"]);
      git(templateCopy, ["commit", "-m", "Initial template copy"]);
      git(templateCopy, ["remote", "add", "upstream", upstream]);

      // Buyer customizes protected zone
      write(
        templateCopy,
        "packages/contracts/src/app/modules.ts",
        "export default { preset: 'minimal' };\n",
      );
      git(templateCopy, ["add", "-A"]);
      git(templateCopy, ["commit", "-m", "Buyer uses minimal preset"]);

      const check = runUpgradeCli(templateCopy, ["--check"]);
      assert.equal(check.code, 0, check.err);
      assert.match(check.out, /\[template-tree\]/);
      assert.match(check.out, /Core files modified outside app\/:\s+0/);

      const up = runUpgradeCli(templateCopy, ["v1.1.0"]);
      assert.equal(up.code, 0, up.err);
      assert.match(
        read(templateCopy, "apps/server/src/core.ts"),
        /securityFix = true/,
      );
      assert.match(
        read(templateCopy, "packages/contracts/src/app/modules.ts"),
        /preset: 'minimal'/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
