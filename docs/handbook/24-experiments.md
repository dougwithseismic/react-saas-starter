---
title: Experiments
summary: A/B and multi-armed tests on site pages, from goals and visitor assignment to the statistics that suggest a winner and the dashboard that flags tests needing a decision.
area: Product
order: 24
---

## What it does

Admins test what converts on the marketing site without a deploy or a third-party script. They
pick a published page and a goal, build each variant in the page editor, and start the test.
Each visitor sees one variant, always the same one. The results page shows visitors,
conversions, conversion rate, uplift against the control and each variant's chance to be best,
day by day. It suggests a winner once the evidence is strong. Applying the winner writes it into
the page's draft, ready to publish.

New experiment is a full page (`/admin/experiments/new`). It can start from a template, the
three tests worth running first: a new hero headline, a new label on the main button, or the
pricing page's middle plan highlighted ("Most popular"). The template writes Variant B, so the
test is ready to start. The goal is built from the event registry (see
[Analytics](analytics)): one to five events, counted when any or all of them happen, each
narrowed to a page or link address where the event allows it. The page also estimates how many
visitors the test needs, and how many days that takes, starting from the page's conversion rate
for that goal as measured over the last 28 days. Help on "What changes", the goal and both
traffic options explains each choice.

Admin → Experiments opens on a dashboard: tests running, visitors and conversions over 30 days,
how many finished tests shipped a variant, and a "Needs a decision" list.

## How it works

**Two kinds of test** (`experimentKindSchema`):

| Kind | What varies | Where variants are built |
| --- | --- | --- |
| `page` | The whole page tree. The control (`a`) is the published page; each other variant stores its own tree in `experiment_variants.content`. | The full editor in variant mode, `/admin/experiments/$experimentId/variants/$variantId/edit`, saving through `PUT /api/admin/experiments/{id}/variants/{variantId}/content`. |
| `block` | One section. A `SplitTest` block on the page holds one `SplitArm` canvas per variant, in `linkedNodes` keyed `arm-<key>`. Its `experimentId` prop links it to the test. | Inline on the page's canvas, one tab per arm. The test's variants carry names and weights only. |

A page can have one running or paused page test at a time (partial unique index
`experiments_live_page_unique`). A new test starts as a draft with "Control" and "Variant B" at
50/50. Variants are keyed `a` to `h` in order (up to `experimentLimits.variants`, 8), and
weights must add up to 100.

**Lifecycle.** `draft` → `running` → `paused` ↔ `running` → `completed`. Start needs the page
published. A block test also needs a published `SplitTest` with an arm for every variant.
Variants, goal and allocation can change only in `draft`; later changes are 409. Pausing keeps
showing returning visitors their variant and assigns nobody new. Completing records a winner, or
none to keep the control. Each action is guarded by the current status in the `WHERE`, so two
admins acting at once can't both succeed.

**Goals** (`experimentGoalSchema`). One conversion per visitor per test, only after assignment.
New tests use `events`; the four older types stay so tests made before keep counting, and the
detail page shows an older draft's goal as the same events (`toEventGoal`) and saves it that way
when edited.

| Type | Counted when | Recorded by |
| --- | --- | --- |
| `events` | Any or all of its steps (`goalStepSchema`: a goal event from the registry, optionally narrowed by `path` or `href`) happened at or after assignment | Server: every stored event goes to `recordEvent` (registered with the event store's `onRecorded` in `createApp`). It finds running events-goal tests with a step the event matches (`stepMatches`), then `settle` checks the whole goal in SQL over `analytics_events` (`stepCondition`) for that visitor's and account's assignments and sets `converted_at` once. Signing up or in links the visitor, then `settleAccount` re-checks, so server events stored before the link still count. Running events-goal tests are cached for 5 seconds; any change to a test clears the cache |
| `click` | The visitor follows a link whose address starts with `value` | Browser: a capture-phase listener (`watchGoalClicks`) sends `POST /api/experiments/convert` as a beacon |
| `visit` | The visitor opens the page at path `value` | Browser: `reportVisit` on route resolve |
| `signup` | The visitor creates an account | Server: `experimentPlugin` (Better Auth `user.create.after`) |
| `subscribe` | The visitor's organisation pays its first invoice with money in it | Server: the `invoicePaid` billing hook, in a savepoint inside the webhook transaction |

Browser goals still to report are kept in `localStorage` (`experiment-goals`). Server goals
credit assignments linked to the user. The `exp_vid` visitor is linked on sign-up, on sign-in
(`session.create.after`), and when a signed-in visitor is assigned.

**Assignment** (`assign` in `service.ts`, `visitor.ts`). `GET /api/pages` lists the running and
paused experiment ids for a page (`runningExperimentIds`), so the page response stays cacheable.
The route loader then calls `POST /api/experiments/assign` before rendering (`loadSite`), so the
control never flashes. The server sets `exp_vid`: a random UUID, HttpOnly, `SameSite=Lax`, one
year, no personal data. It stores one row per experiment and visitor in
`experiment_assignments`, and the first assignment wins.

- **Bots** (`isBot`: crawlers, previews, headless browsers, HTTP libraries, or no user agent)
  get the control and nothing is stored.
- **Admins** are never stored or counted. They preview any variant with
  `?experiment=<id>&variant=<key>`, including draft, paused and completed tests.
- A completed test drops out of `GET /api/pages`, so visitors get the published page. If a
  cached page response still names it, assign answers with its winner (or the control).
- Assign and convert are rate limited to 120 requests a minute per client address
  (`publicLimit` in `routes.ts`).

**Allocation** (`chooseArm` in `stats.ts`):

- `split`: random by weight. An arm at weight 0 gets no one.
- `bandit`: by weight during a warm-up, until every arm taking traffic has
  `experimentLimits.minVisitors` (100). Then Thompson sampling: one draw from each arm's
  Beta(1 + conversions, 1 + visitors − conversions) posterior, highest wins.

**Statistics** (`armResults` in `stats.ts`, computed on every results request):

| Figure | Method |
| --- | --- |
| Rate interval | Wilson score interval, 95% (`wilson`) |
| Uplift | `(rate − controlRate) / controlRate`; null for the control or a zero control rate |
| Chance to beat the control, chance to be best | Monte Carlo, 20,000 draws over the Beta posteriors (`chances`). Arms at weight 0 are left out |
| Share | The weight; for a running bandit past warm-up, the arm's chance to be best |
| Sample ratio mismatch | Chi-square test of visitors against weights (`sampleRatioPValue`, `chiSquareTail`) |

**How a winner is suggested.** `suggestedWinnerId` is set when every arm taking traffic has at
least `minVisitors` (100) and one of them has a chance to be best of at least
`experimentLimits.winnerChance` (0.95). The admin still completes the test and chooses the
winner. The complete dialog preselects the suggestion.

**Dashboard flags** (`dashboard()` in `service.ts`, `GET /api/admin/experiments/dashboard`).
The server decides them; the browser does no statistics.

| Flag | Shown as | Rule (`dashboardLimits`) |
| --- | --- | --- |
| `srm` | Traffic split is off | `split` test, running or paused, at least `srmMinVisitors` (200) visitors, p below `srmPValue` (0.001). Never checked for bandits |
| `winner` | Ready to call | Running or paused with a suggested winner |
| `stale` | No clear winner | Running at least `staleDays` (28) days without a suggested winner |
| `idle` | Idle draft | Draft unchanged for `idleDraftDays` (14) days |

The leader is the winner of a completed test. Otherwise it is the arm taking traffic with the
highest chance to be best, shown only once every such arm has a visitor. Activity covers the
last `days` (30) UTC days, with empty days filled in.

**Applying a winner** (`apply`). A page test writes the winning variant's tree into the page's
draft; a control winner changes nothing. A block test replaces the `SplitTest` block with the
winning arm's children (`applySplitWinner` in `tree.ts`). Publish the page afterwards. The UI
offers "Apply winner to page" on a completed test with a winner. The API also applies a running
test's suggested winner.

**Admin screens.** `/admin/experiments` (`features/admin/experiments.tsx`) shows the dashboard
(`features/experiments/dashboard.tsx`), then the list with status tabs (`?status=` in the URL,
`experimentListSearch`) and a New experiment link to `/admin/experiments/new`
(`features/admin/experiment-new.tsx`, `?template=` and `?pageId=` preselect, `newExperimentSearch`). `/admin/experiments/$experimentId`
(`features/admin/experiment.tsx`) shows results (metrics, a cumulative chart, the variants
table), variants with weights and preview links, setup (name, hypothesis, goal in the
`GoalBuilder` from `features/experiments/goal-builder.tsx`, allocation), and
Start, Pause, Resume, Complete, Apply and Delete. Results refetch every 30 seconds while running.
**Download CSV**, beside the chart, saves the daily numbers (`resultsCsv` in
`features/experiments/export.ts`): one row per variant per UTC day, days without visitors as
zeros, daily and cumulative visitors, conversions and rates as fractions. Text a spreadsheet would
run as a formula is prefixed with `'`.
The dashboard refetches every 60 seconds.

**Templates.** `packages/contracts/src/experiment-templates.ts` holds the three templates
(`experimentTemplates`), their finders and `applyExperimentTemplate`. A finder walks the tree in
reading order from ROOT (children, then linked canvases), skipping hidden nodes: `findHeadline`
takes the first `*Hero` block's `title` or the first `Text` with tag `h1`; `findPrimaryCta` the
first block with a `primary` or `cta` link, or the first `Button` with a label and address;
`findPricing` the first `PricingPlans`. `create` accepts an optional `template: {id, text}`: it
forces a page test, applies the template to the published page for Variant B, and answers 422
with a sentence when the page has nothing to change. The call-to-action template sets the goal
to `link_clicked` on that button's address (`linkGoal`: a path, or origin and path, without
query or hash), whatever goal was sent. The pricing template sets the
block's `featured` (the middle plan, counted from 1) and `featuredLabel`.

**Estimate.** `sampleSizePerVariant(baseline, lift)` in the same file is the standard
two-proportion formula, two-sided at 95% confidence with 80% power. `SampleSizeEstimate` in
`features/admin/experiment-estimate.tsx` shows it on the New experiment page; nothing is saved.
Its rate and visitors a day start from `POST /api/admin/analytics/conversion` for the chosen
page and goal over `analyticsLimits.baselineDays` (28), once `baselineMinVisitors` (100) have
been seen; under that it starts at 3% and says why. Either can be overwritten. A bandit usually
needs fewer visitors than the estimate, a test with more variants needs more.

## Where it lives

- `packages/contracts/src/experiment-templates.ts`: templates, finders, `applyExperimentTemplate`, `sampleSizePerVariant`.
- `packages/contracts/src/experiments.ts`: `experimentLimits`, `dashboardLimits`, goal, variant, action, results, assignment and dashboard schemas.
- `packages/db/src/schema/experiments.ts`: `experiments`, `experiment_variants`, `experiment_assignments` and their indexes.
- `packages/db/drizzle/0006_experiments.sql`: the migration.
- `apps/server/src/modules/experiments/service.ts`: CRUD, `act`, `results`, `dashboard`, `apply`, `assign`, `convert`, `recordSignup`, the `invoicePaid` hook.
- `apps/server/src/modules/experiments/stats.ts`: Wilson, uplift, Beta sampling, `chances`, `chooseArm`, `armResults`, `sampleRatioPValue`.
- `apps/server/src/modules/experiments/visitor.ts`: the `exp_vid` cookie and `isBot`.
- `apps/server/src/modules/experiments/tree.ts`: finding `SplitTest` blocks and applying a block winner.
- `apps/server/src/modules/experiments/plugin.ts`: the Better Auth plugin for sign-up goals and visitor linking.
- `apps/server/src/modules/experiments/routes.ts`: public assign and convert, admin routes, rate limits.
- `apps/web/src/features/experiments/export.ts`: `dayRange`, `resultsCsv`, `resultsCsvName`, `downloadText`.
- `apps/web/src/features/experiments/runtime.ts`: preview params, `assignOptions`, goal reporting.
- `apps/web/src/features/experiments/split-test.tsx`: `SplitTest`, `SplitArm`, `ExperimentContext`.
- `apps/web/src/features/experiments/variant-editor.tsx`: the full editor over one page variant.
- `apps/web/src/features/experiments/dashboard.tsx`: tiles, "Needs a decision", live cards.
- `apps/web/src/features/experiments/queries.ts`: query options, `goalCopy`, formatting helpers.
- `apps/web/src/features/admin/experiments.tsx`, `experiment.tsx`: the list and detail screens.
- `apps/web/src/features/admin/experiment-estimate.tsx`: the sample-size estimate, seeded from the measured baseline.
- `apps/web/src/features/admin/experiment-new.tsx`: the New experiment page.
- `apps/web/src/features/experiments/goal-builder.tsx`: `GoalBuilder` and `goalProblem`.
- `packages/ui/src/components/chart.tsx`: `TrendChart`, `Sparkline`, `ChanceMeter`, `ShareBar`.

## Change it

### Run a test

1. Publish the page you want to test (see [Site editor and pages](site-editor)).
2. Admin → Experiments → New experiment. Start from a template (then write the new headline,
   button label or highlight label) or a blank test. Choose a name, a hypothesis, the page, what
   to test ("The whole page" or "One section", blank tests only), the goal events, and the
   allocation ("Fixed split" or "Multi-armed bandit"). Check "How long it takes", which starts
   from the page's measured rate, before you commit to a lift.
3. Page test: on the detail page, edit Variant B's page in the editor. Section test: open the
   page in the editor, insert a Split test block (Insert → Testing), choose the experiment in
   its settings, build each arm, and publish the page.
4. Use "Add variant" or change weights if needed, then "Save variants". Check each variant with
   its preview link.
5. Click Start test. Variants, goal and allocation are now locked.
6. Watch the results. When it says a winner is suggested, click Complete and pick the winner.
7. Click Apply winner to page, then publish the page.

### Add a template

1. Add an id to `experimentTemplateIdSchema` and an entry to `experimentTemplates` in
   `packages/contracts/src/experiment-templates.ts`.
2. Write its finder with `find()` and add it to `finders`, then its change in
   `applyExperimentTemplate`. Keep it a pure function of the tree; never mutate the input.
3. If it needs a prop a block doesn't have yet, add the prop and its field to the block (as
   `featured` was added to `PricingPlans`), defaulting to what the page shows today.
4. If it fixes the goal, set it in `create` in `service.ts` and hide the goal builder for it in
   `features/admin/experiment-new.tsx`.
5. Cover it in `apps/server/tests/unit/experiment-templates.test.ts` against the site template's
   pages.

### Change thresholds

1. Winner rule and bandit warm-up: `minVisitors` and `winnerChance` in `experimentLimits` in
   `packages/contracts/src/experiments.ts`. Both the server and the results copy read them.
2. Dashboard flags and window: `days`, `staleDays`, `idleDraftDays`, `srmPValue` and
   `srmMinVisitors` in `dashboardLimits` in the same file.
3. Monte Carlo draws: the `draws` default (20,000) of `chances` in
   `apps/server/src/modules/experiments/stats.ts`.
4. Update `apps/server/tests/unit/experiments.test.ts` if a case depended on the old value.

### Add a goal

Goals are registered events, so a new goal is a new event: add it to `analyticsEvents` with
`goal: true` (and `goalFilter` if it should be narrowed by page or link), and send it (see
[Analytics](analytics)). It appears in the goal builder at once and counts with no experiment
code. The four older goal types are kept only for tests made before; don't add more.

## Rules

- Variants, goal and allocation never change after start. Editing a running test mixes two
  versions into one result.
- Bots and admins are never assigned or counted. Keep `isBot` and the `admin` check in
  `assign` and `convert`.
- One conversion per visitor per test: `convert` and `convertUsers` only update rows where
  `converted_at` is null.
- `exp_vid` holds a random id only. Keep it HttpOnly and first-party.
- `GET /api/pages` returns experiment ids only, never assignments, so it stays cacheable.
- Statistics and flags are computed on the server. The browser only displays them.
- Experiments must never fail a Stripe webhook or a sign-up. Billing state is written only by
  Stripe's webhook; the experiments hook only reads members and marks conversions.
- Every `/api/admin/experiments` route goes through `requireAdmin`.
- Templates find their target on the server, against the published page, never from the
  browser's copy. A page without the target is refused, not given an unchanged Variant B.

## Check it

```sh
pnpm verify
pnpm --filter @repo/server exec tsx --test tests/unit/experiments.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/experiment-templates.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/experiments.test.ts tests/integration/experiment-events.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/experiments.spec.ts
```

- Unit tests cover Wilson values, uplift, the samplers, chances, split and bandit allocation,
  the winner thresholds, weight-0 arms, variant input, block winners, bots and the cookie, the
  rate limit, the subscribe listener, chi-square values and SRM, older goals as events and
  `linkGoal`.
- `experiment-events.test.ts` covers event goals: `any` on a link address, events before
  assignment ignored, `all` across a browser page view and a server sign-up, completed tests
  ignored, and an account linked after its events.
- The e2e test builds a two-event goal on the New experiment page, checks the measured baseline
  fills the estimate, and checks what is sent.
- The integration test (needs `TEST_DATABASE_URL`) covers assignment, stickiness, bots, admins,
  previews, conversions, sign-up and subscribe goals through signed invoice fixtures, apply, the
  dashboard, and 401 and 403. It never calls Stripe.
- `apps/web/tests/e2e/experiments.spec.ts` stubs the API. Admin screens need
  `/api/admin/overview`, `/api/admin/pages`, `/api/admin/experiments`,
  `/api/admin/experiments/dashboard`, and the experiment and its `/results`. Site tests stub
  `/api/pages`, `/api/experiments/assign` and `/api/experiments/convert`.
- By hand: start a test, open the page in a private window, reload and check the variant stays
  the same. Then preview another arm as an admin with `?experiment=<id>&variant=b`.
