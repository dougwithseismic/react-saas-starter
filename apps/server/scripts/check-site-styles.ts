/*
 * The stylesheet guard, run by `pnpm verify` after the build (PRD 69): fails
 * when a server-rendered site page, composed from the real web build, would
 * not link every stylesheet it needs. See src/modules/seo/style-guard.ts.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Manifest } from "../src/modules/seo/renderer.js";
import { checkSiteStyles } from "../src/modules/seo/style-guard.js";

const dist = fileURLToPath(new URL("../../web/dist", import.meta.url));
const manifestPath = join(dist, ".vite", "manifest.json");
if (!existsSync(manifestPath)) {
  console.error(
    `Stylesheet guard: ${manifestPath} is missing. Build the web app first (pnpm build).`,
  );
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
const html = readFileSync(join(dist, "index.html"), "utf8");
const written = readdirSync(join(dist, "assets"))
  .filter((file) => file.endsWith(".css"))
  .map((file) => `/assets/${file}`);

const { missingRoutes, unlinked, linked } = checkSiteStyles({
  manifest,
  html,
  written,
});
for (const href of linked)
  if (!existsSync(join(dist, href)))
    unlinked.push(`${href} (linked, but the build didn't write it)`);
if (missingRoutes.length || unlinked.length) {
  console.error("Stylesheet guard failed: site pages would paint unstyled.");
  for (const route of missingRoutes)
    console.error(
      `  ${route} is not in the manifest: update siteRouteModules in style-guard.ts`,
    );
  for (const href of unlinked)
    console.error(`  ${href} is not linked by a server-rendered page`);
  process.exit(1);
}
console.log(
  `Stylesheet guard: server-rendered pages link all ${linked.length} stylesheets.`,
);
