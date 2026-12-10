/*
 * pnpm demos:record [feature…] (PRD 89): records a clip of each feature
 * (recipes/), and of each sample-course lesson (`lessonRecipes`, PRD 99
 * part B2), from a local production build, on a freshly staged copy of
 * the demo organisation's sample data, and writes it to
 * demos/out/<feature>/: an H.264 MP4 and a VP9 WebM, 1080 lines high, a
 * JPEG poster, WebVTT captions and manifest.json. demos/out is git-ignored;
 * `pnpm demos:publish` puts the clips in the media library.
 *
 *   DEMOS_RECORD_DATABASE_URL=postgres://starter:…@127.0.0.1:5499/starter_demos \
 *     pnpm demos:record                   # every clip
 *   … pnpm demos:record affiliates        # one clip
 *   … pnpm demos:record --no-build        # reuse the last build
 *
 * DEMOS_RECORD_DATABASE_URL is reset: it must be on this machine and named
 * for demos, never the app's own (see demos-stage.ts). The clips show the
 * app at https://starter.withseismic.com: the browser maps that name, and
 * only that name, to the local front door on DEMOS_WEB_PORT (7500 unless
 * set; the API is on DEMOS_API_PORT, 5996), and every other withseismic.com
 * name to nowhere, so a recording can't reach production. It never reads a
 * .env file or uses a bucket, Stripe or email: see stack.ts.
 */
import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { demoFiles } from "@repo/contracts";
import { Director } from "./director";
import { clipManifest } from "./manifest";
import { recipes as featureRecipes, lessonRecipes } from "./recipes";
import { clipSize, Recorder } from "./recorder";
import { build, demoSite, repoRoot, type Session, startStack } from "./stack";

// The feature clips, then the sample course's lesson clips (PRD 99, part B2).
const recipes = [...featureRecipes, ...lessonRecipes];

async function main() {
  const args = process.argv.slice(2);
  const wanted = args.filter((arg) => !arg.startsWith("--"));
  const unknown = wanted.filter(
    (feature) => !recipes.some((recipe) => recipe.feature === feature),
  );
  if (unknown.length)
    throw new Error(
      `No recipe for ${unknown.join(", ")}. Recipes: ${recipes.map((recipe) => recipe.feature).join(", ")}`,
    );
  // A stub has no steps yet (PRD 91): every clip skips them, and naming
  // one says to write it first.
  const stubs = recipes.filter(
    (recipe) => recipe.stub && wanted.includes(recipe.feature),
  );
  if (stubs.length)
    throw new Error(
      `${stubs.map((recipe) => recipe.feature).join(", ")} ${stubs.length === 1 ? "is a stub" : "are stubs"}: write the steps in apps/web/tests/demos/recipes/ first.`,
    );
  const chosen = wanted.length
    ? recipes.filter((recipe) => wanted.includes(recipe.feature))
    : recipes.filter((recipe) => !recipe.stub);
  const skipped = wanted.length ? 0 : recipes.length - chosen.length;
  if (skipped) console.log(`Skipping ${skipped} recipes that are still stubs.`);
  for (const tool of ["ffmpeg", "ffprobe"])
    try {
      execFileSync(tool, ["-version"], { stdio: "ignore" });
    } catch {
      throw new Error(`${tool} isn't installed (brew install ffmpeg)`);
    }

  const root = repoRoot();
  const out = join(root, "demos/out");
  if (!args.includes("--no-build")) await build(root);
  const webPort = Number(process.env.DEMOS_WEB_PORT ?? 7500);
  const stack = await startStack({
    root,
    webPort,
    apiPort: Number(process.env.DEMOS_API_PORT ?? 5996),
    logs: join(out, ".logs"),
  });
  // Production's name, here; its other names, nowhere. The browser trusts
  // the run's certificate itself: leaving it to ignoreHTTPSErrors alone
  // sometimes fails a stylesheet or font with ERR_TOO_MANY_RETRIES, and
  // the page records unstyled.
  const browser = await chromium.launch({
    args: [
      `--host-resolver-rules=MAP ${demoSite} 127.0.0.1:${webPort}, MAP *.withseismic.com ~NOTFOUND, MAP withseismic.com ~NOTFOUND`,
      `--ignore-certificate-errors-spki-list=${stack.certificateKey}`,
    ],
  });
  // --keep-going: a clip that fails is reported at the end, and the rest
  // still record.
  const keepGoing = args.includes("--keep-going");
  const failed: string[] = [];
  try {
    for (const recipe of chosen) {
      console.log(`Recording ${recipe.feature}…`);
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        locale: "en-US",
        timezoneId: "Europe/London",
        colorScheme: "light",
        reducedMotion: "no-preference",
        permissions: ["clipboard-read", "clipboard-write"],
        // The front door's certificate is made for the run.
        ignoreHTTPSErrors: true,
      });
      const session: Session = stack.sessions[recipe.as];
      const host = new URL(stack.origin).hostname;
      await context.addCookies(
        session.map((cookie) => ({
          ...cookie,
          domain: host,
          path: "/",
          // Production's cookies are Secure, and this is HTTPS.
          secure: true,
          httpOnly: true,
          sameSite: "Lax" as const,
        })),
      );
      const page = await context.newPage();
      await Director.prepare(page);
      const dir = join(out, recipe.feature);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const recorder = new Recorder(page, join(out, ".frames", recipe.feature));
      const director = new Director(
        page,
        recorder,
        stack.origin,
        recipe.feature,
      );
      const recordedAt = new Date();
      await recorder.begin();
      try {
        await recipe.run(director);
      } catch (error) {
        if (!keepGoing) throw error;
        const message = error instanceof Error ? error.message : String(error);
        failed.push(`${recipe.feature}: ${message.split("\n")[0]}`);
        console.log(`  failed: ${message.split("\n").slice(0, 3).join(" / ")}`);
        continue;
      } finally {
        await recorder.stop();
        await context.close();
      }
      const files = demoFiles(recipe.feature);
      const duration = await recorder.encode(dir, files);
      const manifest = clipManifest(recipe, { duration, recordedAt }, clipSize);
      await writeFile(
        join(dir, "manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
      console.log(`  ${dir} (${duration.toFixed(1)}s)`);
    }
    if (failed.length)
      throw new Error(
        `${failed.length} of ${chosen.length} clips failed:\n${failed.join("\n")}`,
      );
  } finally {
    await browser.close();
    await stack.stop();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
