# PRD 173 — Public Customer REST API v1 (`/api/v1/*`) & Fine-Grained Org API Scopes

## Problem
PRD 164 added organisation-scoped API keys (`org_live_` / `org_test_`) and self-serve org webhooks, but only exposed an empty `/api/app/*` hook surface with coarse `read`/`write` scopes. Customers have no built-in, documented, production-grade REST API to read or automate their workspace, members, billing, credits, feature flags, notifications, roadmap, catalog, or webhooks.

## Goals
1. Upgrade organisation API keys with fine-grained resource scopes (100% backward-compatible with existing `read`/`write`), optional IP CIDR allowlists, and per-key rate limits (`0188_customer-api-v1.sql`).
2. Ship a rock-solid, tenant-isolated **Public Customer REST API v1** at `/api/v1/*` with OpenAPI 3.0 spec (`/api/v1/openapi.json`) and dedicated Scalar API Reference (`/docs/api-v1`) that NEVER exposes internal `/api/admin/*` routes.
3. Add `Idempotency-Key` support (`api_idempotency_keys` table) for safe retries on mutating customer API calls, standard `X-RateLimit-*` headers, cursor pagination, and `apiCalls` usage metering.
4. Upgrade `/organisation/api` UI with granular scope presets, IP allowlist configuration, live `/api/v1/me` quickstart snippet, and a link to the Customer API Reference.

## Fine-Grained Org API Scopes (`packages/contracts/src/org-api.ts`)
- Backward-compatible broad scopes: `read` (implies all `*:read`), `write` (implies all `*:write`)
- Granular scopes:
  - `org:read` — workspace identity, plan, limits
  - `members:read` — list workspace members & roles
  - `billing:read` — subscription status, entitlements, usage summary
  - `credits:read`, `credits:write` — balance, ledger history, idempotent credit spend
  - `flags:read` — evaluate runtime feature flags for this workspace
  - `notifications:read`, `notifications:write` — list & mark workspace notifications read
  - `roadmap:read`, `roadmap:write` — list, submit, and upvote public roadmap items
  - `catalog:read` — published store products, courses, events, booking types
  - `webhooks:read`, `webhooks:write` — list, create, delete, and inspect org webhook endpoints & deliveries
  - `mcp:invoke` — authenticate against Customer MCP (`POST /api/v1/mcp`, PRD 174)

## Security & Tenant Isolation Guarantees
- **Tenant-pinned auth:** Every `/api/v1/*` route authenticates exclusively via `Authorization: Bearer org_live_...` / `org_test_...`. All DB queries use `c.get("orgApiKey").organizationId` directly — never accepting a tenant ID from the request body or query params.
- **Plan gate:** Requires `apiAccess` entitlement on the org's active plan (`403 UPGRADE_REQUIRED`).
- **IP CIDR allowlist:** Fail-closed check against `allowedIps` if configured (`403 IP_NOT_ALLOWED`).
- **Rate limiting:** Per-key sliding-window rate limit (`rateLimitPerMinute`, default 120, max 1000) returning `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` on 429.
- **Idempotency:** Mutating endpoints honor `Idempotency-Key` header (scoped to `(organization_id, key_hash, idempotency_key)` with SHA-256 request body fingerprint; mismatched payload returns `409 IDEMPOTENCY_CONFLICT`; replay returns cached status & JSON body for 24h).
- **Zero admin leakage:** `/api/v1/openapi.json` is built from the dedicated customer v1 `OpenAPIHono` router only.

## Customer REST API v1 Endpoints
- `GET /api/v1/me` (`org:read`) — workspace profile, active key prefix & scopes, plan summary
- `GET /api/v1/members` (`members:read`) — cursor-paginated member list (id, name, email, role, joinedAt)
- `GET /api/v1/billing` (`billing:read`) — plan, subscription status, entitlements, metered usage
- `GET /api/v1/credits` (`credits:read`) — current credit balance & monthly allowance
- `GET /api/v1/credits/ledger` (`credits:read`) — paginated credit ledger entries
- `POST /api/v1/credits/spend` (`credits:write`, idempotent) — atomically deduct credits with reason & referenceId
- `GET /api/v1/flags` (`flags:read`) & `GET /api/v1/flags/{key}` (`flags:read`) — evaluated flags for this org
- `GET /api/v1/roadmap` (`roadmap:read`), `POST /api/v1/roadmap` (`roadmap:write`), `POST /api/v1/roadmap/{itemId}/vote` (`roadmap:write`)
- `GET /api/v1/catalog/products`, `GET /api/v1/catalog/courses`, `GET /api/v1/catalog/events`, `GET /api/v1/catalog/bookings` (`catalog:read`)
- `GET /api/v1/webhooks` (`webhooks:read`), `POST /api/v1/webhooks` (`webhooks:write`), `DELETE /api/v1/webhooks/{endpointId}` (`webhooks:write`), `GET /api/v1/webhooks/{endpointId}/deliveries` (`webhooks:read`)

## Schema (`packages/db/drizzle/0188_customer-api-v1.sql`)
- Alter `org_api_keys`: add `allowed_ips text[] not null default '{}'`, `rate_limit_per_minute integer not null default 120`, `last_used_ip text`.
- New table `api_idempotency_keys`: `id`, `organization_id`, `idempotency_key`, `method`, `path`, `request_hash`, `status_code`, `response_body` (jsonb), `expires_at`, `created_at` with unique index on `(organization_id, idempotency_key, method, path)`.

## Acceptance Criteria
- [ ] Migration `0188_customer-api-v1.sql` applies cleanly.
- [ ] All `/api/v1/*` endpoints enforce Bearer `org_live_`/`org_test_` auth, `apiAccess` entitlement, granular scope check, IP allowlist, rate limit headers, and tenant isolation.
- [ ] `POST /api/v1/credits/spend` deduplicates cleanly on `Idempotency-Key` and rejects payload mismatch with `409`.
- [ ] `/api/v1/openapi.json` serves a clean customer-only OpenAPI 3.0 document with zero `/api/admin/*` routes, rendered at `/docs/api-v1`.
- [ ] `/organisation/api` UI lets org owners pick granular scopes + presets, set IP allowlists, and copy a working `/api/v1/me` `curl` command.
- [ ] Integration tests verify cross-tenant isolation, scope denial, IP denial, idempotency replay/conflict, and backward compatibility with `read`/`write` keys.
