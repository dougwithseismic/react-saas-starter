# PRD 44: Experiment results by device and referrer

## Goal

A test that wins on desktop and loses on phones looks flat overall. Results split by device and
by where visitors came from show it, so an admin ships the right variant to the right people.

## Locked decisions

- Thin until reached. Segments come from what exposures and analytics already store: device class
  from the user agent, and the referrer host grouped (search, social, direct, other). No new
  tracking.
- The results page gets a segment picker in the URL (`?segment=device`); each segment shows the
  same chance-to-be-best and uplift as the whole test, with a warning when a segment is too small
  to read.
- No per-segment stopping rules or personalisation here (parking lot).

## Acceptance criteria

- WHEN an admin picks a segment THEN each value SHALL show visitors, conversions, rate and chance
  best per arm, computed the same way as the overall result.
- WHEN a segment has fewer visitors than the sample-size estimate's floor THEN it SHALL say so
  instead of showing a confident chance.

## Implementation Notes

Live 2026-11-29 (fbfe80e, PR #25). Migration 0022 adds `experiment_assignments.device`; production
has 23 migrations and the column.

- Device is classed from the user agent the assign call already gets (`deviceClass` in contracts:
  tablets first, since iPads say Mobile). Source is the visitor's first-touch referrer host
  (PRD 38's `first_touches`, the same `exp_vid` visitor id), grouped by `referrerSource` into
  search, social, direct and other sites. Visitors assigned before 0022, or with no first visit
  recorded, show as "Not recorded" so the groups add up to the test.
- `GET /api/admin/experiments/{id}/segments?segment=device|source` runs `armResults` per group
  as a fixed split (traffic shares are the whole test's). A group is readable once every arm
  taking traffic has 100 visitors; the page hides its chance meters until then.
- The By audience section on the Results panel (`?segment=` in the URL) says "Different leaders"
  only when readable groups have leaders at least 80% likely to be best; a close group isn't
  counted. No per-group winner is suggested: a winner is still called on the whole test.
- No experiments in production yet, so no numbers. Covered by
  `tests/integration/experiment-segments.test.ts`, unit tests for the classifiers, and the e2e
  By audience test.
