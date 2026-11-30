// Brings the site's pages up to the site template (PRD 91; see
// modules/pages/template-patch.ts): adds missing pages, replaces pages
// nobody has changed, and adds the template's new sections to the draft of
// pages that were edited. A dry run unless told `--apply`. Run inside the
// server's container, where its database is:
//
//   node apps/server/dist/site-patch.mjs                  # what it would do
//   node apps/server/dist/site-patch.mjs --apply          # do it
//   node apps/server/dist/site-patch.mjs --skip pricing   # leave a page be
//
// `--skip <slug>` (or its address, like /pricing) can be given more than
// once. Locally: pnpm --filter @repo/server site:patch [--apply]. It prints
// the report; nothing it prints holds a password or key.
import { siteTemplate, slugFromPath } from "@repo/contracts";
import { createDatabase } from "@repo/db";
import {
  describeSitePatch,
  pageFingerprint,
  runSitePatch,
  templateRows,
} from "./modules/pages/template-patch.js";
import templateVersions from "./modules/pages/template-versions.json" with {
  type: "json",
};

const usage =
  "Usage: node apps/server/dist/site-patch.mjs [--apply] [--skip <slug>]...";
const args = process.argv.slice(2);
let apply = false;
const skip: string[] = [];
const problems: string[] = [];
for (let index = 0; index < args.length; index++) {
  const arg = args[index] as string;
  if (arg === "--apply") apply = true;
  else if (arg === "--skip" || arg.startsWith("--skip=")) {
    const value = arg === "--skip" ? args[++index] : arg.slice(7);
    if (!value || value.startsWith("--"))
      problems.push("--skip needs a page's slug, like --skip pricing");
    else skip.push(slugFromPath(value));
  } else problems.push(`Unknown argument ${arg}`);
}
const slugs = new Set(siteTemplate.map((page) => page.slug));
for (const slug of skip)
  if (!slugs.has(slug)) problems.push(`No template page has the slug ${slug}`);
const url = process.env.DATABASE_URL;
if (problems.length || !url) {
  console.error(
    problems.length ? `${problems.join(". ")}. ${usage}` : "Set DATABASE_URL.",
  );
  process.exit(1);
}
const known = templateVersions.versions as Record<string, string[]>;
const stale = templateRows().filter(
  (page) => !known[page.slug]?.includes(pageFingerprint(page)),
);
if (stale.length)
  console.warn(
    `The fingerprints on record are older than the template (${stale.length} pages), so pages from the newest release count as edited. Refresh them with pnpm --filter @repo/server site:versions.`,
  );
const { db, pool } = createDatabase(url);
try {
  const actions = await runSitePatch(db, { apply, skip });
  console.log(describeSitePatch(actions, { apply }));
} catch (error) {
  console.error(
    `The site patch stopped, and nothing was written: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
