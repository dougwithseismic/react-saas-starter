# PRD 61: Country targeting for variants and bandits

## Goal

Rivals target by country (Framer, Webflow Optimize, GrowthBook). We segment by device and source
only (PRD 44/49/53). Add country, read on the server, so pricing copy, currency hints and bandit
contexts can differ by market.

## Locked decisions

- Country comes from a trusted proxy header named in settings (e.g. `cf-ipcountry`,
  `x-vercel-ip-country`, or Railway's edge if it provides one). There's no IP database and no
  third-party call. Without the header, country is unknown and nothing changes.
- Country joins device and source in: results breakdowns (PRD 44), "show a variant to an
  audience" (PRD 49), and bandit contexts (PRD 53).
- Stored as an ISO 3166 alpha-2 code on the assignment row (migration if needed).
- Setup explains how to enable it per host.

## Acceptance criteria

- WHEN the configured header is present THEN assignments SHALL record the visitor's country and
  results SHALL break down by it.
- WHEN an admin shows a variant to a country THEN visitors from it SHALL get that variant without
  a test.

## Implementation Notes

(after shipping)
