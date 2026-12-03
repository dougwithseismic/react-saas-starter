/*
 * The design manifest (PRD 107) as the server serves it. The server build
 * writes dist/design-manifest.json (scripts/design-manifest.ts); production
 * reads it once and keeps it. In development the script runs again, in a
 * child process, whenever the web app, the UI kit or the contracts have
 * changed since the file was written, so a new component shows without a
 * restart. The file holds paths and line numbers, never source code.
 */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type DesignManifest, designManifestSchema } from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const fileName = "design-manifest.json";

/** design-manifest.json in or above the server's folder (or its dist), or the working directory. */
export function findDesignManifest(given?: string) {
  if (given) return resolve(given);
  for (const start of [here, process.cwd()]) {
    let dir = start;
    for (let depth = 0; depth < 6; depth += 1) {
      for (const candidate of [
        join(dir, fileName),
        join(dir, "dist", fileName),
      ])
        if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export type DesignManifestOptions = {
  /** The file to read. Unset, it's looked for. */
  file?: string;
  /** Rebuild it when the code changes (development only). */
  rebuild?: boolean;
  logger?: Logger;
};

/** The newest change under the folders the manifest is read from. */
function newestChange(dirs: string[]) {
  let newest = 0;
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile() || !/\.(tsx?|json)$/.test(entry.name)) continue;
      // An agent's variant files (PRD 109, part B) aren't read into it.
      if (entry.parentPath.endsWith(".variants")) continue;
      const path = join(entry.parentPath, entry.name);
      if (path.includes(`node_modules`)) continue;
      newest = Math.max(newest, statSync(path).mtimeMs);
    }
  }
  return newest;
}

export function createDesignManifest(options: DesignManifestOptions = {}) {
  // In development, from apps/server/src/modules/design.
  const serverDir = resolve(here, "../../..");
  const script = join(serverDir, "scripts", "design-manifest.ts");
  const rebuild = Boolean(options.rebuild) && existsSync(script);
  const file =
    findDesignManifest(options.file) ??
    (rebuild ? join(serverDir, "dist", fileName) : null);
  const repo = resolve(serverDir, "../..");
  const sources = [
    join(repo, "apps/web/src"),
    join(repo, "packages/ui/src"),
    join(repo, "packages/contracts/src"),
  ];

  let cache: { mtime: number; manifest: DesignManifest } | null = null;
  let building: Promise<void> | null = null;
  let checkedAt = 0;

  async function build() {
    if (!file) return;
    building ??= run(
      process.execPath,
      ["--import", "tsx", script, "--out", file],
      { cwd: serverDir, timeout: 120_000 },
    )
      .then(() => undefined)
      .catch((error: unknown) => {
        options.logger?.warn(
          { err: error },
          "Couldn't rebuild the design manifest",
        );
      })
      .finally(() => {
        building = null;
      });
    await building;
  }

  async function fresh() {
    if (!rebuild || !file) return;
    // Walking the folders takes a few milliseconds; once a second is plenty.
    if (Date.now() - checkedAt < 1000 && existsSync(file)) return;
    checkedAt = Date.now();
    const written = existsSync(file) ? statSync(file).mtimeMs : 0;
    if (written === 0 || newestChange(sources) > written) await build();
  }

  return {
    /** Where the manifest is read from; null when there's none to read. */
    file,
    /** The manifest, or null when it hasn't been built. */
    async get(): Promise<DesignManifest | null> {
      await fresh();
      if (!file || !existsSync(file)) return null;
      const mtime = statSync(file).mtimeMs;
      if (cache?.mtime === mtime) return cache.manifest;
      const manifest = designManifestSchema.parse(
        JSON.parse(await readFile(file, "utf8")),
      );
      cache = { mtime, manifest };
      return manifest;
    },
  };
}
export type DesignManifestSource = ReturnType<typeof createDesignManifest>;
