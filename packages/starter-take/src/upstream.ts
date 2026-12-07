/*
 * Reading upstream: which remote it is, where the copy started from, and the
 * changes since, each named for its PRD.
 *
 * Upstream's main is read along its first parents. Each first-parent commit
 * is one change: a squash-merged pull request, a merged pull request (taken
 * whole, as its diff from the first parent) or a direct commit. A change
 * belongs to PRD nn when its subject names "PRD nn", as in
 * "Title (PRD 126, part A2) (#252)", and its pull request is the subject's
 * closing "(#nnn)". Subjects starting with a lower-case "docs:" are
 * upstream's own planning notes and are never listed or taken.
 */
import { spawnSync } from "node:child_process";
import { type Git, resolveCommit } from "./git.ts";
import { migrationTag } from "./paths.ts";

export const starterUrl =
  "https://github.com/dougwithseismic/react-saas-starter.git";

export function isStarterUrl(url: string) {
  return /github\.com[:/]dougwithseismic\/react-saas-starter(\.git)?\/?$/i.test(
    url.trim(),
  );
}

export type Upstream = {
  remote: string;
  url: string;
  branch: string;
  /** The remote-tracking ref, such as refs/remotes/upstream/main. */
  ref: string;
};

export type Change = {
  sha: string;
  /** The first parent: the change is its diff from here. */
  parent: string;
  merge: boolean;
  author: { name: string; email: string; date: string };
  subject: string;
  message: string;
  prd: number | null;
  pr: number | null;
  /** Files it changes, renames as a delete and an add. */
  files: string[];
  /** Tags of the migrations it adds, such as 0142_verified-reviews. */
  migrations: string[];
};

export type Base = { sha: string; how: string };

export function parsePrd(subject: string) {
  const match = /\bPRD[\s-]?(\d{1,4})\b/.exec(subject);
  return match?.[1] ? Number(match[1]) : null;
}

export function parsePr(subject: string) {
  const match = /\(#(\d+)\)\s*$/.exec(subject);
  return match?.[1] ? Number(match[1]) : null;
}

export function isPlanningNote(subject: string) {
  return /^docs(\([^)]*\))?:/.test(subject);
}

export function remotes(git: Git) {
  const names = git.lines(["remote"]);
  return names.map((name) => ({
    name,
    url: git.run(["remote", "get-url", name]).stdout.trim(),
  }));
}

export function fetchUpstream(git: Git, upstream: Upstream) {
  const result = git.run([
    "fetch",
    "--quiet",
    "--no-tags",
    upstream.remote,
    `+refs/heads/${upstream.branch}:${upstream.ref}`,
  ]);
  if (!result.ok)
    throw new Error(
      `Couldn't fetch ${upstream.branch} from ${upstream.remote} (${upstream.url}):\n${result.stderr.trim()}`,
    );
}

export function isAncestor(git: Git, ancestor: string, of: string) {
  return git.run(["merge-base", "--is-ancestor", ancestor, of]).ok;
}

/**
 * Where the copy started from, in order: the `--base` given, the merge base
 * with upstream (a fork or a clone), the base recorded by an earlier take,
 * then the upstream commit whose tree is the copy's first commit's tree
 * (what GitHub's "Use this template" makes).
 */
export function findBase(
  git: Git,
  ref: string,
  options: { flag?: string; recorded?: string },
): Base {
  if (options.flag) {
    const sha = resolveCommit(git, options.flag);
    if (sha === null)
      throw new Error(
        `--base ${options.flag} isn't a commit in this repository.`,
      );
    if (!isAncestor(git, sha, ref))
      throw new Error(`--base ${options.flag} isn't on upstream's branch.`);
    return { sha, how: "given with --base" };
  }
  const mergeBase = git.run(["merge-base", "HEAD", ref]);
  if (mergeBase.ok)
    return {
      sha: mergeBase.stdout.trim(),
      how: "the last upstream commit your history shares",
    };
  if (
    options.recorded &&
    git.run(["cat-file", "-e", `${options.recorded}^{commit}`]).ok &&
    isAncestor(git, options.recorded, ref)
  )
    return { sha: options.recorded, how: "recorded in .starter/taken.json" };

  const roots = git.lines(["rev-list", "--max-parents=0", "HEAD"]);
  const rootTrees = new Set(
    roots.map((root) => git.out(["rev-parse", `${root}^{tree}`])),
  );
  for (const line of git.lines([
    "log",
    "--first-parent",
    "--format=%H %T",
    ref,
  ])) {
    const [sha, tree] = line.split(" ");
    if (sha && tree && rootTrees.has(tree))
      return { sha, how: "your first commit has its files exactly" };
  }

  const root = roots[0];
  const date = root ? git.out(["log", "-1", "--format=%cI", root]) : "";
  const nearest = date
    ? git
        .run([
          "log",
          "-1",
          "--first-parent",
          `--before=${date}`,
          "--format=%h %as %s",
          ref,
        ])
        .stdout.trim()
    : "";
  throw new Error(
    [
      "Couldn't tell which upstream commit your copy started from: its history isn't",
      "shared with upstream and its first commit doesn't match any upstream commit exactly.",
      nearest
        ? `The upstream commit just before your first commit is ${nearest}.`
        : "",
      "Pass the one you started from: pnpm starter:take --base <commit>",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

const field = "\x1f";
const record = "\x1e";

/** Upstream's changes after `base`, oldest first, planning notes left out. */
export function readChanges(git: Git, base: string, ref: string): Change[] {
  const range = `${base}..${ref}`;
  const meta = git.out([
    "log",
    "--first-parent",
    "--reverse",
    `--format=${record}%H${field}%P${field}%an${field}%ae${field}%aI${field}%s${field}%B`,
    range,
  ]);
  const files = new Map<string, string[]>();
  const listing = git.out([
    "-c",
    "core.quotePath=false",
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--no-renames",
    "--name-only",
    `--format=${record}%H`,
    range,
  ]);
  for (const chunk of listing.split(record)) {
    const [sha, ...paths] = chunk.split("\n").map((line) => line.trim());
    if (sha) files.set(sha, paths.filter(Boolean));
  }
  const changes: Change[] = [];
  for (const chunk of meta.split(record)) {
    if (!chunk.trim()) continue;
    const [sha, parents, name, email, date, subject, message] =
      chunk.split(field);
    if (!sha || subject === undefined || isPlanningNote(subject)) continue;
    const parentList = (parents ?? "").split(" ").filter(Boolean);
    const changed = files.get(sha) ?? [];
    changes.push({
      sha,
      parent: parentList[0] ?? "",
      merge: parentList.length > 1,
      author: { name: name ?? "", email: email ?? "", date: date ?? "" },
      subject,
      message: (message ?? subject).trim(),
      prd: parsePrd(subject),
      pr: parsePr(subject),
      files: changed,
      migrations: changed
        .map((path) => migrationTag(path))
        .filter((tag): tag is string => Boolean(tag)),
    });
  }
  return changes;
}

/**
 * Which migrations a change adds, from its diff (modified or deleted ones
 * are reported apart: upstream edited a migration it had already shipped).
 */
export function migrationChanges(git: Git, change: Change) {
  const added: string[] = [];
  const edited: string[] = [];
  const paths = change.files.filter((path) => migrationTag(path));
  // With no paths, git would diff the whole change only to drop every line.
  if (paths.length === 0) return { added, edited };
  const lines = git.lines([
    "diff",
    "--name-status",
    "--no-renames",
    change.parent,
    change.sha,
    "--",
    ...paths,
  ]);
  for (const line of lines) {
    const [status, path] = line.split("\t");
    const tag = path ? migrationTag(path) : null;
    if (!tag) continue;
    if (status === "A") added.push(tag);
    else edited.push(tag);
  }
  return { added: added.sort(), edited: edited.sort() };
}

/** Titles for PRDs: upstream's docs/prds, then its changelog, then a subject. */
export function prdTitles(git: Git, ref: string, prds: number[]) {
  const titles = new Map<number, string>();
  const wanted = new Set(prds);
  const files = git.run(["ls-tree", "--name-only", `${ref}:docs/prds`]);
  if (files.ok)
    for (const file of files.stdout.split("\n")) {
      const number = Number(/^(\d+)-.*\.md$/.exec(file.trim())?.[1]);
      if (!wanted.has(number) || titles.has(number)) continue;
      const text = git.run(["show", `${ref}:docs/prds/${file.trim()}`]).stdout;
      const heading = /^#\s+(.+)$/m.exec(text)?.[1];
      const title = heading?.replace(/^PRD\s*\d+\s*[:.–—-]?\s*/i, "").trim();
      if (title) titles.set(number, title);
    }
  // The changelog is newest first, and a PRD's oldest entry names the
  // feature, so later lines win.
  const fromChangelog = new Map<number, string>();
  const changelog = git.run(["show", `${ref}:CHANGELOG.md`]);
  if (changelog.ok)
    for (const line of changelog.stdout.split("\n")) {
      const match = /^###\s+(.+?)\s*\(PRD\s*(\d+)[^)]*\)/.exec(line);
      const number = Number(match?.[2]);
      if (match?.[1] && wanted.has(number))
        fromChangelog.set(number, match[1].trim());
    }
  for (const [number, title] of fromChangelog)
    if (!titles.has(number)) titles.set(number, title);
  return titles;
}

/** A subject without its PRD and pull request marks. */
export function plainSubject(subject: string) {
  return subject
    .replace(/\s*\(#\d+\)\s*$/, "")
    .replace(/\s*\(PRD[^)]*\)/g, "")
    .trim();
}

/** Upstream commits this copy already has, by its record or a cherry-pick line. */
export function takenShas(git: Git, recorded: string[]) {
  const taken = new Set(recorded);
  const result = git.run([
    "log",
    "--format=%B",
    "--grep=cherry picked from commit",
    "HEAD",
  ]);
  for (const match of result.stdout.matchAll(
    /\(cherry picked from commit ([0-9a-f]{40})\)/g,
  ))
    if (match[1]) taken.add(match[1]);
  return taken;
}

/**
 * `git log -p … | git patch-id --stable`, piped in a shell so the diffs never
 * sit in this process. The arguments are flags and refs built here.
 */
function patchIds(git: Git, logArgs: string[]) {
  const quoted = logArgs
    .map((arg) => `'${arg.replaceAll("'", "'\\''")}'`)
    .join(" ");
  const command = `git log ${quoted} | git patch-id --stable`;
  const result = spawnSync("sh", ["-c", command], {
    cwd: git.root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`${command} failed:\n${(result.stderr ?? "").trim()}`);
  const ids = new Map<string, string>();
  for (const line of (result.stdout ?? "").split("\n")) {
    const [id, sha] = line.trim().split(" ");
    if (id && sha) ids.set(id, sha);
  }
  return ids;
}

/**
 * Upstream changes whose patch is already one of the copy's own commits
 * (a cherry-pick made by hand, without its line).
 */
export function presentShas(
  git: Git,
  ref: string,
  base: string,
  changes: Change[],
) {
  const present = new Set<string>();
  if (changes.length === 0) return present;
  const own = patchIds(git, [
    "--no-merges",
    "--min-parents=1",
    "-p",
    "--format=commit %H",
    "HEAD",
    "--not",
    ref,
  ]);
  if (own.size === 0) return present;
  const theirs = patchIds(git, [
    "--first-parent",
    "--diff-merges=first-parent",
    "-p",
    "--format=commit %H",
    `${base}..${ref}`,
  ]);
  for (const [id, sha] of theirs) if (own.has(id)) present.add(sha);
  return present;
}
