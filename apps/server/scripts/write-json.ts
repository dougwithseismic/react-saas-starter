import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

/**
 * Writes a generated JSON file in the repository's own format, so a run
 * with nothing new changes nothing.
 */
export function writeFormattedJson(root: string, out: string, value: unknown) {
  writeFileSync(out, `${JSON.stringify(value, null, 2)}\n`);
  execFileSync("pnpm", ["exec", "biome", "format", "--write", out], {
    cwd: root,
    stdio: "ignore",
  });
}
