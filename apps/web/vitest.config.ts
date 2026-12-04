import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    // A file's first server render loads the app's modules, which can take
    // longer than vitest's default 5 s while builds or other suites run.
    testTimeout: 30_000,
  },
});
