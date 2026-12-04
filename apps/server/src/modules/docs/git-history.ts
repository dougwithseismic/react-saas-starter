/*
 * Reads the docs history (history.ts) from git, for `pnpm docs:history`,
 * which commits it, and `pnpm docs:coverage`, which reads staleness live.
 * Never run by the server: production has no `.git`.
 *
 * Dates come from main's first-parent history, so a squash merge gives the
 * merge's date, and count only changes readers see: a commit that changed
 * nothing but a doc's declarations doesn't date it. A doc this branch
 * changed isn't on main yet: it takes its last commit here (or now,
 * uncommitted) until the history is read again on main. A doc is stale when
 * a commit on main changed one of its sources after the doc's own last
 * commit there, whatever that commit changed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type DocsStaleChange, docDeclarations } from "@repo/contracts";
import { parseFrontmatter } from "../handbook/service.js";
import {
  blobHash,
  changeLine,
  type DocsHistory,
  matchesAny,
  readableText,
} from "./history.js";
import { docFileName, isLanguageFolder } from "./service.js";

export type Git = (...args: string[]) => string;

export const gitIn =
  (root: string): Git =>
  (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    }).trimEnd();

/** Whether `root` is inside a git checkout with at least one commit. */
export function hasGit(git: Git) {
  try {
    git("rev-parse", "--verify", "HEAD");
    return true;
  } catch {
    return false;
  }
}

/**
 * Where this branch left main (main itself on main), or HEAD when there's
 * no main branch to compare with.
 */
export function mainBase(git: Git) {
  for (const ref of ["origin/main", "main"])
    try {
      return git("merge-base", "HEAD", ref);
    } catch {
      // No such branch here: try the next.
    }
  return git("rev-parse", "HEAD");
}

/** A doc file in the repo, with the source globs it declares. */
type DocFile = { file: string; content: string; sources: string[] };

/**
 * Every doc file under `docs/public` and its language folders (PRD 60),
 * repo-relative, as the server reads them, with what each declares.
 */
export function docFiles(root: string, folder = "docs/public"): DocFile[] {
  const dir = join(root, folder);
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && docFileName.test(entry.name))
      files.push(`${folder}/${entry.name}`);
    else if (entry.isDirectory() && isLanguageFolder(entry.name))
      for (const inner of readdirSync(join(dir, entry.name)))
        if (docFileName.test(inner))
          files.push(`${folder}/${entry.name}/${inner}`);
  }
  return files.sort().map((file) => {
    const content = readFileSync(join(root, file), "utf8");
    const { sources } = docDeclarations(parseFrontmatter(content).data);
    return { file, content, sources };
  });
}

type Commit = {
  commit: string;
  date: string;
  subject: string;
  files: string[];
};

const short = (commit: string) => commit.slice(0, 10);
const iso = (date: string) => new Date(date).toISOString();
const fileLimit = 12;
// Changes kept in the history, newest first.
const changesKept = 500;

/** `git log` of main's first parents, with each commit's changed files. */
function mainLog(git: Git, range: string, paths: string[]): Commit[] {
  const out = git(
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--name-only",
    "--format=%x1e%H%x09%cI%x09%s",
    range,
    "--",
    ...paths,
  );
  return out
    .split("\x1e")
    .filter((record) => record.trim())
    .map((record) => {
      const [head = "", ...files] = record.trim().split("\n");
      const [commit = "", date = "", ...subject] = head.split("\t");
      return {
        commit,
        date: iso(date),
        subject: subject.join("\t"),
        files: files.map((file) => file.trim()).filter(Boolean),
      };
    });
}

function staleChange(
  commit: string | null,
  date: string,
  line: string,
  files: string[],
): DocsStaleChange {
  return {
    commit,
    date,
    line,
    files: files.slice(0, fileLimit),
    more: Math.max(0, files.length - fileLimit),
  };
}

/** Files changed here but not on main: committed, staged, edited or new. */
function branchChanges(git: Git, base: string) {
  const changed = git("diff", "--name-only", base);
  const added = git("ls-files", "--others", "--exclude-standard");
  return [...new Set([...changed.split("\n"), ...added.split("\n")])].filter(
    Boolean,
  );
}

export function readDocsHistory({
  git,
  files,
  now = new Date(),
  live = false,
}: {
  git: Git;
  files: DocFile[];
  now?: Date;
  /**
   * Also list sources changed on this branch as stale changes, for a report
   * read now; the committed history holds main's alone.
   */
  live?: boolean;
}): DocsHistory {
  const base = mainBase(git);
  const blobsAt = (ref: string) =>
    new Map(
      git("ls-tree", "-r", ref, "--", "docs/public")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [meta = "", path = ""] = line.split("\t");
          return [path, meta.split(" ")[2] ?? ""] as const;
        }),
    );
  const atBase = blobsAt(base);
  const atHead = blobsAt("HEAD");
  // Each doc file's commits on main, newest first.
  const byFile = new Map<string, Commit[]>();
  for (const commit of mainLog(git, base, ["docs/public"]))
    for (const file of commit.files) {
      const list = byFile.get(file) ?? [];
      list.push(commit);
      byFile.set(file, list);
    }

  const history: DocsHistory = {
    version: 1,
    base: {
      commit: short(base),
      date: iso(git("show", "-s", "--format=%cI", base)),
    },
    pages: {},
    changes: [],
    stale: {},
  };
  const showAt = (ref: string, file: string) => {
    try {
      return readableText(git("show", `${ref}:${file}`));
    } catch {
      return null;
    }
  };
  const pending = new Set<string>();
  for (const { file, content } of files) {
    const hash = blobHash(content);
    const onMain = byFile.get(file) ?? [];
    const first = onMain.at(-1);
    // Its commits on main that changed what readers see, newest first: a
    // change to its declarations alone isn't one. On main's first parents,
    // the doc before a commit is the doc at its next older commit.
    const shownAt = onMain.map((commit) => showAt(commit.commit, file));
    const seen = onMain.filter((commit, at) => {
      const before =
        at + 1 < onMain.length
          ? shownAt[at + 1]
          : showAt(`${commit.commit}^`, file);
      return before === null || before !== shownAt[at];
    });
    const shown = seen[0]?.date ?? first?.date;
    if (onMain[0] && atBase.get(file) === hash) {
      history.pages[file] = {
        hash,
        date: shown ?? onMain[0].date,
        commit: short(onMain[0].commit),
      };
    } else {
      pending.add(file);
      const atMain = atBase.has(file) ? showAt(base, file) : null;
      if (shown && atMain === readableText(content)) {
        // Only its declarations changed here: readers see main's.
        history.pages[file] = { hash, date: shown, commit: null };
      } else {
        // Changed here: its last commit on this branch, or now while the
        // change isn't committed.
        const [date = "", ...subject] =
          atHead.get(file) === hash
            ? git(
                "log",
                "-1",
                "--format=%cI%x09%s",
                `${base}..HEAD`,
                "--",
                file,
              ).split("\t")
            : [];
        const when = date ? iso(date) : now.toISOString();
        history.pages[file] = { hash, date: when, commit: null };
        history.changes.push({
          file,
          date: when,
          commit: null,
          line: subject.length
            ? changeLine(subject.join("\t"))
            : atMain === null
              ? "New page"
              : "Updated",
          added: atMain === null,
        });
      }
    }
    for (const commit of seen)
      history.changes.push({
        file,
        date: commit.date,
        commit: short(commit.commit),
        line: changeLine(commit.subject),
        added: commit === first,
      });
  }
  history.changes.sort((a, b) => b.date.localeCompare(a.date));
  history.changes = history.changes.slice(0, changesKept);

  const here = live ? branchChanges(git, base) : [];
  for (const { file, sources } of files) {
    if (!sources.length || pending.has(file)) continue;
    const since = history.pages[file]?.commit;
    if (!since) continue;
    const changes = mainLog(
      git,
      `${since}..${base}`,
      sources.map((glob) => `:(glob)${glob}`),
    ).map((commit) =>
      staleChange(
        short(commit.commit),
        commit.date,
        changeLine(commit.subject),
        commit.files,
      ),
    );
    const mine = here.filter((path) => matchesAny(path, sources));
    if (mine.length)
      changes.unshift(
        staleChange(null, now.toISOString(), "Changed on this branch", mine),
      );
    if (changes.length) history.stale[file] = changes;
  }
  return history;
}

/** The repo's files, for checking that source globs match something. */
export function repoFiles(root: string, git?: Git) {
  if (git)
    try {
      return git("ls-files", "--cached", "--others", "--exclude-standard")
        .split("\n")
        .filter(Boolean);
    } catch {
      // Not a checkout: walk the folders instead.
    }
  const found: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (/^(node_modules|dist|dist-ssr|\.git|\.turbo)$/.test(entry.name))
        continue;
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(join(dir, entry.name), `${path}/`);
      else found.push(path);
    }
  };
  walk(root, "");
  return found;
}
