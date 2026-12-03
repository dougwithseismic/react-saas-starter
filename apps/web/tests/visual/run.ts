/*
 * `pnpm test:visual` (PRD 108, part C2): lists the workshop's entries
 * under vitest (index.test.ts), then runs the visual spec in Playwright.
 *
 *   pnpm test:visual                  compare every state with its baseline
 *   pnpm test:visual --update         rewrite the baselines that changed
 *   pnpm test:visual -g ui:Button     any other argument goes to Playwright
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { visualIndexPath } from "./visual-index";

const web = join(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const update = args.includes("--update");
const rest = args.filter((arg) => arg !== "--update");

/** `pnpm exec <args>` in the web app, stopping the run if it fails. */
function exec(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync("pnpm", ["exec", ...args], {
    cwd: web,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

exec(["vitest", "run", "tests/visual/index.test.ts"], {
  VISUAL_INDEX: visualIndexPath,
});
exec([
  "playwright",
  "test",
  "--config",
  "playwright.visual.config.ts",
  ...(update ? ["--update-snapshots=changed"] : []),
  ...rest,
]);
