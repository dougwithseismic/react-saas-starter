import { createGit } from "./git.ts";
import { readReleaseRecord, readUpgradeState } from "./record.ts";
import { defaultTasks, type UpgradeTasks } from "./tasks.ts";
import {
  abortUpgrade,
  buildUpgradePlan,
  continueUpgrade,
  type Io,
  runUpgrade,
} from "./upgrade.ts";
import {
  computeDriftReport,
  fetchUpstream,
  listUpstreamCommits,
  resolveBase,
  resolveRemoteUrl,
  tagAtCommit,
} from "./upstream.ts";

export const usage = `pnpm starter:upgrade [<tag|ref>] [options]

Linear release upgrades for forked starter apps (PRD 184).
Replaces fragile PRD cherry-picking with clean linear upgrades that preserve
all protected buyer app/ zones and independent app database migrations.

Commands:
  pnpm starter:upgrade                  Show status, available upstream updates & Core Drift Report
  pnpm starter:upgrade latest           Upgrade Core linearly to the latest upstream branch
  pnpm starter:upgrade v1.2.0           Upgrade Core linearly to a specific release tag or commit
  pnpm starter:upgrade --continue       Continue after resolving a Core conflict
  pnpm starter:upgrade --abort          Cancel an in-progress upgrade and return to your branch

Options:
  --check                               Check status & Core Drift Report only (default with no target)
  --dry-run                             Preview branch, files, migrations & excluded paths without changing git
  --upstream <remote|url>               Upstream git remote or URL (default: upstream)
  --upstream-branch <branch>            Upstream branch name (default: main)
  --base <commit>                       Override the upstream commit this fork started from
  --no-fetch                            Skip git fetch before reading upstream
  --no-verify                           Skip pnpm verify at the end of an upgrade
  -h, --help                            Show this help`;

type ParsedArgs = {
  help: boolean;
  check: boolean;
  dryRun: boolean;
  continueOp: boolean;
  abortOp: boolean;
  upstream: string;
  upstreamBranch: string;
  base?: string;
  noFetch: boolean;
  noVerify: boolean;
  target?: string;
};

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    help: false,
    check: false,
    dryRun: false,
    continueOp: false,
    abortOp: false,
    upstream: "upstream",
    upstreamBranch: "main",
    noFetch: false,
    noVerify: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "-h" || arg === "--help") parsed.help = true;
    else if (arg === "--check") parsed.check = true;
    else if (arg === "--dry-run") parsed.dryRun = true;
    else if (arg === "--continue") parsed.continueOp = true;
    else if (arg === "--abort") parsed.abortOp = true;
    else if (arg === "--no-fetch") parsed.noFetch = true;
    else if (arg === "--no-verify") parsed.noVerify = true;
    else if (arg === "--upstream") {
      parsed.upstream = argv[++i] ?? "";
      if (!parsed.upstream) throw new Error("--upstream requires a value.");
    } else if (arg === "--upstream-branch") {
      parsed.upstreamBranch = argv[++i] ?? "";
      if (!parsed.upstreamBranch) {
        throw new Error("--upstream-branch requires a value.");
      }
    } else if (arg === "--base") {
      parsed.base = argv[++i] ?? "";
      if (!parsed.base) throw new Error("--base requires a value.");
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option "${arg}". Run with --help for usage.`);
    } else if (!parsed.target) {
      parsed.target = arg;
    } else {
      throw new Error(`Unexpected argument "${arg}".`);
    }
  }

  return parsed;
}

export function runCli(
  argv: readonly string[],
  options: {
    cwd?: string;
    tasks?: UpgradeTasks;
    io?: Io;
  } = {},
): number {
  const cwd = options.cwd ?? process.cwd();
  const tasks = options.tasks ?? defaultTasks;
  const io: Io = options.io ?? {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };

  let args: ParsedArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }

  if (args.help) {
    io.out(usage);
    return 0;
  }

  const git = createGit(cwd);

  if (args.continueOp) return continueUpgrade(git, tasks, io);
  if (args.abortOp) return abortUpgrade(git, io);

  const inProgress = readUpgradeState(git);
  if (inProgress) {
    io.err(
      `An upgrade to ${inProgress.targetRef} is in progress on ${inProgress.upgradeBranch}. Run pnpm starter:upgrade --continue or --abort.`,
    );
    return 1;
  }

  let defaultTargetRef: string;
  let remoteUrl: string;
  try {
    if (args.noFetch) {
      remoteUrl = resolveRemoteUrl(git, args.upstream) ?? args.upstream;
      defaultTargetRef = `${args.upstream}/${args.upstreamBranch}`;
    } else {
      const fetched = fetchUpstream(git, args.upstream, args.upstreamBranch);
      defaultTargetRef = fetched.targetRef;
      remoteUrl = fetched.remoteUrl;
    }
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const requestedTarget =
    !args.target || args.target === "latest" ? defaultTargetRef : args.target;
  const targetSha = git.revParse(requestedTarget);
  if (!targetSha) {
    io.err(`Could not resolve upstream target "${requestedTarget}".`);
    return 1;
  }

  let base: ReturnType<typeof resolveBase>;
  try {
    base = resolveBase(git, targetSha, args.base);
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const version = tagAtCommit(git, targetSha);
  const commits = listUpstreamCommits(git, base.sha, targetSha);
  const drift = computeDriftReport(git, base.sha);
  const plan = buildUpgradePlan(
    git,
    base.sha,
    requestedTarget,
    targetSha,
    version,
  );

  // Status / --check mode (no target argument provided, or --check passed)
  if (!args.target || args.check) {
    const record = readReleaseRecord(cwd);
    io.out(`Starter upgrade status (${remoteUrl})`);
    io.out(
      `  Current base: ${base.sha.slice(0, 9)}${record?.version ? ` (${record.version})` : ""} [${base.source}]`,
    );
    io.out(
      `  Upstream target: ${targetSha.slice(0, 9)}${version ? ` (${version})` : ""} (${requestedTarget})`,
    );
    io.out("");

    if (commits.length === 0) {
      io.out("Up to date: no new upstream commits since your base.");
    } else {
      io.out(`Available upstream commits (${commits.length}):`);
      for (const c of commits.slice(-20)) {
        const tagBadge = c.tag ? ` [${c.tag}]` : "";
        io.out(`  ${c.shortSha} ${c.date}${tagBadge} ${c.subject}`);
      }
      if (commits.length > 20) {
        io.out(`  ... and ${commits.length - 20} earlier commits`);
      }
    }

    io.out("");
    io.out("Core Drift Report:");
    io.out(
      `  Protected buyer app/ files modified: ${drift.protectedFiles.length} (0 upgrade risk — preserved automatically)`,
    );
    io.out(
      `  Core files modified outside app/:    ${drift.coreFiles.length}${drift.coreFiles.length === 0 ? " (clean fork!)" : " (may conflict if changed upstream)"}`,
    );
    for (const file of drift.coreFiles.slice(0, 20)) {
      io.out(`    - ${file}`);
    }
    if (drift.coreFiles.length > 20) {
      io.out(`    ... and ${drift.coreFiles.length - 20} more`);
    }

    if (commits.length > 0) {
      io.out("");
      io.out("Next steps:");
      io.out("  pnpm starter:upgrade latest --dry-run");
      io.out("  pnpm starter:upgrade latest");
    }
    return 0;
  }

  if (args.dryRun) {
    io.out(`Dry run — would create branch: ${plan.upgradeBranch}`);
    io.out(
      `  From base ${plan.baseSha.slice(0, 9)} to ${plan.targetSha.slice(0, 9)}${plan.version ? ` (${plan.version})` : ""}`,
    );
    io.out(`  Core files updated:       ${plan.coreFiles.length}`);
    io.out(`  Core SQL migrations:      ${plan.coreMigrations.length}`);
    io.out(`  Protected buyer skipped:  ${plan.excludedProtected.length}`);
    io.out(`  Upstream records skipped: ${plan.excludedRecords.length}`);
    io.out(`  Dependencies changed:     ${plan.depsChanged ? "yes" : "no"}`);
    for (const file of plan.coreFiles.slice(0, 30)) io.out(`    M ${file}`);
    if (plan.coreFiles.length > 30) {
      io.out(`    ... and ${plan.coreFiles.length - 30} more`);
    }
    return 0;
  }

  return runUpgrade(
    git,
    plan,
    {
      upstream: remoteUrl,
      upstreamBranch: args.upstreamBranch,
      noVerify: args.noVerify,
    },
    tasks,
    io,
  );
}
