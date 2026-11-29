# PRD 53: Bandits that reward revenue, per audience

## Goal

Our bandits reward a conversion. We own the billing data, so let a bandit optimise for first
payment revenue instead, and learn a separate best arm per device and per source (the segments
PRD 44 already records). Rivals reward on events; this is ours alone.

## Locked decisions

- New reward option on bandit tests: conversions (today) or revenue from first invoices.
- Contextual by one dimension at a time (device or source), Thompson sampling per segment with
  the existing warm-up, falling back to the overall posterior for thin segments.
- Results show the winning arm per segment.
- Migration if a column is needed for the reward kind.

## Acceptance criteria

- WHEN a bandit rewards revenue THEN allocation SHALL follow paid amounts, not conversion counts.
- WHEN a bandit is contextual THEN visitors in each segment SHALL be steered to that segment's
  best arm once it has enough data.
