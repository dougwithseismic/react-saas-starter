import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "./git.ts";
import {
  classifyPath,
  isDependencyFile,
  isExcludedFromUpgrade,
} from "./paths.ts";
import {
  clearUpgradeState,
  RELEASE_RECORD_PATH,
  readReleaseRecord,
  readUpgradeState,
  type UpgradeState,
  writeReleaseRecord,
  writeUpgradeState,
} from "./record.ts";
import type { UpgradeTasks } from "./tasks.ts";

export type UpgradePlan = {
  upgradeBranch: string;
  baseSha: string;
  targetRef: string;
  targetSha: string;
  version: string | null;
  coreFiles: string[];
  coreMigrations: string[];
  excludedProtected: string[];
  excludedRecords: string[];
  depsChanged: boolean;
};

export type Io = {
  out: (line: string) => void;
  err: (line: string) => void;
};

function sanitizeBranchSlug(ref: string): string {
  return ref
    .replace(/^refs\/(heads|tags|remotes)\//, "")
    .replace(/[^a-zA-Z0-9._/-]+/g, "-")
    .replace(/\//g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Computes which files change between `baseSha..targetSha` and classifies them
 * into Core files that come across vs. protected buyer zones & upstream records
 * that are excluded.
 */
export function buildUpgradePlan(
  git: Git,
  baseSha: string,
  targetRef: string,
  targetSha: string,
  version: string | null,
): UpgradePlan {
  const raw = git.must(["diff", "--name-only", baseSha, targetSha]).trim();
  const files = raw ? raw.split("\n").filter(Boolean) : [];

  const coreFiles: string[] = [];
  const coreMigrations: string[] = [];
  const excludedProtected: string[] = [];
  const excludedRecords: string[] = [];
  let depsChanged = false;

  for (const file of files) {
    const kind = classifyPath(file);
    if (kind === "protected") {
      excludedProtected.push(file);
      continue;
    }
    if (kind === "record" || kind === "regenerated") {
      excludedRecords.push(file);
      continue;
    }
    coreFiles.push(file);
    if (file.startsWith("packages/db/drizzle/") && file.endsWith(".sql")) {
      coreMigrations.push(file);
    }
    if (isDependencyFile(file)) depsChanged = true;
  }

  const label =
    version ?? (sanitizeBranchSlug(targetRef) || targetSha.slice(0, 8));
  return {
    upgradeBranch: `upgrade/${sanitizeBranchSlug(label)}`,
    baseSha,
    targetRef,
    targetSha,
    version,
    coreFiles: coreFiles.sort(),
    coreMigrations: coreMigrations.sort(),
    excludedProtected: excludedProtected.sort(),
    excludedRecords: excludedRecords.sort(),
    depsChanged,
  };
}

/**
 * Builds a filtered binary patch from `baseSha..targetSha` containing ONLY
 * Core files (never touching buyer-protected `app/` zones or upstream records).
 */
function buildFilteredPatch(
  git: Git,
  baseSha: string,
  targetSha: string,
  coreFiles: readonly string[],
): string {
  if (coreFiles.length === 0) return "";
  return git.must([
    "diff",
    "--binary",
    "--full-index",
    baseSha,
    targetSha,
    "--",
    ...coreFiles,
  ]);
}

function unmergedFiles(git: Git): string[] {
  const raw = git.must(["diff", "--name-only", "--diff-filter=U"]).trim();
  return raw ? raw.split("\n").filter(Boolean) : [];
}

function hasConflictMarkers(cwd: string, files: readonly string[]): string[] {
  const found: string[] = [];
  const marker = /^(<<<<<<< |=======$|>>>>>>> )/m;
  for (const file of files) {
    const full = join(cwd, file);
    if (!existsSync(full)) continue;
    try {
      const content = readFileSync(full, "utf8");
      if (marker.test(content)) found.push(file);
    } catch {
      // Binary file; skip text scan.
    }
  }
  return found;
}

function finishUpgrade(
  git: Git,
  state: UpgradeState,
  tasks: UpgradeTasks,
  io: Io,
): number {
  // Stage everything resolved and commit the Core upgrade if there are changes.
  git.must(["add", "-A"]);
  const staged = git.must(["diff", "--cached", "--name-only"]).trim();
  if (staged) {
    const label = state.version ?? state.targetRef;
    git.must([
      "commit",
      "--no-verify",
      "-m",
      `Upgrade starter Core to ${label} (${state.targetSha.slice(0, 9)})`,
    ]);
  }

  if (state.depsChanged) {
    io.out("Installing updated dependencies with pnpm install...");
    const install = tasks.install(git.cwd, false);
    if (!install.ok) {
      io.err(`pnpm install failed:\n${install.output}`);
      return 1;
    }
  }

  const docs = tasks.runScriptIfPresent(git.cwd, "docs:history");
  if (docs && !docs.ok) {
    io.err(`pnpm docs:history failed:\n${docs.output}`);
    return 1;
  }

  const now = new Date().toISOString();
  const prev = readReleaseRecord(git.cwd);
  const nextHistory = [
    ...(prev?.history ?? []),
    {
      from: state.baseSha,
      to: state.targetSha,
      version: state.version,
      upgradedAt: now,
      coreFilesChanged: state.coreFilesChanged,
    },
  ];
  writeReleaseRecord(git.cwd, {
    upstream: state.upstream,
    branch: state.upstreamBranch,
    base: state.targetSha,
    version: state.version,
    upgradedAt: now,
    history: nextHistory,
  });

  git.must(["add", RELEASE_RECORD_PATH]);
  // Include regenerated docs/history.json or updated lockfile if dirty.
  const extras = git
    .must(["status", "--porcelain"])
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).trim());
  for (const extra of extras) {
    if (
      extra === "pnpm-lock.yaml" ||
      extra === "apps/server/src/modules/docs/history.json"
    ) {
      git.must(["add", extra]);
    }
  }

  if (git.must(["diff", "--cached", "--name-only"]).trim()) {
    const label = state.version ?? state.targetSha.slice(0, 9);
    git.must([
      "commit",
      "--no-verify",
      "-m",
      `Record starter upgrade to ${label}`,
    ]);
  }

  clearUpgradeState(git);

  if (!state.noVerify) {
    io.out("Running pnpm verify...");
    const verified = tasks.verify(git.cwd);
    if (!verified.ok) {
      io.err(
        `Upgrade landed on ${state.upgradeBranch}, but pnpm verify failed:\n${verified.output}`,
      );
      return 1;
    }
  }

  const label = state.version ?? state.targetSha.slice(0, 9);
  io.out("");
  io.out(`Upgraded starter Core to ${label} on branch ${state.upgradeBranch}.`);
  io.out(
    `Your original branch (${state.originalBranch}) was not moved. Review and merge when ready:`,
  );
  io.out(
    `  git checkout ${state.originalBranch} && git merge ${state.upgradeBranch}`,
  );
  return 0;
}

export function runUpgrade(
  git: Git,
  plan: UpgradePlan,
  meta: {
    upstream: string;
    upstreamBranch: string;
    noVerify: boolean;
  },
  tasks: UpgradeTasks,
  io: Io,
): number {
  const existing = readUpgradeState(git);
  if (existing) {
    io.err(
      `An upgrade to ${existing.targetRef} is already in progress on ${existing.upgradeBranch}. Run pnpm starter:upgrade --continue or --abort first.`,
    );
    return 1;
  }

  if (!git.isClean()) {
    io.err(
      "Working tree has uncommitted or untracked changes. Commit or stash them before upgrading.",
    );
    return 1;
  }

  if (git.hasInProgressGitOp()) {
    io.err(
      "A git merge, rebase, or cherry-pick is already in progress. Finish or abort it first.",
    );
    return 1;
  }

  if (plan.coreFiles.length === 0) {
    io.out("Core is already up to date with the selected upstream target.");
    return 0;
  }

  if (git.revParse(plan.upgradeBranch)) {
    io.err(
      `Branch "${plan.upgradeBranch}" already exists. Delete it or pick another target before retrying.`,
    );
    return 1;
  }

  const originalBranch = git.currentBranch();
  const originalSha = git.must(["rev-parse", "HEAD"]).trim();

  // Safety invariant: double-check no protected buyer path slipped into coreFiles.
  const leaked = plan.coreFiles.filter((file) => isExcludedFromUpgrade(file));
  if (leaked.length > 0) {
    throw new Error(
      `Internal error: excluded paths appeared in upgrade set: ${leaked.join(", ")}`,
    );
  }

  const state: UpgradeState = {
    originalBranch,
    originalSha,
    upgradeBranch: plan.upgradeBranch,
    upstream: meta.upstream,
    upstreamBranch: meta.upstreamBranch,
    baseSha: plan.baseSha,
    targetRef: plan.targetRef,
    targetSha: plan.targetSha,
    version: plan.version,
    coreFilesChanged: plan.coreFiles.length,
    depsChanged: plan.depsChanged,
    noVerify: meta.noVerify,
  };

  git.must(["checkout", "-b", plan.upgradeBranch]);
  writeUpgradeState(git, state);

  const patch = buildFilteredPatch(
    git,
    plan.baseSha,
    plan.targetSha,
    plan.coreFiles,
  );
  const applied = git.run(["apply", "--3way", "--index"], { input: patch });

  if (applied.code !== 0) {
    const conflicts = unmergedFiles(git);
    // If pnpm-lock.yaml is the sole conflict, resolve automatically via pnpm install --lockfile-only.
    if (conflicts.length === 1 && conflicts[0] === "pnpm-lock.yaml") {
      git.must(["checkout", "--ours", "--", "pnpm-lock.yaml"]);
      git.must(["add", "pnpm-lock.yaml"]);
      const regen = tasks.install(git.cwd, true);
      if (regen.ok) {
        git.must(["add", "pnpm-lock.yaml"]);
        return finishUpgrade(git, state, tasks, io);
      }
    }

    io.err(
      `Upgrade paused on ${plan.upgradeBranch} because ${conflicts.length || "some"} Core file(s) conflict with your local edits:`,
    );
    for (const file of conflicts) io.err(`  - ${file}`);
    if (conflicts.length === 0 && (applied.stderr || applied.stdout).trim()) {
      io.err((applied.stderr || applied.stdout).trim());
    }
    io.err("");
    io.err("Resolve the conflicts, then run:");
    io.err("  git add <resolved files>");
    io.err("  pnpm starter:upgrade --continue");
    io.err("Or cancel the upgrade and return to your branch:");
    io.err("  pnpm starter:upgrade --abort");
    return 1;
  }

  return finishUpgrade(git, state, tasks, io);
}

export function continueUpgrade(git: Git, tasks: UpgradeTasks, io: Io): number {
  const state = readUpgradeState(git);
  if (!state) {
    io.err("No starter upgrade is currently in progress.");
    return 1;
  }

  const branch = git.currentBranch();
  if (branch !== state.upgradeBranch) {
    io.err(
      `The upgrade is on branch ${state.upgradeBranch}. Switch to it first: git checkout ${state.upgradeBranch}`,
    );
    return 1;
  }

  const unmerged = unmergedFiles(git);
  if (unmerged.length > 0) {
    io.err("Unresolved conflicts remain:");
    for (const file of unmerged) io.err(`  - ${file}`);
    io.err("Resolve them, run git add, then pnpm starter:upgrade --continue.");
    return 1;
  }

  const changed = git
    .must(["status", "--porcelain"])
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).trim());
  const markers = hasConflictMarkers(git.cwd, changed);
  if (markers.length > 0) {
    io.err("Conflict markers (<<<<<<< / >>>>>>>) remain in:");
    for (const file of markers) io.err(`  - ${file}`);
    return 1;
  }

  return finishUpgrade(git, state, tasks, io);
}

export function abortUpgrade(git: Git, io: Io): number {
  const state = readUpgradeState(git);
  if (!state) {
    io.err("No starter upgrade is currently in progress.");
    return 1;
  }

  git.must(["reset", "--hard", "HEAD"]);
  git.must(["clean", "-fd"]);
  git.must(["checkout", state.originalBranch]);
  if (git.revParse(state.upgradeBranch)) {
    git.must(["branch", "-D", state.upgradeBranch]);
  }
  clearUpgradeState(git);

  // Clean up any leftover temp files if present.
  const indexPath = git.gitPath("starter-upgrade.index");
  if (existsSync(indexPath)) rmSync(indexPath, { force: true });

  io.out(
    `Aborted upgrade. Returned to ${state.originalBranch} (${state.originalSha.slice(0, 9)}) and deleted ${state.upgradeBranch}.`,
  );
  return 0;
}
