import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type TaskResult = {
  ok: boolean;
  output: string;
};

export type UpgradeTasks = {
  install: (cwd: string, lockfileOnly?: boolean) => TaskResult;
  runScriptIfPresent: (cwd: string, script: string) => TaskResult | null;
  verify: (cwd: string) => TaskResult;
};

function runPnpm(cwd: string, args: string[]): TaskResult {
  const res = spawnSync("pnpm", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    ok: (res.status ?? 1) === 0,
    output: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim(),
  };
}

function hasScript(cwd: string, script: string): boolean {
  const pkgPath = join(cwd, "package.json");
  if (!existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      scripts?: Record<string, string>;
    };
    return typeof pkg.scripts?.[script] === "string";
  } catch {
    return false;
  }
}

export const defaultTasks: UpgradeTasks = {
  install(cwd, lockfileOnly = false) {
    return runPnpm(
      cwd,
      lockfileOnly ? ["install", "--lockfile-only"] : ["install"],
    );
  },
  runScriptIfPresent(cwd, script) {
    if (!hasScript(cwd, script)) return null;
    return runPnpm(cwd, ["run", script]);
  },
  verify(cwd) {
    return runPnpm(cwd, ["verify"]);
  },
};
