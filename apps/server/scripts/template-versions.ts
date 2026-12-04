/*
 * Fingerprints of every version of every site template page (PRD 91), for
 * the site patch (src/modules/pages/template-patch.ts): a page whose
 * published copy matches one is still as the template left it, so the
 * patch may replace it. Read from each commit that changed the contracts
 * package, plus the working tree, and written to
 * src/modules/pages/template-versions.json. Run it whenever the
 * template's pages change:
 *
 *   pnpm --filter @repo/server site:versions
 *
 * It also lists `earlier`: every slug a released template had (the commits
 * on main, up to where this branch left it).
 *
 * And where each page came in, for telling a page a site deleted from one
 * a later release added: the released template's states are numbered in
 * the order main had them (each change to its pages is the next point, so
 * a commit that leaves the pages as they were isn't one, and a squash
 * merge doesn't renumber anything). `point` is this template's: the last
 * released one's, or the next if this branch changes the pages. `since`
 * is the point each slug first appeared at, and `points` the point each
 * fingerprint first did, by slug. The patch takes the newest point a site
 * is known to have reached (recorded when the template is installed or
 * patched, or read from its pages' fingerprints) and adds a missing page
 * only if it came in after that.
 *
 * Each page is fingerprinted as the patch writes it (templateContent with
 * `sampleSections`). A page that holds instances of the template's sample
 * components (PRD 78, parts A2 and B3) has a fingerprint for each set of
 * them a site could have (the rest drawn as plain layers,
 * withEachSampleSet), all at the same point.
 * And `components` lists the fingerprints of every version of each sample
 * component (its tree, props and variants, and its published copy), so the
 * patch knows an older template's copy from one a person changed.
 *
 * `sections` lists the fingerprints of every copy of the props of each
 * block whose words a release can rewrite on an edited page (the home
 * page's hero, refreshedSectionBlocks, PRD 115), so the patch gives a hero
 * the template's new words only where no person rewrote it.
 *
 * The patch brings an older copy up to the template in place, so every
 * instance on every page shows the new one at once, the site's own pages
 * included: it fails, writing nothing, if a sample component as it is now
 * drops a prop (or changes its kind, or drops one of its choices), a
 * variant or a layer that a released template's copy had, as those
 * instances' overrides would stop applying. Keep a sample's changes
 * additive: add a prop rather than rename one.
 *
 * Each commit's package is unpacked under packages/contracts/.versions (so
 * its imports resolve to the installed dependencies) and removed after. A
 * commit whose template can't be loaded is skipped and named.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  componentFingerprint,
  pageFingerprint,
  refreshedSectionBlocks,
  sectionFingerprint,
} from "../src/modules/pages/template-patch.js";

type TemplateModule = {
  siteTemplate?: { slug: string; title: string; description: string }[];
  /** `sampleSections` from PRD 78 part B3 on; earlier ones ignore it. */
  templateContent?: (
    page: unknown,
    options?: { sampleSections?: boolean },
  ) => unknown;
  withEachSampleSet?: (content: unknown) => unknown[];
  templateComponents?: { id: string; data: unknown }[];
  publishedCopy?: (data: unknown) => unknown;
  componentDrops?: (older: unknown, newer: unknown) => string[];
};
/**
 * A template's pages: each slug's fingerprints, the page as written first,
 * then with each other set of the sample components (none for most).
 */
type State = Map<string, string[]>;

const root = fileURLToPath(new URL("../../..", import.meta.url));
const contracts = join(root, "packages", "contracts");
const scratch = join(contracts, ".versions");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const list = (...args: string[]) =>
  git("rev-list", ...args, "--", "packages/contracts/src")
    .split("\n")
    .filter(Boolean);

const commits = list("--reverse", "HEAD");

// Released: reachable from where this branch left main (main itself on main).
const base = (() => {
  for (const ref of ["origin/main", "main"])
    try {
      return git("merge-base", "HEAD", ref);
    } catch {
      // No such branch here: try the next.
    }
  throw new Error("No main branch to tell released pages from new ones.");
})();
const released = new Set(list(base));
// The states main went through, in order: its own commits, not those of
// branches merged into it.
const mainline = list("--first-parent", "--reverse", base);

/** Each sample component's fingerprints, by id, from every template read. */
const componentPrints = new Map<string, Set<string>>();
/** Each refreshed block's props fingerprints, by block, from every template read. */
const sectionPrints = new Map<string, Set<string>>();
type Section = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
};
/** The refreshed blocks among a page's top-level sections, noted. */
const noteSections = (content: unknown) => {
  const tree = (content ?? {}) as Record<
    string,
    Section & { nodes?: string[] }
  >;
  for (const id of tree.ROOT?.nodes ?? []) {
    const node = tree[id];
    const block = node?.type?.resolvedName ?? "";
    if (!node || !refreshedSectionBlocks.has(block)) continue;
    const seen = sectionPrints.get(block) ?? new Set<string>();
    seen.add(sectionFingerprint(node));
    sectionPrints.set(block, seen);
  }
};
/** Each sample component's copies in released templates, by id and fingerprint. */
type Released = { commit: string; data: unknown };
const releasedSamples = new Map<string, Map<string, Released>>();
const stateOf = (mod: TemplateModule): State | null => {
  if (!mod.siteTemplate || !mod.templateContent) return null;
  for (const { id, data } of mod.templateComponents ?? []) {
    const seen = componentPrints.get(id) ?? new Set<string>();
    seen.add(componentFingerprint(data));
    if (mod.publishedCopy)
      seen.add(componentFingerprint(mod.publishedCopy(data)));
    componentPrints.set(id, seen);
  }
  return new Map(
    mod.siteTemplate.map((page) => {
      const content = mod.templateContent?.(page, { sampleSections: true });
      const sets = mod.withEachSampleSet?.(content) ?? [content];
      for (const each of sets) noteSections(each);
      return [
        page.slug,
        [
          ...new Set(
            sets.map((each) =>
              pageFingerprint({
                title: page.title,
                description: page.description,
                content: each,
              }),
            ),
          ),
        ],
      ];
    }),
  );
};
// A point is a change to the pages as written: their other sets follow.
const signature = (state: State) =>
  JSON.stringify(
    [...state.entries()]
      .map(([slug, prints]) => [slug, prints[0]])
      .sort(([a = ""], [b = ""]) => a.localeCompare(b)),
  );

const skipped: string[] = [];
const loaded = new Map<string, State | null>();
async function load(commit: string): Promise<State | null> {
  if (loaded.has(commit)) return loaded.get(commit) ?? null;
  let state: State | null = null;
  const has = git(
    "ls-tree",
    "--name-only",
    commit,
    "packages/contracts/src/site-template/",
  );
  if (has) {
    const dir = join(scratch, commit.slice(0, 12));
    mkdirSync(dir, { recursive: true });
    const archive = execFileSync(
      "git",
      ["archive", "--format=tar", commit, "packages/contracts/src"],
      { cwd: root, maxBuffer: 256 * 1024 * 1024 },
    );
    execFileSync("tar", ["-x", "-C", dir, "--strip-components=2"], {
      input: archive,
    });
    try {
      const mod = (await import(
        pathToFileURL(join(dir, "src", "index.ts")).href
      )) as TemplateModule;
      state = stateOf(mod);
      if (!state) skipped.push(`${commit.slice(0, 12)} (no site template)`);
      else if (released.has(commit))
        for (const { id, data } of mod.templateComponents ?? []) {
          const copies = releasedSamples.get(id) ?? new Map<string, Released>();
          const print = componentFingerprint(data);
          if (!copies.has(print)) copies.set(print, { commit, data });
          releasedSamples.set(id, copies);
        }
    } catch (error) {
      skipped.push(
        `${commit.slice(0, 12)} (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`,
      );
    }
  }
  loaded.set(commit, state);
  return state;
}

const versions = new Map<string, Set<string>>();
const earlier = new Set<string>();
const since = new Map<string, number>();
const points = new Map<string, Map<string, number>>();
const note = (state: State, point?: number) => {
  for (const [slug, prints] of state) {
    const seen = versions.get(slug) ?? new Set<string>();
    for (const print of prints) seen.add(print);
    versions.set(slug, seen);
    if (point === undefined) continue;
    if (!since.has(slug)) since.set(slug, point);
    const at = points.get(slug) ?? new Map<string, number>();
    for (const print of prints) if (!at.has(print)) at.set(print, point);
    points.set(slug, at);
  }
};

rmSync(scratch, { recursive: true, force: true });
let point = 0;
try {
  // Main's states, numbered: each change to the pages is the next point.
  let last = "";
  for (const commit of mainline) {
    const state = await load(commit);
    if (!state) continue;
    const now = signature(state);
    if (now !== last) point++;
    last = now;
    note(state, point);
  }
  // The template as it is now, so a patched site reads as up to date: the
  // last released point, or the next if this branch changes the pages.
  const contracts = (await import("@repo/contracts")) as TemplateModule;
  const current = stateOf(contracts);
  if (!current) throw new Error("The contracts package has no site template.");
  if (signature(current) !== last) point++;
  for (const commit of commits) {
    const state = await load(commit);
    if (!state) continue;
    if (released.has(commit)) {
      for (const slug of state.keys()) earlier.add(slug);
      // A branch merged into main: its fingerprints, at no point of their own.
      note(state);
    }
    // This branch's own commits come after everything released.
    else note(state, point);
  }
  note(current, point);
  // A sample component as it is now keeps everything a released copy had
  // (main's and the branches merged into it, all read by now).
  const drops = contracts.componentDrops;
  if (!drops) throw new Error("The contracts package has no componentDrops.");
  const breaks: string[] = [];
  for (const { id, data } of contracts.templateComponents ?? [])
    for (const { commit, data: was } of releasedSamples.get(id)?.values() ??
      []) {
      const dropped = drops(was, data);
      if (dropped.length)
        breaks.push(
          `${id} drops ${dropped.join(", ")}, which its copy at ${commit.slice(0, 12)} had`,
        );
    }
  if (breaks.length)
    throw new Error(
      `A sample component dropped something a released template's copy had, so the site patch would break the overrides of instances on sites' own pages. Put it back (add, don't rename or remove):\n  ${breaks.join("\n  ")}`,
    );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const out = fileURLToPath(
  new URL("../src/modules/pages/template-versions.json", import.meta.url),
);
const bySlug = <T>(map: Map<string, T>) =>
  [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
const sorted = Object.fromEntries(
  bySlug(versions).map(([slug, prints]) => [slug, [...prints].sort()]),
);
writeFileSync(
  out,
  `${JSON.stringify(
    {
      commits: commits.length,
      point,
      earlier: [...earlier].sort(),
      since: Object.fromEntries(bySlug(since)),
      versions: sorted,
      points: Object.fromEntries(
        bySlug(points).map(([slug, at]) => [
          slug,
          Object.fromEntries(bySlug(at)),
        ]),
      ),
      components: Object.fromEntries(
        bySlug(componentPrints).map(([id, prints]) => [id, [...prints].sort()]),
      ),
      sections: Object.fromEntries(
        bySlug(sectionPrints).map(([block, prints]) => [
          block,
          [...prints].sort(),
        ]),
      ),
    },
    null,
    2,
  )}\n`,
);
// In the repository's own format, so a run with nothing new changes nothing.
execFileSync("pnpm", ["exec", "biome", "format", "--write", out], {
  cwd: root,
  stdio: "ignore",
});
const total = Object.values(sorted).reduce((sum, list) => sum + list.length, 0);
console.log(
  `Wrote ${total} fingerprints of ${Object.keys(sorted).length} template pages from ${commits.length} commits; ${earlier.size} slugs were released before. This template is point ${point}.`,
);
for (const line of skipped) console.log(`  skipped ${line}`);
