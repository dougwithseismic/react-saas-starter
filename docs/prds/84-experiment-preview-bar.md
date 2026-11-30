# PRD 84: Step through a page's experiments on the live site

## Goal

The user's words (2026-11-30): "If there's an experiment on the page, then down at the bottom, we
should be able to toggle through active experiments and see their variants. It should maybe even
zoom to or highlight the changed parts as well."

Today an admin previews a variant only through a `?experiment=&variant=` link from the
experiment's page. An admin looking at the live page should see what's being tested on it and flip
between variants in place.

## Locked decisions

- For admins on the live site only (the same gate as the live editor: the client asks, the server
  decides). Visitors never see it, and previewing never assigns or counts anyone.
- A bar at the bottom of the page, shown only when the page has running (or draft, labelled)
  experiments: the experiment's name, its variants as a segmented switch (Control, B, C…), and
  arrows or a menu to move between experiments when there's more than one.
- Switching a variant swaps the page in place through the existing preview params (URL state, so
  it can be shared and survives a reload), then scrolls to the first block that differs from
  control and outlines every changed block for a moment; "Next change" steps through them.
- Keyboard: arrow keys move between variants while the bar has focus; Escape returns to what a
  visitor sees.

## Acceptance criteria

- WHEN an admin opens a published page with a running experiment THEN a bar SHALL list the
  experiment and its variants, and choosing a variant SHALL show that variant's content without a
  full reload.
- WHEN a variant differs from control THEN the changed blocks SHALL be outlined and the first one
  scrolled into view.
- WHEN a visitor (not an admin) opens the page THEN no bar SHALL render and no preview code SHALL
  load.

## Implementation Notes

Built 2026-11-30.

- **Who gets it.** `opensAdmin` (admins and the read-only viewer role, like the live editor's
  gate), on published pages outside the editor, locked pages and translations. The bar is a lazy
  chunk loaded only for them; visitors make no extra request and download nothing.
- **Data.** `GET /api/admin/experiments/on-page?slug=` (`onPage` in the experiments service): every
  test that isn't completed on the page, plus section tests in the site header and footer (a page
  test there never runs on the site), newest first, with page variants' trees (never the
  control's) and no block arms. `private, no-store`. Read-only, so no
  audit rule; viewers can read it. The client keeps it 60 seconds; changing a test invalidates it.
- **Switching.** URL state through the existing preview params, written with `replace` so Back
  isn't flooded. The route loader's assign call swaps the content in place (admins are never
  stored or counted).
- **Highlighting.** Block roots on the live site have no Craft DOM handles (connectors are off), so
  marks travel through a `PreviewMarks` context to the three places that attach a block's root
  (`useBlockRoot`, interactive `Item`, `SplitArm`), which set `data-preview-change`. A page
  variant's marks come from `pageVersionDiff` against the published page; a block test marks the
  shown arm; Control marks what the test changes as `tested`. CSS outlines them for 2.4 s on
  switch and on each Change step, with no animation under reduced motion. Visitors have no marks.
- **Layout.** Floating toolbar above the live editing toolbar when that shows; on a phone the
  variants wrap to a second row so the name never collapses.
- **Tests.** `apps/web/tests/e2e/experiment-preview.spec.ts` (page test marks, counter, reload,
  Escape; section test with arrow keys and moving between tests; visitors never load it) at
  desktop and phone sizes; the experiments integration test covers the route's auth, the
  completed filter, ordering and content rules.
- **Open.** Removed blocks are counted ("2 removed") but can't be outlined, since they aren't on
  the page. Tests on other locales' pages aren't listed (translations hide the bar).

**Production (2026-11-30).** Live 5ff04b9 (PR #79). Checked as the demo viewer on /pricing:
`GET /api/admin/experiments/on-page?slug=pricing` answers 200 `{"experiments":[]}` with
`Cache-Control: private, no-store`, and 401 signed out; the bar's chunk loads for the viewer and
renders nothing with no tests. Production has no experiments, so the bar hasn't been seen with live
data. The first build linked the bar's stylesheet on every visitor's page (SSR collects CSS from
lazy imports); fc3210f (PR #80) moved the rules into the site kit's stylesheet, checked live: no
extra stylesheet, the rules ship in the existing outline chunk.

