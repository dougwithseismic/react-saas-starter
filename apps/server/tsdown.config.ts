import { defineConfig } from "tsdown";
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/migrate.ts",
    "src/demos-apply.ts",
    "src/site-patch.ts",
  ],
  format: "esm",
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  dts: false,
  deps: { alwaysBundle: [/^@repo\//] },
  // A hook is recorded and retried by its function's name (PRD 105), so
  // bundling mustn't rename functions.
  outputOptions: { keepNames: true },
});
