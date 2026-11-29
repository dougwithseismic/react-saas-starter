# PRD 50: Hydrate the server-rendered site instead of replacing it

## Goal

Site pages render on the server (PRD 33) and then the client renders them again from scratch.
Hydrating the server HTML instead removes the second render: faster interactivity and no flash
on slower phones. Parked until PRD 33 proved parity.

## Locked decisions

- Thin until reached. `hydrateRoot` for public site routes, with the server's query data passed
  in; the app shell keeps rendering on the client.
- No hydration warnings on any site route in development; a test fails on one.
- Variants, rules and consent state must match between server and client.
- No migration.

## Acceptance criteria

- WHEN a site page loads THEN the client SHALL hydrate the server HTML without re-rendering it.
- WHEN server and client output differ THEN development SHALL report it and the test SHALL fail.

## Implementation Notes

Filled in after shipping.
