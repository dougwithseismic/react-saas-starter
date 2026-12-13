/**
 * Path ownership rules for linear starter upgrades (PRD 184).
 *
 * Buyer-owned protected zones are NEVER overwritten by upstream upgrades.
 * Upstream internal planning records are NEVER brought into a buyer's fork.
 * Core migrations (`packages/db/drizzle/**`) come across directly because
 * buyer custom migrations live independently in `packages/db/drizzle-app/**`.
 */

export const protectedBuyerPaths = [
  "packages/contracts/src/app/",
  "packages/db/src/schema/app/",
  "packages/db/drizzle-app/",
  "apps/server/src/app/",
  "apps/web/src/app/blocks.tsx",
  "apps/web/src/app/extensions.tsx",
] as const;

export const upstreamInternalRecords = [
  "CHANGELOG.md",
  "docs/BACKLOG.md",
  "docs/DECISIONS.md",
  "docs/MARKET.md",
  "docs/market/",
  "docs/research/",
  "docs/parity/",
  "docs/prds/",
  ".starter/",
] as const;

export const regeneratedPaths = [
  "apps/server/src/modules/docs/history.json",
] as const;

export type PathClassification =
  | "protected"
  | "record"
  | "regenerated"
  | "core";

function matchesEntry(path: string, entry: string): boolean {
  return entry.endsWith("/") ? path.startsWith(entry) : path === entry;
}

export function isProtectedBuyerPath(path: string): boolean {
  return protectedBuyerPaths.some((entry) => matchesEntry(path, entry));
}

export function isUpstreamRecord(path: string): boolean {
  return upstreamInternalRecords.some((entry) => matchesEntry(path, entry));
}

export function isRegeneratedPath(path: string): boolean {
  return regeneratedPaths.some((entry) => matchesEntry(path, entry));
}

export function classifyPath(path: string): PathClassification {
  if (isProtectedBuyerPath(path)) return "protected";
  if (isUpstreamRecord(path)) return "record";
  if (isRegeneratedPath(path)) return "regenerated";
  return "core";
}

export function isExcludedFromUpgrade(path: string): boolean {
  return classifyPath(path) !== "core";
}

export function isDependencyFile(path: string): boolean {
  return (
    path === "pnpm-lock.yaml" ||
    path === "pnpm-workspace.yaml" ||
    path === "package.json" ||
    path.endsWith("/package.json")
  );
}
