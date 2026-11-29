# PRD 50: Hydrate the server-rendered site instead of replacing it

## Goal

Site pages render on the server (PRD 33) and then the client renders them again from scratch.
Hydrating the server HTML instead removes the second render: faster interactivity and no flash
on slower phones. Parked until PRD 33 proved parity.

## Locked decisions

- Thin until reached. `hydrateRoot` for public site routes, with the server's query data passed
  in; the app shell keeps rendering on the client.
- No hydration warnings on any site route in development; a test fails on one.
- Variants, rules and consent state must match between server and client.
- No migration.

## Acceptance criteria

- WHEN a site page loads THEN the client SHALL hydrate the server HTML without re-rendering it.
- WHEN server and client output differ THEN development SHALL report it and the test SHALL fail.

## Implementation Notes

Live 2026-11-29 (9294cc3, PR #31, no migration).

- `main.tsx` hydrates unheld server pages with `hydrateRoot` after `router.load()` (data comes from
  `__SSR__`). It sets `router.ssr = { manifest: undefined }` first, as TanStack's own hydration
  does: the server draws the root route and `Matches` without Suspense wrappers, and without the
  flag the client adds them and hydration fails.
- `useHydrated()` (`lib/ssr.ts`, `useSyncExternalStore`) is false on the server and during
  hydration. `RouterHead` draws `HeadContent` only after it (its JSON-LD `<script>` mismatched),
  then removes the server's `data-ssr-head` tags.
- Held pages (`data-ssr-hold`: running tests, audience rules) are still replaced with
  `createRoot`, since their main content differs from the control by design. Hydrating them would
  need the visitor's assignment on the server, which the cookie-less render doesn't have.
- `tests/e2e/hydration.spec.ts` renders every template page with the real server entry through
  Vite's SSR loader (its own config: the app's `ssr.noExternal: true` breaks the dev loader),
  composes the document like `renderer.ts`, and fails on a hydration error or if the server's
  `main` is replaced. Also: stored preferences (dark theme, changelog seen), a held page,
  navigating into a lazy screen after hydration. 62 cases on desktop and mobile.
- The nav's "New" changelog marker can't mismatch: the changelog isn't prefetched, so it appears
  after its fetch on both paths. If it is ever prefetched, the fixture's top-level Changelog link
  makes the test catch it.
- Production (4x CPU throttle, median of 5 cold loads, time until the app takes over): /pricing
  896 → 758 ms, / 1223 → 965 ms, /features 913 → 753 ms. Server `main` kept on 15 of 15 loads
  (0 of 15 before), no hydration errors. Client navigation into a lazy screen (/sign-in) works.

