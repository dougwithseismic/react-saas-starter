# PRD 46: Personal access tokens for the MCP endpoint

## Goal

Agents outside the browser (Claude Code, Cursor, scripts) can use the MCP endpoint as a signed-in
user without a cookie, with a token the user can see, name and revoke.

## Locked decisions

- Thin until reached. Better Auth's API key plugin owns the keys (never hand-rolled hashing).
  Account settings lists, creates (shown once) and revokes keys; each has a name, a last-used
  time and an optional expiry.
- The MCP endpoint accepts `Authorization: Bearer <key>` and runs tools as that user with their
  role; admin tools still check the role on the server.
- Creating and revoking keys are audited.

## Acceptance criteria

- WHEN an MCP client sends a valid key THEN tools SHALL run as its user.
- WHEN a key is revoked or expired THEN the endpoint SHALL answer 401.

## Implementation Notes

Filled in after shipping.
