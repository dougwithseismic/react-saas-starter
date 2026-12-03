/*
 * pnpm design:main [ref]: builds main's web app (or any ref; origin/main by
 * default) for compare with main (PRD 110, part B), on this machine only.
 *
 * Checks the ref out into its own worktree under the repo's
 * node_modules/.cache/design-main, installs from the lockfile, and builds
 * the web app for the base the development server serves it from. The
 * working tree is never touched. Run it again to build a newer main.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  mainBuildBase,
  mainBuildCache,
} from "../src/modules/design/main-build.js";
import { sourceRepoRoot } from "../src/modules/design/source.js";

const root = sourceRepoRoot();
const cache = mainBuildCache(root);
const checkout = join(cache, "checkout");
const dist = join(cache, "dist");
const ref = process.argv[2] ?? "origin/main";

const run = (command: string, args: string[], cwd = root) =>
  execFileSync(command, args, { cwd, stdio: "inherit" });
const read = (command: string, args: string[], cwd = root) =>
  execFileSync(command, args, { cwd, encoding: "utf8" }).trim();

if (ref === "origin/main") {
  try {
    run("git", ["fetch", "--quiet", "origin", "main"]);
  } catch {
    console.warn("Couldn't fetch origin; building the main already here.");
  }
}
const sha = read("git", ["rev-parse", "--verify", `${ref}^{commit}`]);
mkdirSync(cache, { recursive: true });
if (existsSync(join(checkout, ".git")))
  run("git", ["checkout", "--quiet", "--force", "--detach", sha], checkout);
else {
  // A checkout left from a run that stopped, or one deleted by hand.
  run("git", ["worktree", "prune"]);
  run("git", ["worktree", "add", "--force", "--detach", checkout, sha]);
}
// The web app's local settings, so main builds against the same API.
for (const name of [".env", ".env.local"]) {
  const from = join(root, "apps/web", name);
  if (existsSync(from)) copyFileSync(from, join(checkout, "apps/web", name));
}
run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], checkout);
run(
  "pnpm",
  [
    "exec",
    "vite",
    "build",
    "--base",
    mainBuildBase,
    "--outDir",
    dist,
    "--emptyOutDir",
  ],
  join(checkout, "apps/web"),
);
writeFileSync(
  join(cache, "build.json"),
  `${JSON.stringify({ ref, sha, builtAt: new Date().toISOString() }, null, 2)}\n`,
);
console.log(
  `Built ${ref} (${sha.slice(0, 8)}). Admin → Design → a component → Compare with main.`,
);
