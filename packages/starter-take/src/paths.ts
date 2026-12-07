/*
 * Which upstream files a take never copies as they are. The copy keeps its
 * own version of each; migrations and the docs history are made again from
 * the copy's own code.
 */

/** Drizzle's output folder (`out` in packages/db/drizzle.config.ts). */
export const migrationsDir = "packages/db/drizzle";
export const journalPath = `${migrationsDir}/meta/_journal.json`;

/** Generated files, rebuilt by a root script after the commits are in. */
export const regenerated = [
  { path: "apps/server/src/modules/docs/history.json", script: "docs:history" },
] as const;

/** Upstream's own plans and records: they describe the starter, not a copy. */
export const upstreamRecords = [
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

/** Files whose change means `pnpm install` should run. */
export function isDependencyFile(path: string) {
  return (
    path === "pnpm-lock.yaml" ||
    path === "pnpm-workspace.yaml" ||
    path === "package.json" ||
    path.endsWith("/package.json")
  );
}

export type LeftOut = "migration" | "regenerated" | "record";

export function leftOut(path: string): LeftOut | null {
  if (path.startsWith(`${migrationsDir}/`)) return "migration";
  if (regenerated.some((file) => file.path === path)) return "regenerated";
  if (
    upstreamRecords.some((record) =>
      record.endsWith("/") ? path.startsWith(record) : path === record,
    )
  )
    return "record";
  return null;
}

/** A migration's SQL file, directly in the migrations folder. */
export function migrationTag(path: string) {
  const match = new RegExp(`^${migrationsDir}/([^/]+)\\.sql$`).exec(path);
  return match?.[1] ?? null;
}
