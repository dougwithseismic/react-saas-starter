/*
 * Two files: the record of what a copy has taken (`.starter/taken.json`,
 * committed), and the state of a take in progress (in the git directory, so
 * it never shows in the working tree).
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Git } from "./git.ts";
import type { MigrationOutcome } from "./migrations.ts";
import type { Upstream } from "./upstream.ts";

export const recordPath = ".starter/taken.json";

export type TakenEntry = {
  /** The upstream commit. */
  commit: string;
  prd: number | null;
  pr: number | null;
  subject: string;
  takenOn: string;
  /** Upstream's migration and the copy's, such as "0142_reviews → 0007_reviews". */
  migrations?: string[];
};

export type TakenRecord = {
  upstream?: string;
  /** The upstream commit the copy started from. */
  base?: string;
  taken: TakenEntry[];
};

export function readRecord(root: string): TakenRecord {
  const path = join(root, recordPath);
  if (!existsSync(path)) return { taken: [] };
  try {
    const record = JSON.parse(
      readFileSync(path, "utf8"),
    ) as Partial<TakenRecord>;
    return {
      ...record,
      taken: Array.isArray(record.taken) ? record.taken : [],
    };
  } catch {
    throw new Error(
      `${recordPath} isn't valid JSON: fix or remove it, then run this again.`,
    );
  }
}

export function writeRecord(root: string, record: TakenRecord) {
  const path = join(root, recordPath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
}

export type Target =
  | { kind: "prd"; prd: number }
  | { kind: "pr"; pr: number }
  | { kind: "commit"; sha: string };

export type TakeResult = {
  sha: string;
  subject: string;
  prd: number | null;
  pr: number | null;
  outcome: "taken" | "present";
  commit?: string;
  migration?: MigrationOutcome;
};

export type TakeState = {
  version: 1;
  label: string;
  title: string;
  target: Target;
  original: { branch: string | null; sha: string };
  branch: string;
  upstream: Upstream & { sha: string };
  base: string;
  baseHow: string;
  /** Upstream commits to take, in order. */
  changes: string[];
  skipped: { sha: string; subject: string; why: string }[];
  index: number;
  /**
   * Where the current change is: being picked, stopped for the person to
   * resolve (a conflict, or a failed db:generate), or stopped for them to
   * review its regenerated migration.
   */
  step: "pick" | "resolve" | "review";
  /** HEAD before the current change. */
  head: string;
  /** The current change's regenerated migration, once made. */
  migration?: MigrationOutcome;
  results: TakeResult[];
  noVerify: boolean;
};

export function statePath(git: Git) {
  return git.gitPath("starter-take.json");
}

export function readState(git: Git): TakeState | null {
  const path = statePath(git);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as TakeState;
}

export function writeState(git: Git, state: TakeState) {
  writeFileSync(statePath(git), `${JSON.stringify(state, null, 2)}\n`);
}

export function clearState(git: Git) {
  rmSync(statePath(git), { force: true });
}
