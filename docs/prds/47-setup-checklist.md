# PRD 47: Setup checklist in the admin panel

## Goal

A buyer who has just deployed the starter can see, on one screen, what's working and what still
needs a key or a step, with the handbook step for each, instead of reading every handbook page to
find out why emails don't send or checkout says billing is off.

## Locked decisions

- Thin until reached. Admin → Setup, linked from the overview while anything is left.
- Read-only checks on the server, from the environment and the database: never print a secret,
  only whether it's set, and test mode versus live for Stripe.
- Items: the database migrations, Stripe keys (test or live) and whether a webhook has arrived,
  Loops key and each template, social sign-in providers, `MCP_URL`, the site template and a
  published home page, the demo login, Search Console verification on the site settings, and an
  admin passkey.
- Each item says what it unlocks for users and links to its handbook section.
- No migration.

## Acceptance criteria

- WHEN an admin opens Admin → Setup THEN the system SHALL list every item as done, optional or
  missing, with what it unlocks and the next step.
- WHEN a value is a secret THEN the response SHALL say only whether it is set.
- WHEN a non-admin calls the endpoint THEN the system SHALL answer 403.

## Implementation Notes

Live 2026-11-29 as d27ed62 (PR #28). No migration.

- `GET /api/admin/setup` (`apps/server/src/modules/setup/`) behind `requireAdmin`, so viewers read
  it like the rest of the panel; DTOs in `packages/contracts/src/setup.ts`. Fourteen items in six
  groups (Basics, Payments, Email, Sign-in, Site, Agents); seven can be "needed" (address, database,
  passkey, Stripe, Stripe webhook, account emails, marketing site), the rest are optional.
- Each item has a detail, what it unlocks, the next step and a handbook slug plus `headingId`
  anchor. Secrets are reported as set or not; Stripe mode comes from the key prefix
  (`sk_`/`rk_live_`). The webhook counts as done only once a `billing_events` row exists.
- A viewer is never told their passkey is needed (`checklist(userId, role)`).
- Web: `features/admin/setup.tsx` (summary ring, "Next up", grouped lists, env names as code,
  Check again) and a "Finish setting up" link on the overview while anything needed is left.
- Found while building: Stripe price ids parse to arrays, so an empty list first counted as set.
- Tests: `tests/integration/setup.test.ts` (401/403, statuses, test vs live, no secret values,
  viewer) and `tests/e2e/setup.spec.ts` (desktop and mobile).
- Production, read through the demo viewer: 5 of 14 done; needed: Stripe key, Stripe webhook,
  Loops. Production has no Stripe key at all (moved to Needs you).
