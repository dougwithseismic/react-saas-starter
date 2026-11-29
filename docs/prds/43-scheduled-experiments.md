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

Filled in after shipping.
