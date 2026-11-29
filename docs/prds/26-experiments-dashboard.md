# PRD 26: Experiments dashboard

## Goal

The user asked for "a best in class experience on the admin panel for all tests - dashboard
should show etc". PRD 22 gives each test a good results page, but the list of tests is a plain
table: an admin can't see at a glance which tests are winning, which need a decision, or whether
testing is paying off. Tools like VWO, Optimizely and GrowthBook open on a portfolio view; this
is ours, in the same Framer-style admin.

## Locked decisions

- One server endpoint computes the portfolio: `GET /api/admin/experiments/dashboard`. It reuses
  PRD 22's statistics, so the dashboard and each test's results page always agree.
- The browser does no statistics. Flags ("ready to call", "traffic split is off", "no clear
  winner", "idle draft") are decided on the server, where they can be tested.
- Sample ratio mismatch (SRM) is checked for fixed-split tests with a chi-square test against the
  weights, flagged when p < 0.001 and at least 200 visitors. A bandit moves traffic on purpose,
  so it is never checked.
- The window for activity is the last 30 days, in UTC days, with empty days filled in.
- Mixed goals make a pooled conversion rate meaningless, so the dashboard shows counts across
  tests and rates only per test.
- The status filter lives in the URL (`?status=running`), like the list's search.

## Acceptance criteria

- WHEN an admin opens Experiments THE SYSTEM SHALL show, above the list:
  - headline numbers: tests running (and paused), visitors who entered a test in 30 days,
    conversions in 30 days, and the record of finished tests (how many shipped a variant);
  - a 30-day trend for visitors and conversions;
  - a "Needs a decision" list with one line per flagged test and why;
  - a card per running or paused test with its leader, the leader's uplift and chance to be
    best, progress toward the minimum sample, and how long it has run.
- WHEN a test has a suggested winner THE SYSTEM SHALL flag it "ready to call", naming the arm.
- WHEN a fixed-split test's traffic differs from its weights with p < 0.001 (200+ visitors)
  THE SYSTEM SHALL flag it and say what usually causes it.
- WHEN a test has run 28 days or more without a suggested winner THE SYSTEM SHALL flag it.
- WHEN a draft hasn't changed in 14 days THE SYSTEM SHALL flag it as idle.
- WHEN the admin picks a status tab THE SYSTEM SHALL filter the list, keep the tab in the URL,
  and show the count for each tab.
- THE list SHALL show each test's leader with uplift and chance to be best, beside visitors,
  conversion rate and duration.
- WHEN there are no tests THE SYSTEM SHALL explain what a test is and offer to create one.
- THE admin overview SHALL show running tests, tests ready to call and 30-day visitors in tests,
  each linking to Experiments.
- Non-admins SHALL get 403 from the dashboard endpoint.

## Tasks

1. Contracts: `experimentDashboardSchema` and `experimentInsightSchema` (boundary:
   `packages/contracts/src/experiments.ts`).
2. Server: SRM test in `stats.ts`; `dashboard()` in the service; the route; unit and integration
   tests. Depends on 1.
3. UI: a `Sparkline` in `@repo/ui` charts. Depends on nothing.
4. Web: the dashboard and the filtered list on `/admin/experiments`, and the overview card.
   Depends on 1–3.
5. e2e: the dashboard renders flags and cards from stubbed data; the tab filter round-trips the
   URL. Depends on 4.

## Implementation Notes

### Built
- `GET /api/admin/experiments/dashboard` (`dashboard()` in the experiments service) returns
  every test as an `ExperimentInsight`: the summary plus leader, control rate, suggested winner,
  progress, SRM p-value, flags and a 30-day trend of visitors entering, plus activity across
  tests, counts by status and the record of finished tests. Five queries in total, whatever the
  number of tests; the chances reuse `armResults`, so the dashboard and the results page agree.
- The leader is the winner for a completed test. Otherwise it's the arm taking traffic with the
  best chance, shown only once every such arm has a visitor: before that, the chances are only
  the prior (a single visit to the control read as "67% likely best").
- `chiSquareTail` (regularised incomplete gamma: series, plus a Lentz continued fraction) and
  `sampleRatioPValue` in `stats.ts`.
- `Sparkline` in `@repo/ui` charts, with a hover readout. `ChanceMeter` and `Sparkline` take
  `neutral` for marks that aren't a series, such as sample progress and visitor trends. The
  tint had read as the control's colour.
- `/admin/experiments` shows headline tiles, "Needs a decision" (a broken split first, since it
  makes every other number suspect), "Live now" cards, then the list. The list has status tabs
  with counts (`?status=` in the URL), leader with uplift, chance best, and duration, and a dot
  on tests that need a decision. With no tests it shows an explanation and New experiment.
- Admin → Overview has an Experiments card: running, ready to call, visitors in tests.
- `durationCopy`, `shortDay` and `keyIndex` moved to `features/experiments/queries.ts` and are
  shared with the results page.

### Verified
- `pnpm verify` is green. The server suite adds 2 unit tests: chi-square critical values at
  df 1, 2 and 7, and SRM cases for noise, a broken split, unequal weights and weight-0 arms. The
  experiments integration run adds dashboard checks: it agrees with results, 30 filled days,
  the completed winner as leader and the record, and with `now` 30 days ahead, `stale` on a
  running test and `idle` on drafts. 401 and 403 for the new route.
- e2e: 48/48. The new dashboard test covers flag order and copy, live cards, the record, the
  status tab in the URL across a reload, a flag linking to its test, and the overview card.
- Dev data in the browser pane: 2 running tests, 53 visitors and 23 conversions in 30 days, and
  Pricing headline led by Variant B at +4.9% with a 56% chance to be best and 22% of the sample.

### Part B: the daily flag email (2026-11-29, 9d0d139, PR #22)
- `apps/server/src/modules/experiments/digest.ts`, started from `index.ts`: checked at boot and
  hourly; from 08:00 UTC, once a day, every `admin` gets one `notice` email listing flagged tests,
  most urgent flag first (`experimentFlagDigest`, with `experimentFlagOrder`/`experimentFlagTitle`
  moved to contracts and shared with the dashboard), linking to Admin → Experiments. No flags, no
  email.
- Migration 0020 `job_runs` (`name` primary key, `last_run_at`): one conditional upsert claims the
  day, so restarts and replicas send once. It's the runner for later scheduled jobs (PRD 43).
- `notice` uses `LOOPS_NOTICE_TEMPLATE_ID`, else the affiliate template; with neither, it's off.
- Verified: server suite 188/188 with `experiment-digest.test.ts` (copy; not due before 08:00;
  sent once to admins only; a second process gets not-due; the next day again; no flags sends
  nothing; no template is off). Experiments and admin e2e pass.
- Production: server and web deployed 02:52 UTC; `job_runs` exists with the two columns (21
  migrations), no runs yet. Production has no Loops variables, so the email is off until they're
  set (Needs you).

### Open
- Slack, or per-admin opt-out, if wanted (parking lot).

