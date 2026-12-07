/*
 * Migrations are never copied from upstream. A taken commit's code (with its
 * schema files) comes across without upstream's SQL, snapshots and journal,
 * then `pnpm db:generate` writes the migration from the copy's own schema, so
 * its number follows the copy's sequence.
 *
 * Statements upstream wrote by hand (a backfill, a trigger) aren't generated.
 * Any statement in upstream's SQL that the generated SQL lacks is carried
 * into the new file after the generated statement it followed upstream
 * (first, if none did), behind a marker comment, and listed for review.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "./git.ts";
import { journalPath, migrationsDir } from "./paths.ts";
import type { Change } from "./upstream.ts";

export const breakpoint = "--> statement-breakpoint";
export const handMarker = "-- starter:take: written by hand upstream in";

export type Statement = { text: string; key: string; from?: string };

/** Splits a migration at drizzle's breakpoints. */
export function splitStatements(sql: string, from?: string): Statement[] {
  return sql
    .split(breakpoint)
    .map((text) => text.trim())
    .filter((text) => statementKey(text) !== "")
    .map((text) => ({ text, key: statementKey(text), from }));
}

/** A statement without comment lines, spacing or its closing semicolon. */
export function statementKey(text: string) {
  return text
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/;\s*$/, "")
    .trim();
}

export function joinStatements(statements: string[]) {
  let sql = "";
  statements.forEach((text, index) => {
    if (index > 0) {
      const lastLine = sql.split("\n").at(-1)?.trim() ?? "";
      sql += lastLine.startsWith("--")
        ? `\n${breakpoint}\n`
        : `${breakpoint}\n`;
    }
    sql += text;
  });
  return `${sql}\n`;
}

export type Merged = {
  statements: string[];
  /** Upstream's statements the generated SQL lacks. */
  hand: Statement[];
  /** Generated statements upstream's SQL lacks. */
  extra: Statement[];
};

/**
 * Generated statements in their order, with upstream's hand-written ones
 * placed after the generated statement they followed upstream.
 */
export function mergeHandWritten(
  upstream: Statement[],
  generated: Statement[],
): Merged {
  const generatedKeys = new Set(generated.map((statement) => statement.key));
  const upstreamKeys = new Set(upstream.map((statement) => statement.key));
  const hand = upstream.filter(
    (statement) => !generatedKeys.has(statement.key),
  );
  const extra = generated.filter(
    (statement) => !upstreamKeys.has(statement.key),
  );
  // Hand-written statements by the generated statement they come after
  // ("" for before the first).
  const after = new Map<string, Statement[]>();
  let anchor = "";
  for (const statement of upstream) {
    if (generatedKeys.has(statement.key)) {
      anchor = statement.key;
      continue;
    }
    after.set(anchor, [...(after.get(anchor) ?? []), statement]);
  }
  const marked = (statement: Statement) =>
    `${handMarker} ${statement.from ?? "its migration"}\n${statement.text}`;
  const statements = (after.get("") ?? []).map(marked);
  const placed = new Set<string>();
  for (const statement of generated) {
    statements.push(statement.text);
    if (placed.has(statement.key)) continue;
    placed.add(statement.key);
    statements.push(...(after.get(statement.key) ?? []).map(marked));
  }
  return { statements, hand, extra };
}

export type Journal = { entries: { idx: number; tag: string }[] };

export function readJournal(root: string): Journal {
  const path = join(root, journalPath);
  if (!existsSync(path)) return { entries: [] };
  const journal = JSON.parse(readFileSync(path, "utf8")) as Partial<Journal>;
  return { entries: journal.entries ?? [] };
}

/** A migration's name without its number: 0142_verified-reviews → verified-reviews. */
export function migrationName(tag: string) {
  return tag.replace(/^\d+_/, "") || tag;
}

function showFile(git: Git, rev: string, path: string) {
  const result = git.run(["show", `${rev}:${path}`]);
  return result.ok ? result.stdout : null;
}

function snapshotPath(tag: string) {
  const number = /^(\d+)_/.exec(tag)?.[1];
  return number ? `${migrationsDir}/meta/${number}_snapshot.json` : null;
}

function schemaOf(snapshot: string | null) {
  if (!snapshot) return null;
  try {
    const {
      id: _id,
      prevId: _prevId,
      ...schema
    } = JSON.parse(snapshot) as Record<string, unknown>;
    return JSON.stringify(schema);
  } catch {
    return null;
  }
}

/**
 * Whether upstream wrote a migration wholly by hand: its snapshot holds the
 * same schema as the one before it. Null when that can't be told.
 */
export function wasWrittenByHand(git: Git, change: Change, tag: string) {
  const journalText = showFile(git, change.sha, journalPath);
  if (!journalText) return null;
  const entries = (JSON.parse(journalText) as Journal).entries ?? [];
  const index = entries.findIndex((entry) => entry.tag === tag);
  const previous = index > 0 ? entries[index - 1] : undefined;
  const ownPath = snapshotPath(tag);
  const previousPath = previous ? snapshotPath(previous.tag) : null;
  if (!ownPath || !previousPath) return null;
  const own = schemaOf(showFile(git, change.sha, ownPath));
  const before = schemaOf(showFile(git, change.sha, previousPath));
  if (own === null || before === null) return null;
  return own === before;
}

export type GenerateTask = (
  root: string,
  options: { name: string; custom: boolean },
) => boolean;

export type MigrationOutcome = {
  /** Upstream's tags, such as 0001_community. */
  upstream: string[];
  /** The copy's new tag, or null when nothing was needed. */
  tag: string | null;
  hand: number;
  extra: number;
  /** Why the take stops for a person to look, if it must. */
  review: string | null;
  notes: string[];
};

/**
 * Regenerates the migrations a change adds upstream. Runs after the change's
 * code is in the working tree; stages what it writes.
 */
export function regenerateMigrations(
  git: Git,
  change: Change,
  added: string[],
  generate: GenerateTask,
): MigrationOutcome {
  const root = git.root;
  const upstream: Statement[] = [];
  for (const tag of added) {
    const sql = showFile(git, change.sha, `${migrationsDir}/${tag}.sql`) ?? "";
    upstream.push(...splitStatements(sql, tag));
  }
  const first = added[0] ?? "migration";
  const name = migrationName(first);
  const outcome: MigrationOutcome = {
    upstream: added,
    tag: null,
    hand: 0,
    extra: 0,
    review: null,
    notes: [],
  };
  const before = readJournal(root).entries.length;
  if (!generate(root, { name, custom: false }))
    throw new Error(
      `pnpm db:generate failed for upstream's ${added.join(", ")}. Fix what it reports, then run pnpm starter:take --continue.`,
    );
  let created = readJournal(root).entries.slice(before);

  if (created.length === 0) {
    const byHand = added.map((tag) => wasWrittenByHand(git, change, tag));
    if (upstream.length > 0 && byHand.every((value) => value === true)) {
      if (!generate(root, { name, custom: true }))
        throw new Error(
          `pnpm db:generate --custom failed for upstream's ${added.join(", ")}. Fix what it reports, then run pnpm starter:take --continue.`,
        );
      created = readJournal(root).entries.slice(before);
      const tag = created.at(-1)?.tag;
      if (!tag)
        throw new Error("pnpm db:generate --custom wrote no migration.");
      const merged = mergeHandWritten(upstream, []);
      writeFileSync(
        join(root, migrationsDir, `${tag}.sql`),
        joinStatements(merged.statements),
      );
      outcome.tag = tag;
      outcome.hand = merged.hand.length;
    } else if (upstream.some((statement) => statement.key)) {
      outcome.review = [
        `Upstream's migration ${added.join(", ")} changed the schema, but your schema already`,
        "has those changes, so pnpm db:generate wrote nothing. If its other statements",
        "(backfills, triggers) are still needed, add them as a custom migration:",
        `  pnpm db:generate --custom --name ${name}`,
        `and copy them from: git show ${change.sha.slice(0, 12)}:${migrationsDir}/${first}.sql`,
      ].join("\n");
    }
  } else {
    const tag = created.at(-1)?.tag ?? "";
    if (created.length > 1)
      outcome.notes.push(
        `pnpm db:generate wrote ${created.length} migrations (${created.map((entry) => entry.tag).join(", ")}).`,
      );
    const path = join(root, migrationsDir, `${tag}.sql`);
    const generated = splitStatements(readFileSync(path, "utf8"));
    const merged = mergeHandWritten(upstream, generated);
    if (merged.hand.length > 0)
      writeFileSync(path, joinStatements(merged.statements));
    outcome.tag = tag;
    outcome.hand = merged.hand.length;
    outcome.extra = merged.extra.length;
    if (merged.extra.length > 0)
      outcome.notes.push(
        `${merged.extra.length} generated statement${merged.extra.length === 1 ? "" : "s"} in ${tag} aren't in upstream's SQL: your schema differs from upstream's there, and the migration follows yours.`,
      );
    if (merged.hand.length > 0 && merged.extra.length > 0)
      outcome.review = [
        `${migrationsDir}/${tag}.sql holds ${merged.hand.length} statement${merged.hand.length === 1 ? "" : "s"} upstream wrote by hand`,
        `(marked "${handMarker}") and ${merged.extra.length} generated one${merged.extra.length === 1 ? "" : "s"} upstream's SQL doesn't have.`,
        "A hand edit upstream may clash with the generated statements: compare it with",
        `git show ${change.sha.slice(0, 12)}:${migrationsDir}/${first}.sql and fix the file.`,
      ].join("\n");
  }
  if (added.length > 1)
    outcome.notes.push(
      `Upstream added ${added.length} migrations in this commit (${added.join(", ")}); they're one migration here.`,
    );
  git.out(["add", "--all", "--", migrationsDir]);
  return outcome;
}
