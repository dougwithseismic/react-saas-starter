import type { Git } from "./git.ts";
import { classifyPath } from "./paths.ts";
import { readReleaseRecord } from "./record.ts";

export const DEFAULT_UPSTREAM_URL =
  "https://github.com/dougwithseismic/react-saas-starter.git";

export type UpstreamCommit = {
  sha: string;
  shortSha: string;
  date: string;
  subject: string;
  tag: string | null;
};

export type DriftReport = {
  protectedFiles: string[];
  coreFiles: string[];
  recordFiles: string[];
};

export type ResolvedBase = {
  sha: string;
  source: "flag" | "record" | "merge-base" | "template-tree";
};

export function resolveRemoteUrl(git: Git, remote: string): string | null {
  const res = git.run(["remote", "get-url", remote]);
  return res.code === 0 ? res.stdout.trim() : null;
}

export function fetchUpstream(
  git: Git,
  remote: string,
  branch: string,
): { targetRef: string; remoteUrl: string } {
  const existingUrl = resolveRemoteUrl(git, remote);
  const isUrl =
    remote.includes("://") || remote.startsWith("/") || remote.startsWith(".");
  const remoteUrl = existingUrl ?? (isUrl ? remote : "");
  if (!remoteUrl) {
    throw new Error(
      `No git remote named "${remote}". Add it first:\n  git remote add ${remote} ${DEFAULT_UPSTREAM_URL}`,
    );
  }
  git.must(["fetch", "--tags", remote, branch]);
  const targetRef = existingUrl ? `${remote}/${branch}` : "FETCH_HEAD";
  return { targetRef, remoteUrl };
}

/**
 * Resolves the upstream base commit this fork started from or last upgraded to:
 * 1. Explicit `--base <ref>`
 * 2. `.starter/release.json` `base`
 * 3. `git merge-base HEAD <targetSha>` (normal clone or fork)
 * 4. Upstream commit with identical tree hash to this repo's root commit
 *    (GitHub "Use this template" copy with unrelated history)
 */
export function resolveBase(
  git: Git,
  targetSha: string,
  explicitBase?: string,
): ResolvedBase {
  if (explicitBase) {
    const sha = git.revParse(explicitBase);
    if (!sha) throw new Error(`Unknown --base commit "${explicitBase}".`);
    return { sha, source: "flag" };
  }

  const record = readReleaseRecord(git.cwd);
  if (record?.base) {
    const sha = git.revParse(record.base);
    if (sha) return { sha, source: "record" };
  }

  const mergeBase = git.run(["merge-base", "HEAD", targetSha]);
  if (mergeBase.code === 0 && mergeBase.stdout.trim()) {
    return { sha: mergeBase.stdout.trim(), source: "merge-base" };
  }

  // Template copy fallback: match the fork's root commit tree against upstream history.
  const roots = git
    .must(["rev-list", "--max-parents=0", "HEAD"])
    .trim()
    .split("\n")
    .filter(Boolean);
  const rootCommit = roots[0];
  if (rootCommit) {
    const rootTree = git.must(["rev-parse", `${rootCommit}^{tree}`]).trim();
    const log = git
      .must(["log", "--format=%H %T", targetSha])
      .trim()
      .split("\n")
      .filter(Boolean);
    for (const line of log) {
      const [sha, tree] = line.split(" ");
      if (sha && tree === rootTree) {
        return { sha, source: "template-tree" };
      }
    }
  }

  throw new Error(
    "Could not determine which upstream commit this copy started from. Pass --base <commit>.",
  );
}

/** Lists commits between `baseSha..targetSha` oldest first, annotating any `v*` release tags. */
export function listUpstreamCommits(
  git: Git,
  baseSha: string,
  targetSha: string,
): UpstreamCommit[] {
  if (baseSha === targetSha) return [];

  // Map commit SHA -> newest semver tag pointing at it.
  const tagsBySha = new Map<string, string>();
  const tagLines = git
    .run([
      "tag",
      "--list",
      "v*",
      "--format=%(objectname:short=40) %(refname:short)",
    ])
    .stdout.trim()
    .split("\n")
    .filter(Boolean);
  for (const line of tagLines) {
    const space = line.indexOf(" ");
    if (space < 0) continue;
    const rawRef = line.slice(space + 1).trim();
    const resolved = git.revParse(rawRef);
    if (resolved) tagsBySha.set(resolved, rawRef);
  }

  const raw = git
    .must([
      "log",
      "--first-parent",
      "--reverse",
      "--format=%H%x1f%h%x1f%cs%x1f%s",
      `${baseSha}..${targetSha}`,
    ])
    .trim();
  if (!raw) return [];

  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", shortSha = "", date = "", subject = ""] =
        line.split("\x1f");
      return {
        sha,
        shortSha,
        date,
        subject,
        tag: tagsBySha.get(sha) ?? null,
      };
    });
}

/** Finds any `v*` release tag pointing directly at `sha` (or null). */
export function tagAtCommit(git: Git, sha: string): string | null {
  const tags = git
    .run(["tag", "--points-at", sha, "--list", "v*"])
    .stdout.trim()
    .split("\n")
    .filter(Boolean);
  return tags[0] ?? null;
}

/**
 * Computes the Core Drift Report: files changed in this fork between `baseSha`
 * and `HEAD`, separated into buyer-protected zones (0 upgrade risk) vs. Core
 * files modified outside protected zones (potential merge conflict).
 */
export function computeDriftReport(git: Git, baseSha: string): DriftReport {
  const raw = git.must(["diff", "--name-only", baseSha, "HEAD"]).trim();
  const protectedFiles: string[] = [];
  const coreFiles: string[] = [];
  const recordFiles: string[] = [];

  if (!raw) return { protectedFiles, coreFiles, recordFiles };

  for (const file of raw.split("\n").filter(Boolean)) {
    const kind = classifyPath(file);
    if (kind === "protected") protectedFiles.push(file);
    else if (kind === "core") coreFiles.push(file);
    else recordFiles.push(file);
  }

  return {
    protectedFiles: protectedFiles.sort(),
    coreFiles: coreFiles.sort(),
    recordFiles: recordFiles.sort(),
  };
}
