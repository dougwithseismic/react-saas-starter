# PRD 164 — Organisation-Scoped Customer API Keys & Self-Serve Org Webhooks

## Goal

Make the `apiAccess` plan entitlement and `apiCalls` metered usage real for B2B SaaS buyers by giving customer organisations:

1. **Organisation-scoped API keys** (`org_live_…` in production, `org_test_…` outside production) that authenticate programmatic requests to `/api/app/*` via `Authorization: Bearer org_…`, enforce key scopes (`read`, `write`), check `apiAccess` entitlement, and meter `apiCalls`.
2. **Self-serve organisation outbound webhooks** so organisation owners and admins can subscribe to organisation events (`member.joined`, `member.removed`, `billing.plan_changed`, `api_key.created`, `api_key.revoked`, `test.ping`), verify HMAC-SHA256 signatures, inspect delivery logs, send test pings, rotate signing secrets, and manually retry failed deliveries.

## Locked decisions

- **Key format & storage:** Keys start with `org_live_` (when `NODE_ENV === "production"`) or `org_test_` (otherwise) followed by 32 random bytes as hex. Only the 12-character `prefix` and the SHA-256 hex digest (`key_hash`, unique) are stored in `org_api_keys`. The plaintext `token` is returned once on creation and never retrievable again.
- **Scopes:** `read` and `write` (`orgApiKeyScopes`). On `/api/app/*`, `GET`/`HEAD`/`OPTIONS` require `read` (or `write`), while mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`) require `write` (403 `INSUFFICIENT_SCOPE` otherwise).
- **Bearer auth on `/api/app/*`:** `requireEntitlement` accepts `Authorization: Bearer org_…` alongside Better Auth session cookies, sets `organizationId`, `entitlements`, and `apiKey`, enforces `apiAccess` plus the route's feature, and meters `apiCalls` (without double-counting when `meterUsage("apiCalls")` is also attached). Personal access tokens (`sst_…`) remain MCP-only, and `requireAdmin` remains session-cookie-only.
- **Server-side authorization & entitlement gating:** Management routes under `/api/organizations/{organizationId}/api-keys` and `/api/organizations/{organizationId}/webhooks` require an authenticated owner or admin (`managesOrganization`). Read endpoints return `entitled: boolean` so the UI displays an upgrade nudge cleanly; mutating create/update/rotate/test/retry endpoints return 403 `UPGRADE_REQUIRED` when the organisation's plan lacks `apiAccess`. Revoking an existing key or deleting an existing webhook stays allowed even after a downgrade.
- **SSRF protection & signing:** Organisation webhook URLs reuse the existing SSRF address guard (`resolveTarget` from `modules/webhooks/address.ts`, blocking private/loopback ranges unless `localWebhooksAllowed`). Deliveries are signed with HMAC-SHA256 (`X-Webhook-Signature: t=<unix>,v1=<hex>`, `X-Webhook-Event`, `X-Webhook-Id`) and sent via `sendWebhook` (pinned DNS lookup, no redirects, 10 s timeout). Failed deliveries retry with exponential backoff (`kick()` scheduled on the server `TaskScheduler`).
- **Organisation settings UI:** Mounted as a new **API & Webhooks** tab at `/organisation/api`, visible to owners and admins, using `@repo/ui` `DataTable` (10 rows/page) for keys and webhook deliveries.

## Acceptance criteria

- [ ] `org_api_keys`, `org_webhook_endpoints`, and `org_webhook_deliveries` tables exist via migration `0182_org-api.sql` with cascade foreign keys to `organization`.
- [ ] Contracts in `packages/contracts/src/org-api.ts` define all schemas, scopes, and event types and are exported from `@repo/contracts`.
- [ ] Owners/admins on a plan with `apiAccess` can create, list (without hash/plaintext), and revoke API keys; Free plans receive 403 `UPGRADE_REQUIRED` on create; plain members receive 403.
- [ ] `Authorization: Bearer org_…` authenticates on `/api/app/*` routes behind `requireEntitlement`, sets `organizationId`, enforces scopes and `apiAccess`, meters `apiCalls`, updates `lastUsedAt`, and rejects revoked/expired/invalid keys with 401.
- [ ] Owners/admins can CRUD org webhook endpoints, rotate signing secrets (returned once), send `test.ping`, view deliveries, and manually retry deliveries; private/loopback URLs are refused unless `allowLocal` is enabled.
- [ ] `dispatch(organizationId, event, payload)` enqueues deliveries for matching enabled endpoints, performs immediate best-effort delivery with HMAC-SHA256 headers, and retries failed deliveries via `kick()` registered on `scheduler`.
- [ ] Organisation settings includes an **API & Webhooks** tab (`/organisation/api`) showing an upgrade nudge without `apiAccess`, or API Keys and Webhooks management panels with one-time secret/token copy dialogs and 10/page `@repo/ui` `DataTable`s.
- [ ] Integration tests (`apps/server/tests/integration/org-api.test.ts`), unit tests, and Playwright e2e tests (`apps/web/tests/e2e/org-api.spec.ts`) pass alongside all workspace gates.

## Tasks

1. Add Drizzle schema (`packages/db/src/schema/org-api.ts`), export it, update `media/usage-sources.ts`, and generate migration `0182_org-api.sql`.
2. Add Zod contracts in `packages/contracts/src/org-api.ts` and export from `packages/contracts/src/index.ts`.
3. Implement `apps/server/src/modules/org-api/` (`keys.ts`, `webhooks.ts`, `routes.ts`), add Bearer `org_…` auth + metering to `modules/hooks/app-routes.ts`, wire into `routes/index.ts`, `app.ts`, `index.ts`, `billing/wiring.ts`, and `organizations/plugin.ts`.
4. Implement web UI in `apps/web/src/features/org-api/`, add the **API & Webhooks** tab to organisation settings (`/organisation/api`), and update router & tab tests.
5. Add unit tests, Postgres integration tests, and Playwright e2e tests; update `docs/handbook/11-auth-and-organisations.md` and `CHANGELOG.md`.

## Implementation Notes

- Keep `orgApiKeys` and `orgWebhookEndpoints` secrets excluded from data exports (already matched by `isSecretColumn` via `key_hash` and `secret`).
- `orgWebhooks.kick()` is registered on `scheduler` every 30 seconds with `overlap: "allow"` alongside `webhooks.kick`.
- Event hooks (`member.joined`, `member.removed`, `billing.plan_changed`, `api_key.created`, `api_key.revoked`) never throw into the primary write path.
- Live verification (2026-12-12, PR #380, `6f0b7bbf3`, migration `0182_org-api.sql`): Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/organizations/demo/api-keys` & `/webhooks` 401 signed out, `/organisation/api` verified in browser with active `API & Webhooks` tab & upgrade nudge, `/admin/developers?tab=workers` shows **51 active workers · All healthy** including `org-webhooks.kick`, 0 console errors, 0 failed network requests.
