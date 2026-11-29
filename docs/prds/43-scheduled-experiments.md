# PRD 43: Scheduled start and stop for experiments

## Goal

An admin sets a test to start on launch morning and stop after a fixed run, so a test runs the
planned length without someone watching the clock, and results aren't skewed by a late stop.

## Locked decisions

- Thin until reached. Two optional timestamps on an experiment, `startsAt` and `endsAt`, set on
  the create dialog and the test's page. The hourly job runner from PRD 26 part B (`job_runs`)
  applies them: a draft past `startsAt` starts, a running test past `endsAt` stops (paused, not
  completed: calling a winner stays a person's decision).
- The sample-size estimate offers "End when the sample is reached" as a suggested `endsAt`.
- Starting and stopping on schedule are logged, not audited (2026-11-29: the audit log records a
  person for every row, and a schedule has none; the person who set the schedule is audited when
  they save it). The daily flag email mentions a test that stopped on schedule (`ended`) and one
  that couldn't start (`late`).

## Acceptance criteria

- WHEN a draft has `startsAt` in the past THEN within the hour it SHALL be running.
- WHEN a running test passes `endsAt` THEN within the hour it SHALL stop taking new visitors and
  the dashboard SHALL flag it as ready to decide.
- WHEN an admin edits the times THEN the list and the test page SHALL show them in the admin's
  time zone.

## Implementation Notes

Live 2026-11-29 (b37ccb9, PR #24). Migration 0021 adds `experiments.starts_at` and `ends_at`;
production has 22 migrations and both columns.

- The schedule runs in the API process, not the hourly job runner: `runSchedule()` at boot and
  every 5 minutes (`apps/server/src/index.ts`), so a start lands within 5 minutes, not the hour.
  It calls `act()` with start or pause, so a start that fails a check (no published page, a
  variant without changes) is left waiting and shows as `late`.
- Times are validated on save: 400 for a time in the past or a stop before the start, 409 for
  changing the start of a test that has started or the stop of a completed one. Resuming a test
  clears a stop already passed.
- Flags: `late` is a draft more than 15 minutes past its start; `ended` is a test paused by its
  stop (`ends_at <= updated_at`, so a test paused by hand earlier isn't flagged); `idle` no
  longer fires for a draft with a start set.
- UI: "When it starts" / "When it stops" on the create dialog and the Setup panel, with 7/14/28
  day chips and a suggested length from the sample-size estimate when it's under 180 days. The
  list, the cards and the page header show the schedule in the admin's time zone.
- No experiments in production yet, so the job has nothing to run there. Covered by
  `tests/integration/experiment-schedule.test.ts` (fake clock) and the e2e schedule test.
