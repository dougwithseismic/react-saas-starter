# PRD 64: Single sign-on for teams

## Goal

B2B buyers check for SSO. Let an organisation sign in through its identity provider (OIDC
first, SAML if Better Auth's plugin supports it cleanly), without reimplementing auth.

## Locked decisions

- Better Auth owns it (its SSO plugin); no hand-rolled token or cookie handling.
- An owner adds a provider per organisation (issuer, client id, secret stored server-side) and
  a verified email domain. Sign-in by email routes users of that domain to their provider.
- SSO can be marked required for the organisation; owners keep a password fallback.
- Every admin write is audited; secrets are never returned to the browser.

## Acceptance criteria

- WHEN a user with the organisation's domain signs in THEN they SHALL be sent to its provider
  and land signed in to that organisation.
- WHEN SSO is required THEN a password sign-in for that domain SHALL be refused, except for
  owners.

## Implementation Notes

(after shipping)
