/*
 * The docs coverage report (PRD 117): what the public docs cover of each
 * registry, what no doc covers, and which docs fell behind their sources,
 * read now from git. The same report Admin → Docs and the `docs_coverage`
 * agent tool show.
 *
 *   pnpm docs:coverage                   the report
 *   pnpm docs:coverage --check           fails on a regression (pnpm verify)
 *   pnpm docs:coverage --json            the report as JSON
 *   pnpm docs:coverage --write-baseline  holds coverage to today's counts
 *   pnpm docs:coverage --next            the docs autopilot's next work
 *   --kind <kind>   one kind's uncovered items      --limit <n>   per kind
 *
 * The check fails only on regressions (`coverageFailures`): a live feature
 * without its page or that no doc declares, a doc declaring a key its
 * registry doesn't have or a source glob matching no file, and coverage
 * below the committed baseline. Staleness is reported,
 * never failed: a stale doc is work, not a broken build.
 *
 * It builds the app without a database to read the OpenAPI document and the
 * agent tools, and reads the screens from the design manifest (rebuilt when
 * the code changed since it was written).
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  type DocsCoverage,
  type DocsCoverageItem,
  type DocsCoverageKind,
  type DocsStaleChange,
  docsCoverageKindInfo,
  docsCoverageKinds,
  docsCoversField,
} from "@repo/contracts";
import { createDatabase } from "@repo/db";
import buyerApp from "../src/app/index.js";
import { createApp } from "../src/app.js";
import { environmentSchema, readEnvironment } from "../src/config/env.js";
import { createAgentTools } from "../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../src/modules/agent-tools/tools.js";
import { createAuth } from "../src/modules/auth/auth.js";
import { createDesignManifest } from "../src/modules/design/manifest.js";
import {
  coverageFailures,
  createDocsCoverage,
  type DocsWork,
  nextDocsWork,
} from "../src/modules/docs/coverage.js";
import {
  docFiles,
  gitIn,
  hasGit,
  readDocsHistory,
  repoFiles,
} from "../src/modules/docs/git-history.js";
import { docsHistory, matchesAny } from "../src/modules/docs/history.js";
import { createPublicDocs } from "../src/modules/docs/service.js";
import type { OpenApiLike } from "../src/modules/handbook/reference.js";
import { writeFormattedJson } from "./write-json.js";

const { values: flags } = parseArgs({
  options: {
    check: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    "write-baseline": { type: "boolean", default: false },
    next: { type: "boolean", default: false },
    kind: { type: "string" },
    limit: { type: "string", default: "20" },
  },
});
const kind = flags.kind as DocsCoverageKind | undefined;
if (kind && !docsCoverageKinds.includes(kind)) {
  console.error(`--kind is one of ${docsCoverageKinds.join(", ")}`);
  process.exit(2);
}
const limit = Math.max(1, Number(flags.limit) || 20);

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const git = gitIn(root);
const inCheckout = hasGit(git);

// The docs and their declarations, with the history read now when there's a
// checkout to read it from.
const files = docFiles(root);
const now = new Date();
const history = inCheckout
  ? readDocsHistory({ git, files, now, live: true })
  : docsHistory;
const docs = createPublicDocs({ history });

// The app, built without a database (nothing here queries one), for the
// OpenAPI document; and the agent tools, the buyer's own included.
const env = readEnvironment({
  DATABASE_URL: "postgres://docs-coverage@127.0.0.1:1/unused",
  BETTER_AUTH_SECRET: "docs-coverage-reads-no-secrets-at-all-ever",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  LOG_LEVEL: "silent",
});
const { db, pool } = createDatabase(env.DATABASE_URL);
const app = createApp(db, createAuth(db, env), env);
const tools = createAgentTools(db, {
  appEvents: { app: buyerApp },
} as unknown as AgentToolServices).registry.all;
const design = createDesignManifest({ rebuild: true });

const coverage = createDocsCoverage({
  docs,
  openApi: async () =>
    (await (await app.request("/openapi.json")).json()) as OpenApiLike,
  environment: environmentSchema,
  tools: () => tools,
  manifest: () => design.get(),
  history,
});
const report = await coverage.report(
  inCheckout ? { stale: history.stale, asOf: now.toISOString() } : undefined,
);

// What only a checkout can tell: source globs that match no file.
const repo = repoFiles(root, inCheckout ? git : undefined);
const declared = await docs.declared();
for (const { doc, declares } of declared) {
  const missing = declares.sources.filter(
    (glob) => !repo.some((path) => matchesAny(path, [glob])),
  );
  if (missing.length)
    report.problems.push({
      slug: doc.slug,
      title: doc.title,
      kind: "sources",
      keys: missing,
    });
}

await pool.end().catch(() => undefined);

if (flags["write-baseline"]) {
  const out = fileURLToPath(
    new URL("../src/modules/docs/coverage-baseline.json", import.meta.url),
  );
  const counts = Object.fromEntries(
    report.kinds.map((each) => [each.kind, each.covered]),
  );
  writeFormattedJson(root, out, counts);
  console.log(`Wrote the coverage baseline: ${JSON.stringify(counts)}`);
  process.exit(0);
}

// The docs' slugs, for the live features' pages.
const failures = coverageFailures(report, {
  slugs: new Set(declared.map(({ doc }) => doc.slug)),
});

if (flags.next) {
  const work = nextDocsWork(report);
  console.log(flags.json ? JSON.stringify(work, null, 2) : describe(work));
} else if (flags.json) {
  console.log(JSON.stringify({ ...report, failures }, null, 2));
} else if (flags.check) {
  if (failures.length) {
    console.error("Docs coverage regressed:");
    for (const line of failures) console.error(`  - ${line}`);
  } else console.log(summary(report));
} else print(report, failures);

process.exit(flags.check && failures.length ? 1 : 0);

function summary(report: DocsCoverage) {
  const kinds = report.kinds
    .map(
      (each) =>
        `${docsCoverageKindInfo[each.kind].label.toLowerCase()} ${each.covered}/${each.total}`,
    )
    .join(", ");
  return `Docs coverage: ${kinds}; ${report.stale.length} stale docs.`;
}

// Declarations, not consts: the report is printed above, before a const
// here would be set.
function day(iso: string | null) {
  return iso ? iso.slice(0, 10) : "never";
}
function itemLine(item: DocsCoverageItem) {
  return `  - ${item.key}${item.label !== item.key ? `  ${item.label}` : ""}${item.group ? `  [${item.group}]` : ""}`;
}
function changeLine(change: DocsStaleChange) {
  return `${day(change.date)} ${change.commit ?? "branch"}  ${change.line}: ${change.files.join(", ")}${change.more ? ` +${change.more}` : ""}`;
}

function print(report: DocsCoverage, failures: string[]) {
  console.log(
    `${report.pages} docs, last changed ${day(report.updatedAt)}. Staleness as of ${day(report.staleAsOf)}.\n`,
  );
  for (const each of report.kinds) {
    if (kind && each.kind !== kind) continue;
    const info = docsCoverageKindInfo[each.kind];
    const baseline =
      each.baseline === null ? "" : ` (baseline ${each.baseline})`;
    console.log(
      `${info.label}: ${each.covered} of ${each.total} covered${baseline}. Declare with ${docsCoversField(each.kind)}.`,
    );
    for (const item of each.uncovered.slice(0, limit))
      console.log(itemLine(item));
    if (each.uncovered.length > limit)
      console.log(`  … and ${each.uncovered.length - limit} more`);
  }
  if (kind) return;
  console.log(`\nStale docs: ${report.stale.length}`);
  for (const page of report.stale) {
    console.log(`  ${page.slug} (last changed ${day(page.updatedAt)})`);
    for (const change of page.changes.slice(0, 5))
      console.log(`    ${changeLine(change)}`);
    if (page.changes.length > 5)
      console.log(`    … and ${page.changes.length - 5} more changes`);
  }
  if (report.undeclared.length)
    console.log(
      `\nDocs that declare nothing: ${report.undeclared.map((doc) => doc.slug).join(", ")}`,
    );
  if (failures.length) {
    console.log("\nRegressions (the check fails on these):");
    for (const line of failures) console.log(`  - ${line}`);
  }
}

/** The next work, for the docs autopilot (`--next`). */
function describe(work: DocsWork) {
  switch (work.work) {
    case "fix":
      return [
        "Next: fix the declarations the check fails on.",
        ...work.problems.map(
          (problem) =>
            `  - ${problem.slug}: ${problem.kind === "sources" ? "sources" : docsCoversField(problem.kind)} ${problem.keys.join(", ")}`,
        ),
      ].join("\n");
    case "refresh":
      return [
        `Next: refresh "${work.title}" (${work.slug}), last changed ${day(work.updatedAt)}. Since then:`,
        ...work.changes.map((change) => `  - ${changeLine(change)}`),
      ].join("\n");
    case "declare":
      return `Next: declare what "${work.title}" (${work.slug}) covers: it has no covers-* or sources lines.`;
    case "cover": {
      const info = docsCoverageKindInfo[work.kind];
      return [
        `Next: cover ${info.label.toLowerCase()}: ${work.uncovered.length} of ${work.total} have no doc. Declare with ${docsCoversField(work.kind)}.`,
        ...work.uncovered.map(itemLine),
      ].join("\n");
    }
    case "done":
      return "Docs coverage is complete and no doc is stale. Nothing left to do.";
  }
}
