import { defineConfig, devices } from "@playwright/test";

// WEB_PORT runs the suite against a dev server on another port, so parallel
// worktrees never test each other's build.
const origin = `http://127.0.0.1:${process.env.WEB_PORT || 4300}`;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  // CI retries a failed test twice and reports it as flaky instead of
  // failing the build; the retry keeps a trace. The shared runner's WebKit
  // occasionally fails a lazy chunk import or an animation wait twice in a
  // row under load, which blocked merges on unrelated tests. Locally a
  // failure fails.
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: origin,
    trace: "retain-on-failure",
    // The site's service worker (PRD 102, part D) would answer pages and
    // build files ahead of a spec's routes; install.spec.ts allows it.
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command: "pnpm dev",
    url: origin,
    reuseExistingServer: !process.env.CI,
  },
});
