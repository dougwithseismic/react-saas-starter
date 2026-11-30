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
 * on main, up to where this branch left it). A page missing from a site
 * with one of those slugs was deleted there, so the patch doesn't add it
 * back; only pages new since main are added.
 *
 * Each commit's package is unpacked under packages/contracts/.versions (so
 * its imports resolve to the installed dependencies) and removed after. A
 * commit whose template can't be loaded is skipped and named.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pageFingerprint } from "../src/modules/pages/template-patch.js";

type TemplateModule = {
  siteTemplate?: { slug: string; title: string; description: string }[];
  templateContent?: (page: unknown) => unknown;
};

const root = fileURLToPath(new URL("../../..", import.meta.url));
const contracts = join(root, "packages", "contracts");
const scratch = join(contracts, ".versions");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const commits = git(
  "rev-list",
  "--reverse",
  "HEAD",
  "--",
  "packages/contracts/src",
)
  .split("\n")
  .filter(Boolean);

// Released: reachable from where this branch left main (main itself on main).
const released = (() => {
  for (const ref of ["origin/main", "main"])
    try {
      const base = git("merge-base", "HEAD", ref);
      return new Set(
        git("rev-list", base, "--", "packages/contracts/src")
          .split("\n")
          .filter(Boolean),
      );
    } catch {
      // No such branch here: try the next.
    }
  throw new Error("No main branch to tell released pages from new ones.");
})();

const versions = new Map<string, Set<string>>();
const earlier = new Set<string>();
const note = (mod: TemplateModule, wasReleased = false) => {
  if (!mod.siteTemplate || !mod.templateContent) return false;
  for (const page of mod.siteTemplate) {
    if (wasReleased) earlier.add(page.slug);
    const print = pageFingerprint({
      title: page.title,
      description: page.description,
      content: mod.templateContent(page),
    });
    const seen = versions.get(page.slug) ?? new Set<string>();
    seen.add(print);
    versions.set(page.slug, seen);
  }
  return true;
};

const skipped: string[] = [];
rmSync(scratch, { recursive: true, force: true });
try {
  for (const commit of commits) {
    const has = git(
      "ls-tree",
      "--name-only",
      commit,
      "packages/contracts/src/site-template/",
    );
    if (!has) continue;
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
      if (!note(mod, released.has(commit)))
        skipped.push(`${commit.slice(0, 12)} (no site template)`);
    } catch (error) {
      skipped.push(
        `${commit.slice(0, 12)} (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`,
      );
    }
  }
  // And the template as it is now, so a patched site reads as up to date.
  note((await import("@repo/contracts")) as TemplateModule);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const out = fileURLToPath(
  new URL("../src/modules/pages/template-versions.json", import.meta.url),
);
const sorted = Object.fromEntries(
  [...versions.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slug, prints]) => [slug, [...prints].sort()]),
);
writeFileSync(
  out,
  `${JSON.stringify(
    {
      commits: commits.length,
      earlier: [...earlier].sort(),
      versions: sorted,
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
  `Wrote ${total} fingerprints of ${Object.keys(sorted).length} template pages from ${commits.length} commits; ${earlier.size} slugs were released before.`,
);
for (const line of skipped) console.log(`  skipped ${line}`);
