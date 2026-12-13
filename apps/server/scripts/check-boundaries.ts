import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  modulePresets,
  optionalModuleCatalogue,
  optionalModuleIds,
} from "@repo/contracts";
import { appTables, validateAppTables } from "@repo/db";

/**
 * Automated forkable-platform boundary guard (PRD 183).
 *
 * Runs as part of `pnpm verify` to verify:
 * 1. Every table in `packages/db/src/schema/app/` lives in PostgreSQL `app`
 *    schema (`appSchema.table(...)`), never colliding with Core `public` tables.
 * 2. The optional module dependency graph (`optionalModuleCatalogue`) has no
 *    unknown prerequisites, no cycles, and valid presets.
 * 3. Core code never imports deep internals from buyer `app/` zones outside
 *    the documented integration entry points.
 */

const rootDir = resolve(import.meta.dirname, "../../..");

const ALLOWED_BUYER_ENTRYPOINTS = new Set([
  "apps/server/src/app/index",
  "packages/contracts/src/app/blocks",
  "packages/contracts/src/app/modules",
  "packages/db/src/schema/app/index",
  "packages/db/src/schema/app/schema",
  "apps/web/src/app/blocks",
  "apps/web/src/app/extensions",
  "apps/web/src/app/router",
  "apps/web/src/app/styles.css",
]);

const BUYER_ZONE_DIRS = [
  "apps/server/src/app/",
  "packages/contracts/src/app/",
  "packages/db/src/schema/app/",
  "apps/web/src/app/",
];

const SCAN_ROOTS = [
  "apps/server/src",
  "apps/web/src",
  "packages/contracts/src",
  "packages/db/src",
];

function walkTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walkTsFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry)) acc.push(full);
  }
  return acc;
}

function isInsideBuyerZone(relPosix: string): boolean {
  return BUYER_ZONE_DIRS.some((prefix) => relPosix.startsWith(prefix));
}

function stripJsExt(specifier: string): string {
  return specifier.replace(/\.(js|jsx|ts|tsx|mjs|cjs)$/, "");
}

export function checkModuleGraph(): string[] {
  const violations: string[] = [];
  const validIds = new Set<string>(optionalModuleIds);
  const byId = new Map(optionalModuleCatalogue.map((m) => [m.id, m]));

  for (const mod of optionalModuleCatalogue) {
    for (const dep of mod.dependsOn) {
      if (!validIds.has(dep)) {
        violations.push(
          `Optional module "${mod.id}" declares unknown dependency "${dep}".`,
        );
      }
    }
  }

  // DFS cycle detection
  const state = new Map<string, "visiting" | "visited">();
  function dfs(id: string, stack: string[]) {
    state.set(id, "visiting");
    const mod = byId.get(id as (typeof optionalModuleIds)[number]);
    for (const dep of mod?.dependsOn ?? []) {
      const s = state.get(dep);
      if (s === "visiting") {
        violations.push(
          `Cycle detected in optional module dependencies: ${[...stack, dep].join(" -> ")}.`,
        );
      } else if (!s) {
        dfs(dep, [...stack, dep]);
      }
    }
    state.set(id, "visited");
  }
  for (const id of optionalModuleIds) {
    if (!state.has(id)) dfs(id, [id]);
  }

  for (const [presetName, preset] of Object.entries(modulePresets)) {
    for (const id of preset.modules) {
      if (!validIds.has(id)) {
        violations.push(
          `Preset "${presetName}" references unknown optional module "${id}".`,
        );
      }
    }
  }

  return violations;
}

export function checkImportBoundaries(baseDir = rootDir): string[] {
  const violations: string[] = [];
  const importPattern =
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g;

  for (const scanRoot of SCAN_ROOTS) {
    const absRoot = join(baseDir, scanRoot);
    for (const file of walkTsFiles(absRoot)) {
      const relFile = relative(baseDir, file).split("\\").join("/");
      if (isInsideBuyerZone(relFile)) continue;

      const source = readFileSync(file, "utf8");
      importPattern.lastIndex = 0;
      let match = importPattern.exec(source);
      while (match) {
        const rawSpec = match[1];
        if (rawSpec) {
          const resolved = resolve(file, "..", rawSpec);
          const relTarget = relative(baseDir, resolved).split("\\").join("/");
          const normalized = stripJsExt(relTarget);
          if (
            isInsideBuyerZone(relTarget) &&
            !ALLOWED_BUYER_ENTRYPOINTS.has(normalized) &&
            !ALLOWED_BUYER_ENTRYPOINTS.has(relTarget)
          ) {
            violations.push(
              `Boundary violation: Core file "${relFile}" imports buyer internal "${relTarget}". Core may only import documented app/ entry points.`,
            );
          }
        }
        match = importPattern.exec(source);
      }
    }
  }

  return violations;
}

export function runAllBoundaryChecks(baseDir = rootDir) {
  return [
    ...validateAppTables(appTables as Record<string, unknown>),
    ...checkModuleGraph(),
    ...checkImportBoundaries(baseDir),
  ];
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);

if (invokedDirectly) {
  const violations = runAllBoundaryChecks();
  if (violations.length > 0) {
    console.error("Platform boundary checks failed:");
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log(
    `Platform boundaries OK (${optionalModuleIds.length} optional modules, app schema isolated, Core->app/ imports clean).`,
  );
}
