/*
 * Docs coverage (PRD 117): what the public docs cover of each registry the
 * code already has, what no doc covers, and which docs have fallen behind
 * their sources. The registries are read from the code, never from a list:
 *
 * - features: the feature catalogue's live features;
 * - screens: the app's and admin panel's routes, from the design manifest;
 * - settings: the settings the product stores, one per `…SettingsSchema`
 *   the contracts export;
 * - tools: the agent tool registry, the buyer's own tools included;
 * - api: the OpenAPI document's tags;
 * - env: the server's environment schema.
 *
 * Admin → Docs, the `docs_coverage` agent tool and `pnpm docs:coverage`
 * all read this report. Staleness is the committed history's (as of the
 * main commit it was written at) unless a live reading from git is given.
 */
import * as contracts from "@repo/contracts";
import {
  type DesignManifest,
  type DocDeclarations,
  type DocsCoverage,
  type DocsCoverageItem,
  type DocsCoverageKind,
  type DocsCoverageProblem,
  type DocsStaleChange,
  type DocsStalePage,
  docsCoverageKindInfo,
  docsCoverageKinds,
  docsCoversField,
  featureGroupInfo,
  featureIndex,
  isLive,
} from "@repo/contracts";
import type { z } from "zod";
import type { OpenApiLike } from "../handbook/reference.js";
import baselineFile from "./coverage-baseline.json" with { type: "json" };
import { type DocsHistory, docsHistory } from "./history.js";
import { latestOf } from "./service.js";

export type DocsRegistry = Record<DocsCoverageKind, DocsCoverageItem[] | null>;
export type CoverageBaseline = Partial<Record<DocsCoverageKind, number>>;

/** The committed baseline: covered counts the check holds coverage to. */
const coverageBaseline: CoverageBaseline = baselineFile;

const humanize = (name: string) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const kebab = (name: string) =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** The live features, by key, in the catalogue's order. */
function featureItems(): DocsCoverageItem[] {
  return featureIndex.filter(isLive).map((feature) => ({
    key: feature.key,
    label: feature.name,
    group: featureGroupInfo[feature.group].name,
  }));
}

// The screens docs cover: the app's, the sign-in pages and the admin
// panel's. Site pages are the site's own, documented by the editor's docs.
const screenGroups = new Set(["Sign-in", "Signed in", "Admin"]);

/**
 * Every app and admin screen, by address: routes with a component of their
 * own, an index and its layout once, without the frames only the workshop
 * opens (an address built in code).
 */
export function screenItems(manifest: DesignManifest): DocsCoverageItem[] {
  const seen = new Map<string, DocsCoverageItem>();
  for (const record of manifest.records) {
    if (record.kind !== "route" || !record.path || !record.module) continue;
    if (!screenGroups.has(record.group) || record.path.includes("{")) continue;
    const key = record.path.replace(/(.)\/+$/, "$1");
    if (!seen.has(key)) seen.set(key, { key, label: key, group: record.group });
  }
  return [...seen.values()];
}

const settingsExport = /^([a-z][A-Za-z0-9]*)Settings(?:Input)?Schema$/;

/** Each settings object the product stores, from the contracts' schemas. */
export function settingsItems(
  exported: Record<string, unknown> = contracts,
): DocsCoverageItem[] {
  const names = new Set<string>();
  for (const name of Object.keys(exported)) {
    const base = settingsExport.exec(name)?.[1];
    if (base) names.add(base);
  }
  return [...names].sort().map((name) => ({
    key: kebab(name),
    label: `${humanize(name)} settings`,
  }));
}

/** Every tag an operation in the OpenAPI document carries. */
export function apiItems(document: OpenApiLike): DocsCoverageItem[] {
  const tags = new Set<string>();
  for (const item of Object.values(document.paths ?? {}))
    for (const operation of Object.values(item ?? {})) {
      const listed = (operation as { tags?: unknown }).tags;
      if (Array.isArray(listed))
        for (const tag of listed) if (typeof tag === "string") tags.add(tag);
    }
  return [...tags]
    .sort((a, b) => a.localeCompare(b))
    .map((tag) => ({ key: tag, label: tag }));
}

export function envItems(schema: z.ZodObject): DocsCoverageItem[] {
  return Object.keys(schema.shape).map((name) => ({ key: name, label: name }));
}

type AgentToolLike = { name: string; title: string; audience: string };

function toolItems(tools: AgentToolLike[]): DocsCoverageItem[] {
  return tools.map((tool) => ({
    key: tool.name,
    label: tool.title,
    group: tool.audience,
  }));
}

export type DeclaredDoc = {
  doc: Pick<contracts.Doc, "slug" | "title" | "source" | "updatedAt">;
  declares: DocDeclarations;
};

/** The report, from the registries, the docs' declarations and staleness. */
export function coverageReport({
  registry,
  declared,
  stale,
  staleAsOf,
  baseline = {},
}: {
  registry: DocsRegistry;
  declared: DeclaredDoc[];
  /** What changed in each stale doc's sources, by the doc's file. */
  stale: Record<string, DocsStaleChange[]>;
  staleAsOf: string | null;
  baseline?: CoverageBaseline;
}): DocsCoverage {
  const problems: DocsCoverageProblem[] = [];
  const kinds = docsCoverageKinds.map((kind) => {
    const items = registry[kind] ?? [];
    const keys = new Set(items.map((item) => item.key));
    const covered = new Set<string>();
    for (const { doc, declares } of declared) {
      const unknown: string[] = [];
      for (const key of declares.covers[kind]) {
        if (keys.has(key)) covered.add(key);
        else unknown.push(key);
      }
      // A registry this server can't read (no design manifest) can't say
      // a key is wrong.
      if (unknown.length && registry[kind])
        problems.push({
          slug: doc.slug,
          title: doc.title,
          kind,
          keys: unknown,
        });
    }
    return {
      kind,
      covered: covered.size,
      total: items.length,
      uncovered: items.filter((item) => !covered.has(item.key)),
      baseline: baseline[kind] ?? null,
    };
  });
  const bySource = new Map(declared.map(({ doc }) => [doc.source, doc]));
  // Each doc's changes are newest first, so its last is its oldest.
  const oldest = (changes: DocsStaleChange[]) => changes.at(-1)?.date ?? "";
  const stalePages = Object.entries(stale)
    .flatMap(([file, changes]) => {
      const doc = bySource.get(file);
      if (!doc || !changes.length) return [];
      const { slug, title, updatedAt } = doc;
      return [{ slug, title, updatedAt, changes }];
    })
    // The stalest first: the one waiting longest on a change.
    .sort((a, b) => oldest(a.changes).localeCompare(oldest(b.changes)));
  return {
    pages: declared.length,
    updatedAt: latestOf(declared.map(({ doc }) => doc)),
    staleAsOf,
    kinds,
    stale: stalePages,
    problems,
    undeclared: declared
      .filter(
        ({ declares }) =>
          !declares.sources.length &&
          docsCoverageKinds.every((kind) => !declares.covers[kind].length),
      )
      .map(({ doc }) => ({ slug: doc.slug, title: doc.title })),
  };
}

/**
 * What fails `pnpm docs:coverage --check`, regressions only:
 * - a live feature whose catalogue page isn't in the docs;
 * - a live feature no doc declares in `covers-features`;
 * - a declared key its registry doesn't have, or a source glob that matches
 *   no file;
 * - a kind covered below its baseline.
 * Stale docs never fail it.
 */
export function coverageFailures(
  report: DocsCoverage,
  {
    slugs,
    features = featureIndex.filter(isLive),
  }: {
    /** The docs' slugs, originals only. */
    slugs: ReadonlySet<string>;
    features?: readonly Pick<contracts.FeatureSummary, "key" | "docs">[];
  },
): string[] {
  const uncovered = new Set(
    report.kinds
      .find((each) => each.kind === "features")
      ?.uncovered.map((item) => item.key),
  );
  return [
    ...features.flatMap((feature) => {
      if (!slugs.has(feature.docs))
        return [
          `The live feature "${feature.key}" names the doc "${feature.docs}", which isn't in docs/public.`,
        ];
      if (uncovered.has(feature.key))
        return [
          `The live feature "${feature.key}" isn't declared by any doc. Add it to ${docsCoversField("features")} in "${feature.docs}".`,
        ];
      return [];
    }),
    ...report.problems.map((problem) =>
      problem.kind === "sources"
        ? `${problem.slug}: these sources match no file: ${problem.keys.join(", ")}`
        : `${problem.slug}: ${docsCoversField(problem.kind)} names what isn't there: ${problem.keys.join(", ")}`,
    ),
    ...report.kinds.flatMap((each) =>
      each.baseline !== null && each.covered < each.baseline
        ? [
            `${docsCoverageKindInfo[each.kind].label}: ${each.covered} covered, below the baseline of ${each.baseline}. Cover them again, or run pnpm docs:coverage --write-baseline if the drop is meant.`,
          ]
        : [],
    ),
  ];
}

/** The docs autopilot's next piece of work (`pnpm docs:coverage --next`). */
export type DocsWork =
  | { work: "fix"; problems: DocsCoverage["problems"] }
  | ({ work: "refresh" } & DocsStalePage)
  | { work: "declare"; slug: string; title: string }
  | {
      work: "cover";
      kind: DocsCoverageKind;
      total: number;
      uncovered: DocsCoverageItem[];
    }
  | { work: "done" };

/**
 * What a docs autopilot round does next, in this order: fix declarations
 * the check fails on; cover live features no doc declares, which fail it
 * too; refresh the stalest doc, since a doc behind its code
 * may now be wrong; make a doc that declares nothing say what it covers;
 * cover the kind with the most items no doc covers. With none of those
 * left, the docs are done and the autopilot stops.
 */
export function nextDocsWork(report: DocsCoverage): DocsWork {
  if (report.problems.length) return { work: "fix", problems: report.problems };
  // A live feature no doc declares fails the check too, so it comes next.
  const features = report.kinds.find((each) => each.kind === "features");
  if (features?.uncovered.length)
    return {
      work: "cover",
      kind: "features",
      total: features.total,
      uncovered: features.uncovered,
    };
  const [stalest] = report.stale;
  if (stalest) return { work: "refresh", ...stalest };
  const [undeclared] = report.undeclared;
  if (undeclared) return { work: "declare", ...undeclared };
  const gap = report.kinds
    .filter((each) => each.uncovered.length)
    .sort((a, b) => b.uncovered.length - a.uncovered.length)[0];
  if (gap)
    return {
      work: "cover",
      kind: gap.kind,
      total: gap.total,
      uncovered: gap.uncovered,
    };
  return { work: "done" };
}

type DocsCoverageInputs = {
  docs: { declared: () => Promise<DeclaredDoc[]> };
  openApi: () => Promise<OpenApiLike>;
  environment: z.ZodObject;
  tools: () => AgentToolLike[];
  /** The design manifest, for the screens; null when it isn't built. */
  manifest: () => Promise<DesignManifest | null>;
  history?: DocsHistory;
  baseline?: CoverageBaseline;
};

export function createDocsCoverage(inputs: DocsCoverageInputs) {
  const history = inputs.history ?? docsHistory;
  // Everything but the screens is fixed while the server runs: read it once
  // (the OpenAPI document is the costly part). The manifest can be rebuilt.
  let fixed: Promise<Omit<DocsRegistry, "screens">> | undefined;
  const readFixed = async () => ({
    features: featureItems(),
    settings: settingsItems(),
    tools: toolItems(inputs.tools()),
    api: apiItems(await inputs.openApi()),
    env: envItems(inputs.environment),
  });
  async function registry(): Promise<DocsRegistry> {
    fixed ??= readFixed().catch((error) => {
      fixed = undefined;
      throw error;
    });
    const [known, manifest] = await Promise.all([fixed, inputs.manifest()]);
    return { ...known, screens: manifest ? screenItems(manifest) : null };
  }
  return {
    /**
     * The report. `live` replaces the committed history's staleness with
     * one read now from git (`pnpm docs:coverage`).
     */
    async report(live?: {
      stale: Record<string, DocsStaleChange[]>;
      asOf: string;
    }) {
      const [reg, declared] = await Promise.all([
        registry(),
        inputs.docs.declared(),
      ]);
      return coverageReport({
        registry: reg,
        declared,
        stale: live?.stale ?? history.stale,
        staleAsOf: live?.asOf ?? history.base?.date ?? null,
        baseline: inputs.baseline ?? coverageBaseline,
      });
    },
  };
}
export type DocsCoverageService = ReturnType<typeof createDocsCoverage>;
