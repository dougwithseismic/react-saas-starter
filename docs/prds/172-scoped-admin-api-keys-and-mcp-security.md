# PRD 172 — Scoped Admin API Keys (`adm_live_` / `adm_test_`), Dual-Auth Admin API & Scoped Admin MCP

## Problem
Today, admins can only call `/api/admin/*` REST routes with a browser session cookie (blocking scripts, CI/CD, internal tooling, and automation), and personal MCP access tokens (`sst_...`) grant unrestricted god-mode access to every admin tool (~170 tools) with no scope restriction, no IP allowlisting, no per-key rate limits, and no instant kill switch.

## Goals
1. Let admins mint fine-grained, SHA-256 hashed Admin API keys (`adm_live_...` in production, `adm_test_...` elsewhere) with explicit domain scopes, optional IP CIDR allowlists, expiry dates, and per-key rate limits.
2. Allow `Authorization: Bearer adm_live_...` on both `/api/admin/*` REST endpoints and `/api/mcp` with strict fail-closed scope enforcement, IP checks, rate-limit headers, and immutable audit attribution (`actorType: "admin_api_key"`).
3. Protect destructive admin operations (`DELETE` on users/orgs, role changes, SSO/security config, refunds, destructive MCP tools) behind an explicit `admin:destructive` scope, and never allow an API key to manage or revoke other admin API keys (session-only).
4. Provide an emergency session-only **Revoke all keys** kill switch and a clean `Admin → Developers → API Keys` management tab.

## Scope & Security Model

### Admin API Key Scopes (`packages/contracts/src/admin-api.ts`)
- `admin:read` — read-only access across all admin domains (implies all `*:read` scopes)
- `content:read`, `content:write` — pages, media, forms, overlays, answers, glossary, docs, components, design
- `commerce:read`, `commerce:write` — store, orders, discounts, licenses, courses, bookings, events, feeds, reviews
- `growth:read`, `growth:write` — newsletter, email, audience, automations, links, experiments, affiliates, paywalls, community, comments, roadmap
- `billing:read` — subscriptions, revenue, gifts, credits (read-only; Stripe webhook remains sole subscription writer)
- `credits:write` — manual admin credit adjustments
- `users:read`, `users:write` — users, organisations, health, notifications, support
- `analytics:read` — analytics reports, live, MCP analytics, audit logs
- `ops:read`, `ops:write` — feature flags, site settings, redirects, status, webhooks, integrations, agent jobs
- `mcp:invoke` — allows the key to authenticate against `POST /api/mcp` (tools filtered by the key's domain scopes)
- `admin:destructive` — explicitly unlocks destructive REST endpoints and MCP tools with `destructiveHint: true`

### Hard Security Invariants
- **Key storage:** 32 random bytes hex-encoded, prefixed `adm_live_` / `adm_test_`; only `sha256(token)` is persisted (`key_hash` unique index). Plaintext token is returned ONCE on creation.
- **Session-only key management:** `/api/admin/api-keys*` routes ALWAYS require a real admin browser session (never callable with an `adm_*` key) to prevent privilege escalation or persistence by a leaked key.
- **Fail-closed IP allowlist:** When `allowedIps` (array of IPv4/IPv6 addresses or CIDRs) is non-empty, requests from any non-matching IP fail with `403 IP_NOT_ALLOWED`.
- **Fail-closed scope matrix:** Every `/api/admin/*` path maps via `requiredAdminScope(method, path)` to a specific scope; unmapped routes default to requiring `admin:read` (for reads) or `ops:write` + `admin:destructive` (for unknown writes/deletes).
- **Per-key sliding-window rate limit:** Configurable `rateLimitPerMinute` (default 120, range 10–1000) with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` on 429.
- **Audit trail:** Every write performed with an Admin API key stamps `{ actorType: "admin_api_key", apiKeyId, keyPrefix }` into the audit entry metadata.
- **MCP Scoping:** `POST /api/mcp` accepts `Bearer adm_live_...` / `adm_test_...` when key holds `mcp:invoke`. `tools/list` returns ONLY tools permitted by the key's scopes (filtering out `destructiveHint: true` tools unless `admin:destructive` is held). Calling an out-of-scope tool returns `403 FORBIDDEN`.

## Schema (`packages/db/drizzle/0187_admin-api-keys.sql`)
- Table `admin_api_keys`: `id`, `name`, `key_prefix`, `key_hash` (unique), `scopes` (text[]), `allowed_ips` (text[]), `rate_limit_per_minute` (int default 120), `created_by` (FK `user.id` onDelete set null), `last_used_at`, `last_used_ip`, `expires_at`, `revoked_at`, `revoked_by`, `created_at`.

## UI (`apps/web/src/features/admin/developers-api-keys.tsx`)
- New **API Keys** tab in `Admin → Developers` (`/admin/developers?tab=api-keys`):
  - `KpiGrid` (Active keys, Expiring soon, Revoked/expired)
  - `DataTable` of admin keys (Name, Prefix, Scopes badges, IP filter, Rate limit, Last used, Expires, Status, Revoke action)
  - Create key dialog with scope presets (`Read-only analyst`, `Content & CMS`, `Commerce & Ops`, `MCP Agent (Read-only)`, `Full Admin`), granular checkboxes, expiry selector, optional IP CIDR list, and rate-limit input
  - One-time copy banner with `curl` example (`GET /api/admin/overview`) and MCP JSON config snippet
  - Session-only **Revoke all keys** emergency button with confirmation dialog (disabled for read-only viewers)

## Acceptance Criteria
- [ ] Migration `0187_admin-api-keys.sql` applies cleanly.
- [ ] `adm_live_`/`adm_test_` keys authenticate against `/api/admin/*` with strict scope, IP CIDR, expiry, revocation, and rate-limit checks.
- [ ] `/api/admin/api-keys*` rejects `adm_*` keys (403) and requires an interactive admin session.
- [ ] `POST /api/mcp` accepts scoped `adm_*` keys, filters `tools/list` by granted scopes, and blocks out-of-scope or destructive calls.
- [ ] OpenAPI `/openapi.json` documents the `adminApiKey` Bearer scheme.
- [ ] Unit/integration tests cover key creation, hash lookup, scope denial, IP allowlist denial, destructive guard, MCP filtering, and emergency revoke-all.
- [ ] `Admin → Developers → API Keys` renders cleanly on desktop & mobile (zero raw `<select>` or legacy `<Table>`).
