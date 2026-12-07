/*
 * A thin wrapper over the `git` command line, run in one repository. Every
 * call is synchronous: the take is a sequence of git steps, each depending on
 * the last.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

export type GitResult = {
  ok: boolean;
  status: number;
  stdout: string;
  stderr: string;
};

export type GitOptions = {
  input?: string;
  env?: Record<string, string>;
};

export class GitError extends Error {
  readonly result: GitResult;
  constructor(args: string[], result: GitResult) {
    const detail = (result.stderr || result.stdout).trim();
    super(`git ${args.join(" ")} failed${detail ? `:\n${detail}` : ""}`);
    this.result = result;
  }
}

export type Git = {
  root: string;
  /** Runs git and returns what happened, never throwing on a non-zero exit. */
  run(args: string[], options?: GitOptions): GitResult;
  /** Runs git and returns its trimmed output, throwing on a non-zero exit. */
  out(args: string[], options?: GitOptions): string;
  /** Lines of output, without empty ones. */
  lines(args: string[], options?: GitOptions): string[];
  /** A path inside the git directory (per worktree). */
  gitPath(name: string): string;
};

const maxBuffer = 1024 * 1024 * 1024;

export function gitAt(cwd: string): Git {
  const run = (args: string[], options: GitOptions = {}): GitResult => {
    const result = spawnSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer,
      input: options.input,
      env: { ...process.env, ...options.env },
    });
    if (result.error) throw result.error;
    return {
      ok: result.status === 0,
      status: result.status ?? 1,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
    };
  };
  const out = (args: string[], options?: GitOptions) => {
    const result = run(args, options);
    if (!result.ok) throw new GitError(args, result);
    return result.stdout.trim();
  };
  const git: Git = {
    root: cwd,
    run,
    out,
    lines: (args, options) =>
      out(args, options)
        .split("\n")
        .map((line) => line.trimEnd())
        .filter(Boolean),
    gitPath: (name) => {
      const path = out(["rev-parse", "--git-path", name]);
      return isAbsolute(path) ? path : join(cwd, path);
    },
  };
  return git;
}

/** The repository's top folder, or null outside a repository. */
export function findRoot(cwd: string) {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
  });
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

export function currentBranch(git: Git) {
  const result = git.run(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return result.ok ? result.stdout.trim() : null;
}

export function headSha(git: Git) {
  return git.out(["rev-parse", "HEAD"]);
}

/** The commit a revision names, or null when it names none. */
export function resolveCommit(git: Git, rev: string) {
  const result = git.run([
    "rev-parse",
    "--verify",
    "--quiet",
    `${rev}^{commit}`,
  ]);
  return result.ok ? result.stdout.trim() : null;
}

export function branchExists(git: Git, name: string) {
  return git.run(["show-ref", "--verify", "--quiet", `refs/heads/${name}`]).ok;
}

/** Changes in the working tree, untracked files included (ignored ones not). */
export function dirtyLines(git: Git) {
  return git.lines(["status", "--porcelain=v1", "--untracked-files=all"]);
}

/** A merge, rebase, cherry-pick or revert git itself has in progress. */
export function operationInProgress(git: Git) {
  const markers: [string, string][] = [
    ["MERGE_HEAD", "a merge"],
    ["CHERRY_PICK_HEAD", "a cherry-pick"],
    ["REVERT_HEAD", "a revert"],
    ["rebase-merge", "a rebase"],
    ["rebase-apply", "a rebase or git am"],
    ["sequencer", "a cherry-pick or revert"],
  ];
  for (const [name, label] of markers)
    if (existsSync(git.gitPath(name))) return label;
  return null;
}

/** Files git has left unmerged after a conflict. */
export function unmergedFiles(git: Git) {
  const files = new Set<string>();
  for (const line of git.lines(["ls-files", "--unmerged"])) {
    const path = line.split("\t")[1];
    if (path) files.add(path);
  }
  return [...files].sort();
}

/** Staged files that still hold conflict markers. */
export function filesWithMarkers(git: Git) {
  const result = git.run(["diff", "--cached", "--check"]);
  const files = new Set<string>();
  for (const line of result.stdout.split("\n")) {
    const match = /^(.+?):\d+: leftover conflict marker/.exec(line);
    if (match?.[1]) files.add(match[1]);
  }
  return [...files].sort();
}

export function nothingStaged(git: Git) {
  return git.run(["diff", "--cached", "--quiet"]).ok;
}
