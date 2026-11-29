import assert from "node:assert/strict";
import test from "node:test";
import {
  compareSpeed,
  formatVital,
  isSitePath,
  speedWindowSchema,
  vitalBand,
  vitalsIngestSchema,
} from "@repo/contracts";
import type { Manifest } from "../../src/modules/seo/renderer.js";
import {
  checkSiteStyles,
  linkedStyles,
  stylesReachable,
} from "../../src/modules/seo/style-guard.js";

test("Google's bands: Good at or under the line, Poor over the other", () => {
  assert.equal(vitalBand("LCP", 2500), "good");
  assert.equal(vitalBand("LCP", 2501), "needs-work");
  assert.equal(vitalBand("LCP", 4000), "needs-work");
  assert.equal(vitalBand("LCP", 4001), "poor");
  assert.equal(vitalBand("CLS", 0.1), "good");
  assert.equal(vitalBand("CLS", 0.25), "needs-work");
  assert.equal(vitalBand("CLS", 0.26), "poor");
  assert.equal(vitalBand("INP", 200), "good");
  assert.equal(vitalBand("INP", 501), "poor");
  assert.equal(vitalBand("TTFB", 800), "good");
  assert.equal(vitalBand("TTFB", 1800), "needs-work");
  assert.equal(vitalBand("TTFB", 1801), "poor");
  assert.equal(formatVital("LCP", 2430), "2.4 s");
  assert.equal(formatVital("INP", 180.4), "180 ms");
  assert.equal(formatVital("CLS", 0.083), "0.08");
  assert.equal(formatVital("TTFB", null), "—");
});

test("a variant is slower only when meaningfully worse, with enough samples", () => {
  const control = { p75: 2000, samples: 60 };
  // 10% and 200 ms worse, both needed.
  assert.equal(compareSpeed(control, { p75: 2200, samples: 60 }), "slower");
  assert.equal(compareSpeed(control, { p75: 2199, samples: 60 }), "fine");
  assert.equal(
    compareSpeed({ p75: 4000, samples: 60 }, { p75: 4300, samples: 60 }),
    "fine",
  );
  assert.equal(
    compareSpeed({ p75: 4000, samples: 60 }, { p75: 4400, samples: 60 }),
    "slower",
  );
  assert.equal(compareSpeed(control, { p75: 1500, samples: 60 }), "fine");
  assert.equal(compareSpeed(control, { p75: 5000, samples: 49 }), "not-enough");
  assert.equal(
    compareSpeed({ p75: null, samples: 0 }, { p75: 5000, samples: 60 }),
    "not-enough",
  );
});

test("speed ingest takes known metrics once each, bounded, on a path", () => {
  const ok = vitalsIngestSchema.safeParse({
    path: "/pricing",
    metrics: [
      { name: "LCP", value: 1800 },
      { name: "CLS", value: 0 },
    ],
  });
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data?.experimentIds, []);
  const bad = [
    { path: "/p", metrics: [] },
    { path: "/p", metrics: [{ name: "FCP", value: 1 }] },
    { path: "/p", metrics: [{ name: "LCP", value: Number.NaN }] },
    { path: "/p", metrics: [{ name: "LCP", value: 200_000 }] },
    { path: "/p", metrics: [{ name: "CLS", value: 51 }] },
    { path: "/p", metrics: [{ name: "INP", value: -5 }] },
    {
      path: "/p",
      metrics: [
        { name: "TTFB", value: 1 },
        { name: "TTFB", value: 2 },
      ],
    },
    { path: "pricing", metrics: [{ name: "LCP", value: 1 }] },
    { path: `/${"x".repeat(300)}`, metrics: [{ name: "LCP", value: 1 }] },
    {
      path: "/p",
      experimentIds: Array.from({ length: 11 }, (_, i) => `e${i}`),
      metrics: [{ name: "LCP", value: 1 }],
    },
  ];
  for (const input of bad)
    assert.equal(
      vitalsIngestSchema.safeParse(input).success,
      false,
      JSON.stringify(input).slice(0, 80),
    );
  assert.equal(isSitePath("/"), true);
  assert.equal(isSitePath("/pricing"), true);
  assert.equal(isSitePath("/tools/roi"), true);
  assert.equal(isSitePath("/admin/analytics"), false);
  assert.equal(isSitePath("/dashboard"), false);
  assert.equal(speedWindowSchema.parse("7"), 7);
  assert.equal(speedWindowSchema.parse("30"), 28);
});

// The 2026-11-29 regression, as the build saw it: the site page merged into
// the entry's shared chunks, its styles in chunks with no key of their own.
const manifest: Manifest = {
  "index.html": {
    css: ["assets/index.css"],
    imports: ["_ui.js"],
    dynamicImports: ["src/features/tools/page.tsx"],
  },
  "_ui.js": { css: ["assets/site.css"], imports: ["_resolver.js"] },
  "_resolver.js": { css: ["assets/resolver.css"] },
  "src/features/tools/page.tsx": {
    imports: ["index.html", "_layout.js"],
  },
  "_layout.js": { css: ["assets/layout.css"] },
};
const html =
  '<!doctype html><html><head><title>App</title><script type="module" src="/assets/index.js"></script><link rel="stylesheet" crossorigin href="/assets/index.css"></head><body><div id="root"></div></body></html>';
const written = [
  "/assets/index.css",
  "/assets/site.css",
  "/assets/resolver.css",
  "/assets/layout.css",
];
const routes = ["src/features/tools/page.tsx"];

test("the stylesheet guard passes a page that links every stylesheet", () => {
  assert.deepEqual(
    [...stylesReachable(manifest, ["src/features/tools/page.tsx"])].sort(),
    written.slice().sort(),
  );
  const result = checkSiteStyles({ manifest, html, written, routes });
  assert.deepEqual(result.missingRoutes, []);
  assert.deepEqual(result.unlinked, []);
  assert.deepEqual(result.linked.sort(), written.slice().sort());
});

test("the stylesheet guard fails the 2026-11-29 page, linking only the app's", () => {
  const result = checkSiteStyles({
    manifest,
    html,
    written,
    routes,
    link: (m) => (m["index.html"]?.css ?? []).map((file) => `/${file}`),
  });
  assert.deepEqual(result.unlinked.sort(), [
    "/assets/layout.css",
    "/assets/resolver.css",
    "/assets/site.css",
  ]);
});

test("the stylesheet guard fails on a stylesheet outside the manifest or a stale route list", () => {
  const stray = checkSiteStyles({
    manifest,
    html,
    written: [...written, "/assets/injected.css"],
    routes,
  });
  assert.deepEqual(stray.unlinked, ["/assets/injected.css"]);
  const stale = checkSiteStyles({
    manifest,
    html,
    written,
    routes: ["src/features/tools/renamed.tsx"],
  });
  assert.deepEqual(stale.missingRoutes, ["src/features/tools/renamed.tsx"]);
  assert.deepEqual(
    linkedStyles(
      '<link rel="preload" href="/a.css"><link href="/b.css" rel="stylesheet">',
    ),
    ["/b.css"],
  );
});
