/*
 * The public changelog: CHANGELOG.md at the repo root, the same file the team
 * writes with each change. It's read once and kept, or on every request in
 * development so an edit shows on the next page load.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Changelog, parseChangelog } from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";

/** CHANGELOG.md above the server's own folder or the working directory. */
export function findChangelogFile(given?: string) {
  if (given) return resolve(given);
  const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (let depth = 0; depth < 8; depth += 1) {
      const candidate = join(dir, "CHANGELOG.md");
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export type ChangelogOptions = {
  /** The file to read; null reads nothing. Unset, it's looked for. */
  file?: string | null;
  reload?: boolean;
  logger?: Logger;
};

export function createChangelog(options: ChangelogOptions = {}) {
  const file =
    options.file === null ? null : findChangelogFile(options.file ?? undefined);
  let cache: Promise<Changelog> | null = null;
  let warned = false;

  async function load(): Promise<Changelog> {
    if (!file || !existsSync(file)) {
      if (!warned) {
        options.logger?.warn(
          { file },
          "CHANGELOG.md not found; the changelog page will be empty",
        );
        warned = true;
      }
      return { days: [] };
    }
    return parseChangelog(await readFile(file, "utf8"));
  }

  return {
    get(): Promise<Changelog> {
      if (options.reload) return load();
      cache ??= load().catch((error) => {
        cache = null;
        throw error;
      });
      return cache;
    },
  };
}
export type ChangelogService = ReturnType<typeof createChangelog>;
