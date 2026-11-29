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

Live 2026-11-29 as c964ea5 (PR #27). Server and web deployed 04:53Z.

- **Keys.** `@better-auth/api-key` 1.7.28 (`apiKey` in `modules/auth/auth.ts`, `apiKeyClient` on the
  web), prefix `sst_`, name required (60 characters), expiry 1–365 days or none, the plugin's rate
  limit off (MCP's own limits apply). Table `apikey` (migration 0024).
- **MCP only.** `enableSessionForAPIKeys` with a `customAPIKeyGetter` that reads a token only when a
  per-process secret header is present. `personalTokenHeaders(token)` builds those headers;
  `tokenCaller` in `agent-tools/routes.ts` uses them for `getSession` and passes them on as
  `caller.headers`, so tools that call Better Auth (`listOrganizations`) act as the token's user.
  A token sent anywhere else, as `Authorization` or `x-api-key`, is ignored.
- **401.** Wrong, expired or revoked tokens, a bearer value without `sst_`, and tokens of users with
  an active ban get 401 with `WWW-Authenticate: Bearer error="invalid_token"`. An expired ban stops
  counting, as at sign-in.
- **Audit.** `user.token_created` (name, expiry, token id) and `user.token_revoked` (token id) are
  recorded for every user through a new `everyone` flag on audit rules. Making, changing and
  revoking tokens is refused while impersonating (`blockedWhileImpersonating`).
- **UI.** Account → Tokens (`account/tokens.tsx`): make with a name and expiry (30/90/365/none,
  90 preselected), shown once with a Claude Code command and an `mcpServers` block filled in with
  the endpoint, list with last used and expiry (Ends soon under 7 days), revoke with a confirm.
  `GET /api/agent/tools` now also returns `mcpPath` and `mcpUrl` for the snippets.
- **Production check.** `POST https://mcp.starter.withseismic.com` and `/api/mcp` with a bogus
  `sst_` token: 401 with the header. Anonymous MCP: 200. `/api/auth/get-session` with a token as
  `Authorization` or `x-api-key`: `null`. Database: 25 migrations, `apikey` with 22 columns and
  its 3 indexes, 0 tokens. Making a real token needs a signed-in session, which the integration
  test covers (`tests/integration/personal-tokens.test.ts`); not done in production because the
  lead never enters passwords there.
- **Open.** The plugin deletes expired keys whenever it validates one, so "Expired" shows only
  briefly in the list. No organisation-scoped tokens.
