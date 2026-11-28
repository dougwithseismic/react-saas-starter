import { defineConfig, devices } from "@playwright/test";

// WEB_PORT runs the suite against a dev server on another port, so parallel
// worktrees never test each other's build.
const origin = `http://127.0.0.1:${process.env.WEB_PORT || 4300}`;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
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
