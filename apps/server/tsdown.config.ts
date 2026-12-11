import { defineConfig } from "tsdown";

// The workshop's code dock (PRD 108, part B) reads source files, so it must
// never ship: SERVER_BUILD drops the branch that mounts it (app.ts), and
// the build fails if its refusal, which only that module holds, is still
// in the bundle. It's `notLocalMessage` word for word: the config loader
// can't import the module, so tests/unit/design-source.test.ts checks the
// two match. Compare with main's route (PRD 110, part B, design/main-build.ts)
// sits behind the dock's gate (`localAdmin`), so the same check keeps it
// out.
const devOnlyMarker = "The code dock only answers requests from this machine.";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/migrate.ts",
    "src/demos-apply.ts",
    "src/site-patch.ts",
    { "demo-sample-data": "scripts/demo-sample-data.ts" },
    // The booking calendar's reader runs in a worker thread, loaded from
    // dist/calendar-worker.mjs beside the bundle (bookings/calendar.ts).
    { "calendar-worker": "src/modules/bookings/calendar-worker.ts" },
  ],
  format: "esm",
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  dts: false,
  deps: { alwaysBundle: [/^@repo\//] },
  env: { SERVER_BUILD: "production" },
  // A hook is recorded and retried by its function's name (PRD 105), so
  // bundling mustn't rename functions.
  outputOptions: { keepNames: true },
  hooks: {
    "build:done": ({ chunks }) => {
      for (const chunk of chunks)
        if (chunk.type === "chunk" && chunk.code.includes(devOnlyMarker))
          throw new Error(
            `${chunk.fileName} holds the code dock's route, which reads source files: production must never serve them.`,
          );
    },
  },
});
