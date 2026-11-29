# PRD 56: A self-serve product tour

## Goal

A buyer who opens the demo should see the wedge in two minutes without help: edit a page, start
a test, see results, see an agent propose a change. Add a short guided tour to the demo.

## Locked decisions

- Five steps or fewer, anchored to real UI, skippable and resumable; progress kept in the URL.
- Starts from "Open the demo" and from the home page.
- No migration.

## Acceptance criteria

- WHEN a visitor opens the demo THEN the tour SHALL offer to start and walk through each step on
  the real screens.

## Implementation Notes

- Steps (`apps/web/src/features/tour/steps.ts`, pure and unit tested): an offer (`welcome`, not
  counted) and five steps: `edit` (the home page in the editor, at Publish; Admin → Pages when
  there's no home page), `test` (`/admin/experiments/new?template=headline&pageId=…`), `results`
  (the sample test, else the latest finished test with visitors, else a running one; the list
  when there's none), `agents` (Admin → Agents' proposals, saying your own agent connects over
  MCP and the starter never calls a model) and `done` (Clone and run it → `/docs/run-it-locally`,
  Read the docs → `/docs`, Finish).
- URL: the root route validates `?tour=` (`tourSearch`, a bad value dropped), so every screen
  carries it and refresh, Back and shared links resume. `TourHost` reads the step and the path
  from the same router location: reading the step from matches made it lag a navigation's
  location and send the tour back a step. A step opened on another screen navigates (replace)
  to its own once the page and test lists have loaded, never mid-navigation. Zustand holds only
  `tourResume` for "Resume the tour" in the read-only banner; finishing clears it, skipping keeps
  it.
- UI: `Coachmark` in `@repo/ui` (progress bars and "Step n of 5", title, body, actions, footer;
  `popover`, `centered` and `sheet` layouts; `motion-safe` animations) with a design-system demo,
  and `PopoverAnchor` exported from `overlay.tsx`. On wide screens the card is a non-modal Radix
  popover anchored to the step's `data-tour` element (a virtual ref, so it follows scrolling),
  with a ring drawn over the element and kept inside the window; under 640px it's a bottom
  sheet; with no element after 2 seconds it's centred. The card waits for its element before
  showing, which also lets a screen's autofocused field go first, then takes focus; Esc, the
  arrow keys and `aria-keyshortcuts` work while focus is in it. Scrolling the element into view
  is instant under reduced motion.
- Entry points: the demo login lands on `/admin?tour=welcome` (or the step in the sign-in URL);
  `/sign-in?tour=edit` (`sitemap.tour`) relabels the demo box "Take the two-minute tour". The
  template home hero's secondary button is now "Take the tour" → `sitemap.tour`. The production
  home page is stored content, so its button needs changing in the editor.
- Sample data: experiments, pages and proposals aren't scoped to an organisation, so nothing is
  keyed to the demo's organisation. The demo account is found by `DEMO_EMAIL` and must be a
  `viewer` (as `/api/demo-account` requires). `apps/server/scripts/demo-sample-data.ts` (dry run
  by default, `--apply`, `--remove`, `--page <slug>`) uses `modules/demo/sample-data.ts` to write
  a completed page test with 14 days of seeded, deterministic assignments (about 176 visitors a
  weekday and 128 a weekend day, drawn at 3.1% against 4.0%, which the fixed seed turns into 2,297 rows at 3.4% against 3.8%, no revenue) and a pending
  `create_experiment` proposal from the demo account, all with fixed `sample_` ids and
  `onConflictDoNothing`, in one transaction. Re-running inserts nothing and resets the pending
  proposal's `createdAt`. The server refuses page rules from
  a `sample_` test and decisions on a `sample_` proposal (409); the sample test has no winner, so
  Apply is refused too. The admin panel shows "Sample data" on the test's header, list rows and
  cards, with a note above its results, and on the proposal, with a note and disabled buttons.
- Run it (not run against production in this change):

  ```sh
  DATABASE_URL=... DEMO_EMAIL=demo@example.com pnpm --filter @repo/server demo:sample-data
  DATABASE_URL=... DEMO_EMAIL=demo@example.com pnpm --filter @repo/server demo:sample-data --apply
  DATABASE_URL=... pnpm --filter @repo/server demo:sample-data --remove
  ```

- Proposals read as expired after 7 days, so the server keeps the applied sample proposal
  pending: `createSampleProposalRefresh` in `modules/demo/sample-data.ts`, started from
  `index.ts` and checked hourly, sets its `createdAt` to 40 minutes ago once a UTC day, claimed
  through `job_runs` (`demo-sample-proposal`) like the flags email. It only updates the pending
  row with the fixed sample id, so where the seed was never applied it reads one row and stops
  (no insert, no `job_runs` row). Nobody has to re-run the script. Seeding from the app itself
  stays out of scope: the script is the only writer of sample rows.
- No migration.
- Tests: `apps/web/tests/tour.test.ts` (steps, targets, URL parsing, copy),
  `apps/web/tests/e2e/tour.spec.ts` (the tour from "Open the demo" to the finish, skip with Esc,
  resume from the banner and the URL, refresh, an unknown step, the site's tour link; desktop
  and mobile), and `apps/server/tests/integration/demo-sample-data.test.ts` (dry run, idempotent
  apply, nothing else touched, the guards, remove, and the daily refresh: a no-op before the seed,
  once a day, decided proposals left alone).

### Live

Live 2026-11-29 as b837096 (PR #39), no migration.

- Seeded production with the bundled seed (the image has no `scripts/`; bundled with esbuild,
  uploaded in chunks over `railway ssh`): dry run, then `--apply` inserted 1 experiment, 2
  variants, 2,297 assignments and 1 proposal. The daily job keeps the proposal from expiring.
- Patched the live home page (draft and published) so only the hero's secondary button reads
  "Take the tour" → `/sign-in?tour=edit`; the About split's "See features" stays.
- Checked live on desktop and mobile: `/sign-in?tour=edit` shows "Start the tour", which signs in
  and walks the five steps (editor, new test from the headline template, the sample test's results,
  Admin → Agents with the sample proposal, done) with Back/Finish at the end. The home page's
  server-rendered HTML links to the tour.

