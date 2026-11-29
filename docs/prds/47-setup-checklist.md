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

Filled in after shipping.
