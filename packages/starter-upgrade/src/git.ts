import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

export type GitResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type Git = {
  cwd: string;
  run: (
    args: string[],
    options?: { input?: string | Buffer; env?: Record<string, string> },
  ) => GitResult;
  must: (
    args: string[],
    options?: { input?: string | Buffer; env?: Record<string, string> },
  ) => string;
  ok: (args: string[]) => boolean;
  gitPath: (name: string) => string;
  isClean: () => boolean;
  hasInProgressGitOp: () => boolean;
  currentBranch: () => string;
  revParse: (ref: string) => string | null;
};

export function createGit(cwd: string): Git {
  const run: Git["run"] = (args, options = {}) => {
    const res = spawnSync("git", args, {
      cwd,
      input: options.input,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });
    return {
      code: res.status ?? 1,
      stdout: res.stdout ?? "",
      stderr: res.stderr ?? "",
    };
  };

  const must: Git["must"] = (args, options) => {
    const res = run(args, options);
    if (res.code !== 0) {
      throw new Error(
        `git ${args.join(" ")} failed (exit ${res.code}): ${(res.stderr || res.stdout).trim()}`,
      );
    }
    return res.stdout;
  };

  const ok: Git["ok"] = (args) => run(args).code === 0;

  const gitPath: Git["gitPath"] = (name) => {
    const raw = must(["rev-parse", "--git-path", name]).trim();
    return isAbsolute(raw) ? raw : resolve(cwd, raw);
  };

  const isClean = () =>
    must(["status", "--porcelain", "--untracked-files=all"]).trim() === "";

  const hasInProgressGitOp = () =>
    existsSync(gitPath("MERGE_HEAD")) ||
    existsSync(gitPath("CHERRY_PICK_HEAD")) ||
    existsSync(gitPath("REBASE_HEAD")) ||
    existsSync(gitPath("rebase-merge")) ||
    existsSync(gitPath("rebase-apply"));

  const currentBranch = () => {
    const name = run(["symbolic-ref", "--short", "HEAD"]);
    return name.code === 0 ? name.stdout.trim() : "HEAD";
  };

  const revParse: Git["revParse"] = (ref) => {
    const res = run(["rev-parse", "--verify", `${ref}^{commit}`]);
    return res.code === 0 ? res.stdout.trim() : null;
  };

  return {
    cwd,
    run,
    must,
    ok,
    gitPath,
    isClean,
    hasInProgressGitOp,
    currentBranch,
    revParse,
  };
}
