import { defineConfig, devices } from "@playwright/test";

// `pnpm test:visual` (PRD 108, part C2): every workshop state, at each of
// its widths, against the baselines in tests/visual/baselines. Start it
// with `pnpm test:visual` (tests/visual/run.ts), which writes the list of
// entries first; `--update` rewrites the baselines that changed. Like the
// e2e suite it runs against the dev server with the API stubbed, on
// WEB_PORT when set.
const origin = `http://127.0.0.1:${process.env.WEB_PORT || 4300}`;
export default defineConfig({
  testDir: "./tests/visual",
  testMatch: "*.spec.ts",
  outputDir: "./test-results/visual",
  fullyParallel: true,
  retries: 0,
  // A missing baseline fails; only `--update` writes one.
  updateSnapshots: "none",
  // Baselines are drawn by Chromium on macOS, where the merge gate runs:
  // another platform's text renders differently, so it has its own folder.
  snapshotPathTemplate: "{testDir}/baselines/{platform}/{arg}{ext}",
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      // Any changed pixel fails; `threshold` only absorbs anti-aliasing.
      maxDiffPixels: 0,
    },
  },
  use: {
    baseURL: origin,
    // The diff image explains a failure; pass `--trace on` to dig deeper.
    trace: "off",
    colorScheme: "light",
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], deviceScaleFactor: 1 },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: origin,
    reuseExistingServer: !process.env.CI,
  },
});
