# PRD 161 — Resilient Preview Frames, Chunk-Load Recovery & Extensible A/B Comparison

## Root cause & problem

Switching viewports (e.g. `1440px` → `390px`) in **A/B Comparison** (`/admin/experiments/$experimentId/compare`) crashed preview iframes into the full-screen `"Something went wrong — Failed to fetch dynamically imported module: .../assets/install-prompt-*.js"` error screen:

1. **Preview frames were not isolated from top-level app chrome.** `CompareVariants` loads each variant inside an `<iframe>` (`/?experiment=<id>&variant=<a>`). Inside the iframe, `Root()` (`apps/web/src/app/router.tsx`) only recognized four Design frame routes and `window.name === "design-screen"`, so experiment comparison frames mounted every global overlay host (`InstallHost`, `TourHost`, `CartHost`, `OfflineHost`, `LiveUpdatesHost`, `SupportLauncher`, `StepUpDialog`, `Toaster`) and ran analytics/engagement/presence watchers.
2. **Viewport swap triggered a lazy PWA prompt inside the iframe.** `InstallHost` (`apps/web/src/features/install/host.tsx`) did not check whether it was running inside an embedded frame (even though `registerServiceWorker()` in `install/device.ts` explicitly skips frames). Shrinking the iframe to `390px` flipped `useMediaQuery("(max-width: 767px)")` to `true`, triggering `lazy(() => import("./install-prompt"))` inside the iframe.
3. **Optional ambient hosts lacked fault isolation, and `RootError` missed chunk-load errors.** Neither `InstallHost` nor sibling root ambient hosts wrapped their lazy bundles in `<Optional>` or a resilient lazy loader. When a dynamic module fetch failed (e.g., stale build hash after a deploy or aborted chunk request), the rejection bubbled to `RootError`, which only recognized `ResponseShapeError` as a stale build—never `Failed to fetch dynamically imported module` / `Importing a module script failed` / `ChunkLoadError`. Clicking `Try again` (`reset()`) re-threw the same cached failed `React.lazy` promise instead of reloading onto the new build.
4. **A/B Comparison was monolithic and hard to extend.** `apps/web/src/features/experiments/compare.tsx` (453 lines) bundled URL state, host-page resolution, raw `<iframe>` `ResizeObserver` scaling, scroll-sync event listeners (without deterministic teardown on reload), and pane chrome in one file, making it harder to reuse scaled preview frames or extend comparison layouts.

## Goal

Fix the viewport-swap crash permanently at every layer, make dynamic chunk loading resilient across the entire app (especially across deploys), unify embedded preview-frame detection into one extensible module, and refactor A/B Comparison onto a clean, reusable `<ScaledPreviewFrame />` and modular compare architecture.

## Locked decisions

- **Single source of truth for embedded/preview frames (`apps/web/src/lib/embed-frame.ts`)**:
  - `isEmbeddedFrame()`: safe `window.self !== window.top` check shared across `install`, `support`, `design`, and `router.tsx`.
  - `previewFrameNames`: named preview frame identifiers (`designScreen: "design-screen"`, `experimentPreview: "experiment-preview"`).
  - `isPreviewFrameContext({ pathname, search })`: detects named preview frames, design compare/workshop frames, and embedded `?experiment=...&variant=...` / `?overlay-preview=...` frames so `Root()` suppresses analytics/presence/pixels and all top-level overlay chrome uniformly.
- **Resilient chunk loading & stale-build recovery (`apps/web/src/lib/stale-build.ts`, `apps/web/src/lib/lazy.ts`, `apps/web/src/app/router.tsx`)**:
  - `isChunkLoadError(error)`: recognizes cross-browser dynamic-import failures (`Failed to fetch dynamically imported module`, `error loading dynamically imported module`, `Importing a module script failed`, `ChunkLoadError`, `Loading chunk`).
  - `lazyOptional(loader)`: wraps `React.lazy` for optional ambient chrome (`InstallHost`, `TourHost`, `SupportLauncher`, etc.) so a failed module fetch degrades cleanly to `() => null` (never crashing the page) instead of poisoning the React tree.
  - `RootError`: treats `ResponseShapeError` OR `isChunkLoadError(error)` as a stale build, reloading once onto the new build via `reloadOntoNewBuild()` (with the existing 10-second loop guard) and offering a working **Reload** button if a reload already ran.
  - Ambient root hosts in `router.tsx` (`InstallHost`, `TourHost`, `CartHost`, `OfflineHost`, `LiveUpdatesHost`, `SupportLauncher`, `StepUpDialog`) each stay fault-isolated via `<Optional>`.
- **Reusable preview stage & modular A/B Comparison**:
  - `apps/web/src/features/preview/scaled-frame.tsx`: reusable `<ScaledPreviewFrame />` with pure `computeFrameScale` math, deterministic `load` & `scroll` listener lifecycle cleanup, loading indicator, frame reload capability (nonce bump without leaving the page), named preview-frame isolation (`name={previewFrameNames.experimentPreview}`), and extensible overlay/chrome hooks.
  - `apps/web/src/features/experiments/compare-state.ts`: pure URL/viewport/variant-pair resolution, variant swap helpers, preview URL builder, host-page selection, and `useSyncedFrames` scroll-sync hook with proper cleanup.
  - `apps/web/src/features/experiments/compare-pane.tsx`: reusable `<ComparePane />` combining variant selector, change badges, reload button, open-in-tab link, change summary, and `<ScaledPreviewFrame />`.
  - `apps/web/src/features/experiments/compare.tsx`: thin, extensible coordinator (<220 lines) with a quick **Swap sides** action, viewport presets + custom width, `Scroll together`, host-page picker for site-wide tests, and direct link to `Slider & overlay`.
- No database migration or server API changes required; all existing `/admin/experiments/$experimentId/compare` URLs (`?left=`, `?right=`, `?width=`, `?device=mobile`) remain 100% backwards-compatible.

## Acceptance criteria

- WHEN an admin opens `/admin/experiments/$experimentId/compare` and switches viewport widths (`1440` → `768` → `390` → custom px), the iframes SHALL stay mounted at the new scaled width, SHALL NOT load `InstallPrompt` / `TabBar` / support launcher / global app overlays, and SHALL render with 0 console or page errors.
- WHEN an embedded preview frame (`window.name === "experiment-preview"` or `?experiment=...&variant=...` in an iframe) loads, `Root()` SHALL treat it as untracked and suppress all top-level app chrome hosts.
- WHEN `InstallHost` renders inside any iframe (`isEmbeddedFrame() === true`), it SHALL return `null` without fetching `./install-prompt` or `./tab-bar`.
- WHEN an optional ambient host chunk fails to load, `lazyOptional` + `<Optional>` SHALL swallow the chunk failure gracefully without crashing the page.
- WHEN a route or critical chunk throws a dynamic-import error (`isChunkLoadError(error) === true`), `RootError` SHALL treat it as a stale build (`reloadOntoNewBuild()` once, or show `"This page has been updated"` with a `Reload` button).
- WHEN an admin clicks **Swap sides** or **Reload preview** in A/B Comparison, the panes SHALL swap variants (updating URL search params) or cleanly reload that frame without leaving the page, and scroll listeners SHALL clean up deterministically on frame reload/unmount.
- Unit tests (`embed-frame.test.ts`, `stale-build.test.ts`, `compare-state.test.ts`) and Playwright e2e tests (`experiments.spec.ts`, desktop + mobile) SHALL cover all of the above and pass cleanly.

## Tasks

1. Create `apps/web/src/lib/embed-frame.ts` and `apps/web/src/lib/lazy.ts`; add `isChunkLoadError` to `apps/web/src/lib/stale-build.ts`.
2. Update `apps/web/src/app/router.tsx` (`Root` preview-frame isolation, `<Optional>` around ambient hosts, `RootError` stale-chunk recovery), `apps/web/src/features/install/host.tsx`, `apps/web/src/features/install/device.ts`, `apps/web/src/features/tour/host.tsx`, `apps/web/src/features/support/surface.ts`, `apps/web/src/features/support/host.tsx`, and `apps/web/src/features/design/search.ts`.
3. Build `apps/web/src/features/preview/scaled-frame.tsx` and refactor `apps/web/src/features/experiments/compare.tsx` into `compare-state.ts`, `compare-pane.tsx`, and `compare.tsx`.
4. Add unit + Playwright e2e tests, update `docs/handbook/24-experiments.md` and `CHANGELOG.md`, run full verification, deploy, and verify live on `https://starter.withseismic.com`.

## Implementation Notes

_(Filled after shipping)_
