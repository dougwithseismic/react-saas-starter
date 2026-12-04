/*
 * The docs history (PRD 117): when each public doc last changed on main,
 * what changed, and which docs have fallen behind their sources. Read from
 * main's first-parent history by `pnpm docs:history` (git-history.ts) and
 * committed as history.json, since production has no `.git`. A test fails
 * when a doc's file no longer matches the hash recorded for it.
 */
import { createHash } from "node:crypto";
import { docsStaleChangeSchema } from "@repo/contracts";
import { z } from "zod";
import committed from "./history.json" with { type: "json" };

const docsHistorySchema = z.object({
  version: z.literal(1),
  /** The main commit it was read at, and that commit's date. */
  base: z.object({ commit: z.string(), date: z.string() }).nullable(),
  /** Each doc file (translations too), by repo-relative path. */
  pages: z.record(
    z.string(),
    z.object({
      /** The file's git blob hash, to tell when the history is behind it. */
      hash: z.string(),
      /**
       * Its last change readers see (its title, summary, section or text):
       * a commit on main, or this branch's.
       */
      date: z.string(),
      /**
       * Its last commit on main, whatever it changed, which staleness counts
       * from; null while this branch changes it.
       */
      commit: z.string().nullable(),
    }),
  ),
  /** Every change readers see to a doc that's still there, newest first. */
  changes: z.array(
    z.object({
      file: z.string(),
      date: z.string(),
      commit: z.string().nullable(),
      line: z.string(),
      added: z.boolean(),
    }),
  ),
  /** What changed in each stale doc's sources since the doc, by file. */
  stale: z.record(z.string(), z.array(docsStaleChangeSchema)),
});
export type DocsHistory = z.infer<typeof docsHistorySchema>;

export const emptyHistory: DocsHistory = {
  version: 1,
  base: null,
  pages: {},
  changes: [],
  stale: {},
};

/** The committed history, as the server ships it. */
export const docsHistory: DocsHistory = docsHistorySchema.parse(committed);

/** Git's own hash of a file's contents (`git hash-object`). */
export function blobHash(content: string | Buffer) {
  const bytes = typeof content === "string" ? Buffer.from(content) : content;
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

/**
 * A commit's subject as a line about what changed: without the team's PRD
 * and pull request numbers or a `docs:` style prefix.
 */
export function changeLine(subject: string) {
  const line = subject
    .replace(/\s*\((?:PRD|#)[^)]*\)/g, "")
    .replace(/^[a-z]+(?:\([^)]*\))?:\s*/, "")
    .trim();
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : "Updated";
}

// The frontmatter lines readers never see: what a doc declares it covers,
// and the date it once typed in.
const declarationLine = /^(?:covers-[a-z]+|sources|updated):/;

/**
 * A doc's file without its declarations, so a change to what it declares
 * isn't a change readers see.
 */
export function readableText(content: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return content.trim();
  const front = (match[1] ?? "")
    .split(/\r?\n/)
    .filter((line) => !declarationLine.test(line))
    .join("\n");
  return `${front}\n---\n${content.slice(match[0].length).trim()}`;
}

/**
 * A source glob as a regular expression over repo-relative paths: `**`
 * crosses folders, `*` and `?` don't, as in git's `:(glob)` pathspecs.
 */
export function globPattern(glob: string) {
  const known = compiled.get(glob);
  if (known) return known;
  let pattern = "";
  for (let at = 0; at < glob.length; at++) {
    const char = glob.charAt(at);
    if (char === "*" && glob.charAt(at + 1) === "*") {
      at++;
      if (glob.charAt(at + 1) === "/") {
        at++;
        pattern += "(?:.*/)?";
      } else pattern += ".*";
    } else if (char === "*") pattern += "[^/]*";
    else if (char === "?") pattern += "[^/]";
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  const regex = new RegExp(`^${pattern}$`);
  compiled.set(glob, regex);
  return regex;
}
// Each glob is matched against every file in the repo: compile it once.
const compiled = new Map<string, RegExp>();

/** Whether a path matches any of the globs. */
export function matchesAny(path: string, globs: string[]) {
  return globs.some((glob) => globPattern(glob).test(path));
}
