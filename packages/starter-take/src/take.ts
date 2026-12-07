/*
 * Taking changes: each upstream commit is applied without the files a take
 * leaves out (see paths.ts), its migration regenerated, and committed with
 * upstream's author, date and message. A conflict, or a migration to review,
 * stops the take; `--continue` picks it up and `--abort` throws it away.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  branchExists,
  currentBranch,
  filesWithMarkers,
  type Git,
  headSha,
  nothingStaged,
  unmergedFiles,
} from "./git.ts";
import {
  type GenerateTask,
  type MigrationOutcome,
  regenerateMigrations,
} from "./migrations.ts";
import {
  isDependencyFile,
  leftOut,
  migrationsDir,
  regenerated,
} from "./paths.ts";
import {
  clearState,
  readRecord,
  recordPath,
  type TakeResult,
  type TakeState,
  writeRecord,
  writeState,
} from "./record.ts";
import {
  type Change,
  isAncestor,
  isPlanningNote,
  migrationChanges,
  readChanges,
  takenShas,
} from "./upstream.ts";

export type Io = {
  out(text: string): void;
  err(text: string): void;
  ask(question: string): Promise<boolean>;
};

export type Tasks = {
  generate: GenerateTask;
  install(root: string, options: { lockfileOnly: boolean }): boolean;
  /** Runs a root package.json script, such as docs:history. */
  script(root: string, name: string): boolean;
  verify(root: string): boolean;
};

export type Context = {
  cwd: string;
  io: Io;
  tasks: Tasks;
  interactive: boolean;
  /** Today as YYYY-MM-DD, for the record. */
  today: () => string;
};

export const short = (sha: string) => sha.slice(0, 7);

/** A take's label, with its title in brackets when it has one. */
export const titled = ({
  label,
  title,
}: {
  label: string;
  title?: string | null;
}) => (title ? `${label} (${title})` : label);

/**
 * The upstream commit without the files a take leaves out: a commit on the
 * same parent whose tree has those paths as the parent had them. Picking it
 * applies only what the copy should get.
 */
export function withoutLeftOut(git: Git, change: Change) {
  const dropped = change.files.filter((path) => leftOut(path));
  if (dropped.length === 0 && !change.merge) return change.sha;
  const index = git.gitPath("starter-take.index");
  const env = { GIT_INDEX_FILE: index };
  try {
    git.out(["read-tree", change.sha], { env });
    const before = new Map<string, string>();
    if (dropped.length > 0)
      for (const line of git
        .out(["ls-tree", "-r", "--full-tree", change.parent, "--", ...dropped])
        .split("\n")) {
        const [meta, path] = line.split("\t");
        if (meta && path) before.set(path, meta);
      }
    const info = dropped.map((path) => {
      const meta = before.get(path);
      if (!meta) return `0 ${"0".repeat(40)}\t${path}`;
      const [mode, , sha] = meta.split(" ");
      return `${mode} ${sha}\t${path}`;
    });
    if (info.length > 0)
      git.out(["update-index", "--index-info"], {
        env,
        input: `${info.join("\n")}\n`,
      });
    const tree = git.out(["write-tree"], { env });
    return git.out(["commit-tree", tree, "-p", change.parent], {
      input: `${change.message}\n`,
      env: {
        GIT_AUTHOR_NAME: change.author.name,
        GIT_AUTHOR_EMAIL: change.author.email,
        GIT_AUTHOR_DATE: change.author.date,
      },
    });
  } finally {
    rmSync(index, { force: true });
  }
}

/** Whether every file a change touches is one a take leaves out. */
export function onlyLeftOut(change: Change) {
  return change.files.every((path) => leftOut(path));
}

function changesOf(git: Git, state: TakeState) {
  return new Map(
    readChanges(git, state.base, state.upstream.sha).map((change) => [
      change.sha,
      change,
    ]),
  );
}

function stopLines(state: TakeState) {
  return [
    "Or give up on this take: pnpm starter:take --abort",
    `  (back to ${backTo(state)}, and ${state.branch} is deleted).`,
    "Don't run git cherry-pick --continue or git commit yourself: --continue commits it.",
  ];
}

/** A conflict only in pnpm-lock.yaml is pnpm's to resolve. */
function resolveLockfile(context: Context, git: Git) {
  const unmerged = unmergedFiles(git);
  if (unmerged.length !== 1 || unmerged[0] !== "pnpm-lock.yaml") return;
  context.io.out(
    "  pnpm-lock.yaml conflicts: resolving it with pnpm install --lockfile-only.",
  );
  if (!context.tasks.install(git.root, { lockfileOnly: true })) return;
  const lockfile = join(git.root, "pnpm-lock.yaml");
  if (!existsSync(lockfile) || /^<{7} /m.test(readFileSync(lockfile, "utf8")))
    return;
  git.out(["add", "--", "pnpm-lock.yaml"]);
}

function earlierUntaken(
  git: Git,
  state: TakeState,
  change: Change,
  files: string[],
) {
  if (files.length === 0) return [];
  const taken = takenShas(
    git,
    readRecord(git.root).taken.map((entry) => entry.commit),
  );
  for (const result of state.results) taken.add(result.sha);
  const result = git.run([
    "log",
    "--first-parent",
    "--format=%H %s",
    `${state.base}..${change.parent}`,
    "--",
    ...files,
  ]);
  return result.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => ({ sha: line.slice(0, 40), subject: line.slice(41) }))
    .filter((entry) => !taken.has(entry.sha) && !isPlanningNote(entry.subject));
}

function printConflict(
  context: Context,
  git: Git,
  state: TakeState,
  change: Change,
) {
  const files = unmergedFiles(git);
  const { io } = context;
  io.out("");
  io.out(`Stopped: ${short(change.sha)} ${change.subject}`);
  io.out("conflicts with your copy in:");
  for (const file of files) io.out(`  ${file}`);
  const earlier = earlierUntaken(git, state, change, files);
  if (earlier.length > 0) {
    io.out(
      "It may build on earlier upstream changes to these files that you haven't taken:",
    );
    for (const entry of earlier)
      io.out(`  ${short(entry.sha)} ${entry.subject}`);
  }
  io.out("");
  io.out("Next:");
  io.out(
    "  1. Resolve the conflicts in those files (keep your own changes where they matter).",
  );
  io.out(`  2. git add ${files.length <= 3 ? files.join(" ") : "<the files>"}`);
  if (files.includes("pnpm-lock.yaml"))
    io.out(
      "     (for pnpm-lock.yaml, run pnpm install --lockfile-only, then git add it)",
    );
  io.out("  3. pnpm starter:take --continue");
  for (const line of stopLines(state)) io.out(line);
}

function printReview(context: Context, state: TakeState, review: string) {
  const { io } = context;
  io.out("");
  io.out("Stopped to check a migration:");
  for (const line of review.split("\n")) io.out(`  ${line}`);
  io.out("");
  io.out(
    "Next: fix the migration if it needs it, git add it, then pnpm starter:take --continue",
  );
  for (const line of stopLines(state)) io.out(line);
}

function commitMessage(change: Change, migration?: MigrationOutcome) {
  const lines = [
    change.message.trimEnd(),
    "",
    `(cherry picked from commit ${change.sha})`,
  ];
  if (migration?.tag)
    lines.push(
      `Migration ${migration.tag} regenerated by pnpm starter:take from upstream's ${migration.upstream.join(", ")}.`,
    );
  return `${lines.join("\n")}\n`;
}

/** Commits the current change, or records why there was nothing to commit. */
function commitChange(git: Git, state: TakeState, change: Change) {
  const result: TakeResult = {
    sha: change.sha,
    subject: change.subject,
    prd: change.prd,
    pr: change.pr,
    outcome: "taken",
    migration: state.migration,
  };
  if (nothingStaged(git)) {
    result.outcome = "present";
  } else {
    const file = git.gitPath("starter-take.message");
    writeFileSync(file, commitMessage(change, state.migration));
    try {
      git.out([
        "commit",
        "--quiet",
        "--no-verify",
        "--cleanup=whitespace",
        "--file",
        file,
        `--author=${change.author.name} <${change.author.email}>`,
        `--date=${change.author.date}`,
      ]);
    } finally {
      rmSync(file, { force: true });
    }
    result.commit = headSha(git);
  }
  state.results.push(result);
  state.index += 1;
  state.step = "pick";
  state.migration = undefined;
  writeState(git, state);
}

/**
 * Everything after the pick: checks the conflicts are resolved, regenerates
 * the migration and commits. Returns false when the take stops.
 */
function finishChange(
  context: Context,
  git: Git,
  state: TakeState,
  change: Change,
) {
  const { io } = context;
  resolveLockfile(context, git);
  const unmerged = unmergedFiles(git);
  if (unmerged.length > 0) {
    io.err(`These files are still unmerged: ${unmerged.join(", ")}`);
    io.err(
      "Resolve them and git add them, then run pnpm starter:take --continue.",
    );
    return false;
  }
  const markers = filesWithMarkers(git);
  if (markers.length > 0) {
    io.err(`These files still have conflict markers: ${markers.join(", ")}`);
    io.err(
      "Resolve them and git add them, then run pnpm starter:take --continue.",
    );
    return false;
  }
  if (state.step !== "review") {
    const { added, edited } = migrationChanges(git, change);
    if (edited.length > 0)
      io.out(
        `  Upstream edited migration ${edited.join(", ")} after shipping it; your copy keeps its own. Check it by hand if you've applied it.`,
      );
    const codeCame = onlyLeftOut(change) || !nothingStaged(git);
    if (added.length > 0 && codeCame) {
      io.out(
        `  Regenerating upstream's ${added.join(", ")} with pnpm db:generate.`,
      );
      state.step = "resolve";
      writeState(git, state);
      try {
        state.migration = regenerateMigrations(
          git,
          change,
          added,
          context.tasks.generate,
        );
      } catch (error) {
        io.err((error as Error).message);
        for (const line of stopLines(state)) io.err(line);
        return false;
      }
      for (const note of state.migration.notes) io.out(`  ${note}`);
      if (state.migration.tag)
        io.out(
          `  Migration ${state.migration.tag}${state.migration.hand ? ` (${state.migration.hand} statement${state.migration.hand === 1 ? "" : "s"} written by hand upstream, marked)` : ""}.`,
        );
      if (state.migration.review) {
        state.step = "review";
        writeState(git, state);
        printReview(context, state, state.migration.review);
        return false;
      }
    }
  } else {
    git.out(["add", "--all", "--", migrationsDir]);
  }
  commitChange(git, state, change);
  return true;
}

/** Applies one change from scratch. Returns false when the take stops. */
function applyChange(
  context: Context,
  git: Git,
  state: TakeState,
  change: Change,
) {
  state.head = headSha(git);
  state.step = "pick";
  state.migration = undefined;
  writeState(git, state);
  context.io.out(
    `[${state.index + 1}/${state.changes.length}] ${short(change.sha)} ${change.subject}`,
  );
  if (!onlyLeftOut(change)) {
    const pick = git.run([
      "cherry-pick",
      "--no-commit",
      withoutLeftOut(git, change),
    ]);
    if (!pick.ok) {
      if (unmergedFiles(git).length === 0)
        throw new Error(
          `git cherry-pick failed on ${short(change.sha)}:\n${(pick.stderr || pick.stdout).trim()}\nRun pnpm starter:take --abort to go back.`,
        );
      resolveLockfile(context, git);
      if (unmergedFiles(git).length > 0) {
        state.step = "resolve";
        writeState(git, state);
        printConflict(context, git, state, change);
        return false;
      }
    }
  }
  return finishChange(context, git, state, change);
}

function hasScript(root: string, name: string) {
  try {
    const pkg = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as {
      scripts?: Record<string, string>;
    };
    return Boolean(pkg.scripts?.[name]);
  } catch {
    return false;
  }
}

function backTo(state: TakeState) {
  return state.original.branch ?? short(state.original.sha);
}

/** Switches back to the branch, or the detached commit, the take began on. */
function switchBack(git: Git, state: TakeState) {
  git.out([
    "switch",
    "--quiet",
    ...(state.original.branch
      ? [state.original.branch]
      : ["--detach", state.original.sha]),
  ]);
}

/** After the last change: regenerated files, dependencies, the record and verify. */
function finishTake(
  context: Context,
  git: Git,
  state: TakeState,
  changes: Map<string, Change>,
) {
  const { io, tasks } = context;
  const root = git.root;
  const taken = state.results.filter((result) => result.outcome === "taken");
  if (taken.length === 0) {
    switchBack(git, state);
    git.out(["branch", "--quiet", "-D", state.branch]);
    clearState(git);
    io.out("");
    io.out(
      `Nothing to take: ${state.label} is already in your copy. You're back on ${backTo(state)}.`,
    );
    return 0;
  }
  const touched = new Set<string>();
  for (const result of taken)
    for (const path of changes.get(result.sha)?.files ?? []) touched.add(path);
  const notes: string[] = [];

  for (const file of regenerated) {
    if (!touched.has(file.path) || !existsSync(join(root, file.path))) continue;
    if (!hasScript(root, file.script)) continue;
    io.out(`Rebuilding ${file.path} with pnpm ${file.script}.`);
    if (tasks.script(root, file.script)) git.out(["add", "--", file.path]);
    else
      notes.push(`pnpm ${file.script} failed: run it again before you merge.`);
  }

  const deps = [...touched].some(
    (path) => !leftOut(path) && isDependencyFile(path),
  );
  if (deps) {
    io.out("Dependencies changed: running pnpm install.");
    if (tasks.install(root, { lockfileOnly: false })) {
      if (existsSync(join(root, "pnpm-lock.yaml")))
        git.out(["add", "--", "pnpm-lock.yaml"]);
      notes.push("Ran pnpm install.");
    } else
      notes.push(
        "pnpm install failed: run it again and commit pnpm-lock.yaml if it changes.",
      );
  }

  const record = readRecord(root);
  record.upstream = state.upstream.url;
  if (!record.base || state.baseHow.includes("--base"))
    record.base = state.base;
  for (const result of taken)
    record.taken.push({
      commit: result.sha,
      prd: result.prd,
      pr: result.pr,
      subject: result.subject,
      takenOn: context.today(),
      ...(result.migration?.tag
        ? {
            migrations: [
              `${result.migration.upstream.join(", ")} → ${result.migration.tag}`,
            ],
          }
        : {}),
    });
  writeRecord(root, record);
  git.out(["add", "--", recordPath]);
  const body = taken
    .map((result) => `- ${short(result.sha)} ${result.subject}`)
    .join("\n");
  git.out([
    "commit",
    "--quiet",
    "--no-verify",
    "--cleanup=whitespace",
    "-m",
    `Record taking ${state.label} from upstream`,
    "-m",
    body,
  ]);
  clearState(git);

  let verified: boolean | null = null;
  if (!state.noVerify) {
    io.out("Running pnpm verify.");
    verified = tasks.verify(root);
  }

  io.out("");
  io.out(`Took ${titled(state)} onto ${state.branch}:`);
  for (const result of state.results) {
    const where = result.commit ? short(result.commit) : "skipped";
    const why =
      result.outcome === "present"
        ? "  (no changes: already in your copy)"
        : "";
    io.out(`  ${where}  ${result.subject}${why}`);
    const migration = result.migration;
    if (migration?.tag) {
      io.out(
        `           migration ${migration.tag}, from upstream's ${migration.upstream.join(", ")}`,
      );
      if (migration.hand > 0)
        io.out(
          `           review: ${migration.hand} statement${migration.hand === 1 ? "" : "s"} upstream wrote by hand, marked in ${migrationsDir}/${migration.tag}.sql`,
        );
    }
  }
  for (const skipped of state.skipped)
    io.out(
      `  skipped ${short(skipped.sha)} ${skipped.subject} (${skipped.why})`,
    );
  for (const note of notes) io.out(note);
  io.out(
    `Upstream's notes on it are in its changelog: git show ${state.upstream.remote}/${state.upstream.branch}:CHANGELOG.md`,
  );
  if (verified === true) io.out("pnpm verify passed.");
  if (verified === false)
    io.out(`pnpm verify failed: fix it on ${state.branch} before you merge.`);
  if (verified === null)
    io.out("pnpm verify was skipped (--no-verify): run it before you merge.");
  io.out("");
  io.out("Nothing was pushed or merged. Look it over:");
  io.out(`  git log --oneline ${backTo(state)}..${state.branch}`);
  io.out("Then merge it into your branch:");
  io.out(`  git switch ${backTo(state)} && git merge ${state.branch}`);
  return verified === false ? 1 : 0;
}

/** Takes the remaining changes in the state, in order. */
export function runTake(
  context: Context,
  git: Git,
  state: TakeState,
  resume: boolean,
) {
  const changes = changesOf(git, state);
  let first = resume;
  while (state.index < state.changes.length) {
    const sha = state.changes[state.index] ?? "";
    const change = changes.get(sha);
    if (!change)
      throw new Error(
        `Upstream commit ${sha} isn't among upstream's changes any more.`,
      );
    const going = first
      ? finishChange(context, git, state, change)
      : applyChange(context, git, state, change);
    first = false;
    if (!going) return 1;
  }
  return finishTake(context, git, state, changes);
}

export function continueTake(context: Context, git: Git, state: TakeState) {
  const branch = currentBranch(git);
  if (branch !== state.branch)
    throw new Error(
      `The take is on ${state.branch}: git switch ${state.branch}, then run pnpm starter:take --continue.`,
    );
  if (state.step === "pick") {
    // Stopped mid-pick (killed or crashed): start this change again.
    git.out(["reset", "--quiet", "--hard", state.head]);
    return runTake(context, git, state, false);
  }
  const head = headSha(git);
  if (head !== state.head && isAncestor(git, state.head, head))
    git.out(["reset", "--quiet", "--soft", state.head]);
  return runTake(context, git, state, true);
}

export function abortTake(context: Context, git: Git, state: TakeState) {
  const branch = currentBranch(git);
  if (branch === state.branch) {
    git.run(["cherry-pick", "--quit"]);
    git.out(["reset", "--quiet", "--hard"]);
    if (existsSync(join(git.root, migrationsDir)))
      git.run(["clean", "-fdq", "--", migrationsDir]);
    switchBack(git, state);
  } else {
    context.io.out(
      `You're on ${branch ?? "a detached HEAD"}, not ${state.branch}: your working tree is left as it is.`,
    );
  }
  if (branchExists(git, state.branch))
    git.out(["branch", "--quiet", "-D", state.branch]);
  clearState(git);
  context.io.out(
    `Aborted taking ${state.label}: ${state.branch} is deleted and you're on ${currentBranch(git) ?? short(headSha(git))}.`,
  );
  return 0;
}
