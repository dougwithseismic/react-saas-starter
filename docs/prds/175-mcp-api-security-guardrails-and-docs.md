# PRD 175 — MCP & API Security Guardrails, Prompt-Injection Defenses, Policy Engine & Docs

## Problem
Exposing powerful REST APIs and MCP servers to both customers and admins creates distinct security and AI-safety risks: indirect prompt injection embedded in customer-submitted content (support tickets, form submissions, comments, community posts, reviews), accidental destructive agent actions, runaway agent loops, and lack of centralized visibility or emergency kill switches for API/MCP traffic.

## Goals
1. Add an **Untrusted Content Framing & Sanitization** layer (`apps/server/src/modules/agent-tools/safety.ts`) for MCP tool responses carrying user-generated content (stripping invisible bidi/zero-width spoofing characters and tagging untrusted UGC responses with clear data-boundary metadata).
2. Add a persisted **API & MCP Security Policy** (`0189_mcp-security-policies.sql`) configurable by admins:
   - Emergency master switches: `customerApiEnabled`, `customerMcpEnabled`, `adminApiKeysEnabled`, `adminMcpKeysEnabled`
   - Guardrails: `requireApprovalForDestructiveMcp` (automatically routes destructive admin MCP tool calls from API keys/tokens into the Admin Approval Queue), `enforceMaxKeyExpiryDays` (optional cap on new API key lifetimes), `defaultApiKeyRateLimit`.
3. Add a lightweight **Security Events Log** (`api_security_events` table, pruned automatically by scheduled background worker) capturing blocked auth attempts (`401`), scope denials (`403 INSUFFICIENT_SCOPE`), IP allowlist rejections (`403 IP_NOT_ALLOWED`), rate-limit hits (`429`), destructive-tool blocks, and kill-switch activations — without storing raw secrets or tokens!
4. Add an **Admin → Developers → Security** tab (`/admin/developers?tab=security`) featuring:
   - `KpiGrid` (Blocked requests 24h, Active Admin keys, Active Customer keys, Security posture score)
   - Instant Policy & Kill-Switch toggles (session-only mutations!)
   - `DataTable` of recent API & MCP security events with event-type filter (`Select`) and search
5. Publish crisp, light-mode syntax-highlighted developer documentation at `/docs/api` and `/docs/mcp-security` covering Customer API v1, Customer MCP, Admin API Keys, Admin MCP scoping, idempotency, IP allowlists, and prompt-injection safety.

## Schema (`packages/db/drizzle/0189_mcp-security-policies.sql`)
- Table `api_security_policies` (singleton row `id = 'default'`): `customer_api_enabled`, `customer_mcp_enabled`, `admin_api_keys_enabled`, `admin_mcp_keys_enabled`, `require_approval_for_destructive_mcp`, `max_key_expiry_days`, `default_rate_limit_per_minute`, `updated_by`, `updated_at`.
- Table `api_security_events`: `id`, `surface` (`admin_api` | `admin_mcp` | `customer_api` | `customer_mcp`), `event_type` (`invalid_key` | `insufficient_scope` | `ip_blocked` | `rate_limited` | `destructive_blocked` | `surface_disabled` | `kill_switch`), `key_prefix`, `organization_id`, `ip_hash` (salted/truncated hash for privacy), `method`, `path_or_tool`, `detail`, `created_at` (indexed on `created_at`, auto-pruned after 30 days via `TaskScheduler`).

## Acceptance Criteria
- [ ] Migration `0189_mcp-security-policies.sql` applies cleanly.
- [ ] Disabling `customerApiEnabled` or `customerMcpEnabled` or `adminApiKeysEnabled` immediately rejects calls on those surfaces with `503 SERVICE_UNAVAILABLE` (`SURFACE_DISABLED`) and records a security event.
- [ ] `requireApprovalForDestructiveMcp` enforces approval-queue routing for destructive admin MCP calls.
- [ ] UGC tool sanitization strips Unicode bidi overrides (`\u202A–\u202E`, `\u2066–\u2069`) and attaches untrusted-data framing metadata.
- [ ] `Admin → Developers → Security` renders `KpiGrid`, policy toggles, and security events `DataTable` cleanly (zero raw `<select>` or legacy `<Table>`).
- [ ] `/docs/api` and `/docs/mcp-security` publish in the public docs with syntax-highlighted TypeScript, `curl`, and MCP config examples.
- [ ] Integration & unit tests verify kill switches, UGC sanitization, security event logging, and 30-day pruning worker.
