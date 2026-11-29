# PRD 22: Experiments, A/B and multi-armed tests on site pages

## Goal

Admins can test what converts without a deploy or a third-party script. They create an
experiment on a published page, build each variant in the same Craft editor they already use
(a whole-page variant, or a single section with a Split test block), choose a goal (a click, a
visit, a sign-up or a paid subscription), and start it. Visitors are split between the variants
and always see the same one. The experiment page shows visitors, conversions, conversion rate,
uplift against the control and the chance each variant is best, day by day, and says when there
is a winner. A multi-armed bandit option moves traffic toward the variants that are winning.
Applying the winner writes it into the page's draft.

## Locked decisions

- **Two kinds, one model.** A *page* experiment swaps the whole page tree: the control is the
  page as published, each other variant is a Craft tree edited in the full editor. A *block*
  experiment tests one section: a `SplitTest` block on the page holds one canvas per arm
  (`SplitArm`), edited inline on the canvas; the block's `experimentId` prop links it to the
  experiment, whose variants carry names and weights only.
- **Variants lock when the test starts.** Editing a running test would mix two versions into one
  result. Variants can change only while the experiment is a draft. Pausing stops new
  assignments; completing ends it for good and records the winner.
- **Assignment is server-side and sticky.** The server sets an anonymous, HttpOnly, first-party
  cookie `exp_vid` (random id, one year, no personal data) and stores one assignment per
  experiment and visitor. A visitor never changes variant. Requests whose user agent looks like
  a bot are shown the control and not counted. Admins previewing see any variant with
  `?variant=<key>` and are never counted.
- **Allocation.** *Split* uses the variants' weights (they add up to 100). *Bandit* uses
  Thompson sampling on Beta(1 + conversions, 1 + visitors − conversions), after a warm-up in
  which every arm gets at least 100 visitors by weight.
- **One conversion per visitor per experiment**, counted only after assignment. Click and visit
  goals are reported by the browser (`POST /api/experiments/convert`); sign-up and subscribe
  goals are recorded by the server: sign-up from the `exp_vid` cookie when the account is created
  (which also links the visitor's assignments to the user), subscribe from billing's
  `invoicePaid` listener for an organisation's first invoice, crediting its members' linked
  assignments.
- **Results are computed on the server**: per variant visitors, conversions, rate with a 95%
  interval, uplift against the control, chance to beat the control and chance to be best
  (Monte Carlo over the Beta posteriors), plus a daily series. A winner is suggested once one
  variant's chance to be best is at least 95% and every arm has at least 100 visitors.
- **Public pages stay cacheable.** `GET /api/pages` lists the running experiments that apply to
  the page (ids only). The browser then asks `POST /api/experiments/assign` for its variants
  before the page renders, so there is no flash of the control.
- **Admin routes check the role on the server**, like every admin route. Shared DTOs live in
  `packages/contracts/src/experiments.ts`, schema and migration in `packages/db`, the module in
  `apps/server/src/modules/experiments`.
- **Same UX as the editor.** The experiments list, detail page and charts use `@repo/ui` and the
  Framer editor tokens; variant editing opens the existing editor.

## Acceptance criteria

1. WHEN an admin creates a page experiment with two variants and starts it THE site SHALL show
   each visitor one variant, the same one on every visit, and record one assignment per visitor.
2. WHEN a visitor converts on the experiment's goal THE experiment SHALL count one conversion for
   that visitor's variant, however many times they convert.
3. WHEN a page holds a Split test block linked to a running experiment THE visitor SHALL see only
   their arm of it, and the editor SHALL show every arm as editable canvases.
4. WHEN an experiment uses the bandit THE share of new visitors each arm gets SHALL follow
   Thompson sampling after the warm-up.
5. WHEN an admin opens an experiment THE page SHALL show per-variant visitors, conversions, rate,
   uplift, chance to be best and a daily chart, and suggest a winner only past the thresholds.
6. WHEN an experiment is running THE server SHALL refuse changes to its variants with 409.
7. WHEN an admin applies the winner THE page's draft SHALL hold the winning variant (the whole
   tree, or the winning arm in place of the Split test block), ready to publish.
8. WHEN a member, a visitor or a signed-out request calls an admin experiments route THE server
   SHALL answer 401 or 403.
9. WHEN a request looks like a bot, or comes from an admin preview, THE server SHALL not assign
   or count it.

## Tasks

- **A. Data and server** (db schema + migration `0006_experiments`, contracts, module, auth and
  billing hooks, unit and integration tests). Depends on nothing.
- **B. Admin UI** (Experiments section in the admin nav, list, create dialog, detail with
  variants, goal, allocation, status controls, results table and chart; variant editing in the
  full editor). Depends on A's contracts.
- **C. Site runtime** (assignment before render, `SplitTest`/`SplitArm` blocks in both editors
  and the public renderer, click and visit goal reporting). Depends on A's contracts.

## Implementation Notes

Built on `claude/shad-cm-admin-craft-editor-293df1`, on top of PRD 21.

### Contracts, data and server
- `packages/contracts/src/experiments.ts` holds every DTO and the limits (8 variants, 10 running
  tests per page, 100 visitors per arm and 95% chance before a winner is suggested).
- Migration `0006_experiments`: `experiments`, `experiment_variants` (keyed a–h, `a` is the
  control, content only on page variants) and `experiment_assignments` (unique per experiment
  and visitor, `converted_at` set once, `user_id` linked on sign-up or sign-in).
- `apps/server/src/modules/experiments`:
  - `service.ts`: CRUD, actions guarded by the current status in the `WHERE`, results, apply,
    assign and convert. A draft's variants are replaced as a set on PATCH; variants, goal and
    allocation lock once the test starts.
  - `stats.ts`: Wilson interval, uplift, chance to beat the control and chance to be best
    (20,000 Monte Carlo draws over Beta posteriors), and Thompson sampling for the bandit after
    a 100-visitor warm-up per arm.
  - `tree.ts`: finds SplitTest blocks in a page tree and replaces one with its winning arm.
  - `plugin.ts`: a Better Auth plugin that links the `exp_vid` visitor to the user and counts
    sign-up goals; it logs and swallows errors so auth never fails because of it.
  - Billing's `invoicePaid` listener counts subscribe goals on an organisation's first invoice,
    inside the webhook transaction. `combineHooks` joins it with the affiliates' listeners.
- `GET /api/pages` lists running experiment ids only, so the response stays cacheable;
  `POST /api/experiments/assign` sets the HttpOnly `exp_vid` cookie and answers with each
  variant. Bots (and requests with no user agent) get the control and nothing is stored; admins
  are never stored and can preview with `?experiment=<id>&variant=<key>`.

### Web
- `@repo/ui` `chart.tsx`: `TrendChart` (SVG, crosshair tooltip), `ChartLegend`, `Metric`,
  `ChanceMeter`, `ShareBar`, and the `--chart-1..8` palette in `tokens.css` (light and dark).
- Admin → Experiments: list, create dialog, and a detail page with results (metrics, a
  cumulative conversion-rate chart with visitors and conversions modes, the variants table) and
  a setup panel. Page variants open in the full editor (`EditorShell` in variant mode, saving to
  the variant instead of the page).
- `SplitTest`/`SplitArm` blocks: tabs per arm in the editor; publicly only the assigned arm (or
  the control) renders. Under "Testing" in Insert.
- `features/experiments/runtime.ts`: site route loaders fetch assignments before rendering, so a
  visitor never sees the control flash. Click goals are caught by one capture-phase listener;
  visit goals on route resolve. Reported goals are remembered in localStorage.

### Verified
- `pnpm verify` green: 53 server tests (16 experiments unit tests, plus an integration run covering assignment,
  stickiness, bots, admins, previews, conversions, sign-up and subscribe goals through signed
  invoice fixtures, and apply), 32 web unit tests, build.
- e2e: 5 experiment tests on desktop and mobile (46/46 overall), stable over repeated runs.
- Against the dev API in the browser: created a page test on Pricing, edited variant B's hero
  in the editor, started it; 40 scripted visitors split 25/15 with 11 conversions, a repeat
  visit kept its variant, a second conversion was refused, a headless user agent got the
  control. Six real anonymous browsers split 3/3 and each sent exactly one conversion over two
  clicks. A section test on the home page: Split test inserted, linked, arm B built, page
  published, test started; the public page rendered only the previewed arm.

### Review fixes (before merge)
- Weight-0 arms are left out of the chances and can't be suggested as the winner.
- Assignments made while signed in carry the user, so a pricing-page test counts a subscribe by
  an existing account.
- Subscribe goals count the first invoice with money paid, so a free trial start doesn't count
  and the first charge after it does.
- Start refuses a second page test on the same page (also a partial unique index) and a section
  test whose published Split test lacks an arm for any variant. In the editor, a Split test's
  arms follow the experiment's variants.
- Paused tests keep showing visitors their stored variant and assign no one new.
- Hover preloads fetch the page only; assignment happens on the real visit.
- Click goals go out as a beacon, so links that leave the site still count.
- Admin preview works for draft, paused and completed tests.
- The webhook listener runs in a savepoint and logs errors, so experiments can't fail a Stripe
  event. A visitor-id index keeps sign-in linking fast. Assign and convert are rate limited per
  client address (120 a minute).
- The variant editor saves through `PUT .../variants/{id}/content`, and the detail page saves
  names and weights without trees, so neither overwrites the other.

### Open
- ~~Layers doesn't list a Split test's arms as children yet.~~ Done 2026-11-29 (202f2c0): Layers
  lists linked canvases first, names each arm after its variant, and selecting an arm or a block
  inside one shows that arm's tab. Covered by the desktop e2e "Layers lists a split test's arms";
  the deployed bundle carries it (checked without an admin sign-in).
- Results recompute on every request (Monte Carlo included); fine at this scale, cache if a
  test gets very large.
