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

Filled in after shipping.
