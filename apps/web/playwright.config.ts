import { defineConfig, devices } from "@playwright/test";

// WEB_PORT runs the suite against a dev server on another port, so parallel
// worktrees never test each other's build.
const origin = `http://127.0.0.1:${process.env.WEB_PORT || 4300}`;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  // CI retries a failed test once and reports it as flaky instead of
  // failing the build; the retry keeps a trace. Locally a failure fails.
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: origin, trace: "retain-on-failure" },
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
