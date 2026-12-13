import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Git } from "./git.ts";

export const RELEASE_RECORD_PATH = ".starter/release.json";

export type UpgradeHistoryEntry = {
  from: string;
  to: string;
  version: string | null;
  upgradedAt: string;
  coreFilesChanged: number;
};

export type ReleaseRecord = {
  upstream: string;
  branch: string;
  base: string;
  version: string | null;
  upgradedAt: string;
  history: UpgradeHistoryEntry[];
};

export type UpgradeState = {
  originalBranch: string;
  originalSha: string;
  upgradeBranch: string;
  upstream: string;
  upstreamBranch: string;
  baseSha: string;
  targetRef: string;
  targetSha: string;
  version: string | null;
  coreFilesChanged: number;
  depsChanged: boolean;
  noVerify: boolean;
};

export function readReleaseRecord(cwd: string): ReleaseRecord | null {
  const file = join(cwd, RELEASE_RECORD_PATH);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as ReleaseRecord;
  } catch {
    return null;
  }
}

export function writeReleaseRecord(cwd: string, record: ReleaseRecord): void {
  const file = join(cwd, RELEASE_RECORD_PATH);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

export function stateFilePath(git: Git): string {
  return git.gitPath("starter-upgrade.json");
}

export function readUpgradeState(git: Git): UpgradeState | null {
  const file = stateFilePath(git);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as UpgradeState;
  } catch {
    return null;
  }
}

export function writeUpgradeState(git: Git, state: UpgradeState): void {
  const file = stateFilePath(git);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function clearUpgradeState(git: Git): void {
  const file = stateFilePath(git);
  if (existsSync(file)) rmSync(file, { force: true });
}
